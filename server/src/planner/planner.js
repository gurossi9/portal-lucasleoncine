"use strict";
/**
 * Fase 8: Planner — páginas em blocos (estilo Notion).
 *
 * Bloco: { id, tipo, texto, feito?, demanda?: {id, protocolo}, linhas?: string[][] }
 *   tipos: paragrafo, titulo1, titulo2, lista, numerada, checklist, citacao, tabela, divisor.
 * Dentro do texto, citações ficam como  @[rótulo](tipo:id)  com tipo = municipe | demanda | documento.
 *   - @menção de munícipe liga a página ao cadastro (aparece na ficha do munícipe);
 *   - citar demanda registra uma nota no histórico da demanda (uma vez por página);
 *   - datas escritas como 15/12/2026 (com "às 14h" / "14:30" opcional) vão para a agenda (tipo Planner).
 * Gravação com `versao`: se outra pessoa salvou antes, devolve 409 (ninguém perde texto sem saber).
 */
const { db, transacao } = require("../db");
const { modoDemonstracao } = require("../modo");
const MODELOS = require("./modelos");

const erro = (status, msg, extra) => Object.assign(new Error(msg), { status }, extra);
const limpar = (v, max) => String(v ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").slice(0, max);
const TIPOS = ["paragrafo", "titulo1", "titulo2", "lista", "numerada", "checklist", "citacao", "tabela", "divisor"];
const RE_CITACAO = /@\[([^\]\n]{1,160})\]\((municipe|demanda|documento):(\d{1,10})\)/g;
const LIMITES = { blocos: 400, texto: 4000, linhas: 40, colunas: 8, celula: 300, datas: 60 };

const novoId = () => Math.random().toString(36).slice(2, 10);

/** Texto sem as marcações (para busca, agenda, PDF e IA). */
const textoPuro = (t) => String(t || "").replace(RE_CITACAO, (_, rotulo) => rotulo);

function normalizarBlocos(lista) {
  if (!Array.isArray(lista)) throw erro(422, "Conteúdo inválido.");
  if (lista.length > LIMITES.blocos) throw erro(422, `Página grande demais (máximo ${LIMITES.blocos} blocos). Divida em mais de uma página.`);
  const vistos = new Set();
  return lista.map((b) => {
    const tipo = TIPOS.includes(b?.tipo) ? b.tipo : "paragrafo";
    let id = /^[a-z0-9]{4,16}$/i.test(b?.id || "") && !vistos.has(b.id) ? b.id : novoId();
    while (vistos.has(id)) id = novoId();
    vistos.add(id);
    const o = { id, tipo };
    if (tipo === "tabela") {
      const linhas = (Array.isArray(b.linhas) ? b.linhas : [["", ""], ["", ""]]).slice(0, LIMITES.linhas)
        .map((l) => (Array.isArray(l) ? l : []).slice(0, LIMITES.colunas).map((c) => limpar(c, LIMITES.celula)));
      const cols = Math.max(1, ...linhas.map((l) => l.length));
      o.linhas = (linhas.length ? linhas : [[""]]).map((l) => [...l, ...Array(cols - l.length).fill("")]);
    } else if (tipo !== "divisor") o.texto = limpar(b.texto, LIMITES.texto);
    if (tipo === "checklist") {
      o.feito = !!b.feito;
      if (b.demanda?.id && /^\d+$/.test(String(b.demanda.id))) o.demanda = { id: Number(b.demanda.id), protocolo: limpar(b.demanda.protocolo, 30) };
    }
    return o;
  });
}

/** Citações do conteúdo: [{tipo, ref_id, bloco_id}] (sem repetir). */
function citacoes(blocos) {
  const mapa = new Map();
  const add = (tipo, id, bloco) => { const k = `${tipo}:${id}`; if (!mapa.has(k)) mapa.set(k, { tipo, ref_id: Number(id), bloco_id: bloco }); };
  for (const b of blocos) {
    const textos = b.tipo === "tabela" ? b.linhas.flat() : [b.texto || ""];
    for (const t of textos) for (const m of t.matchAll(RE_CITACAO)) add(m[2], m[3], b.id);
    if (b.demanda?.id) add("demanda", b.demanda.id, b.id);
  }
  return [...mapa.values()];
}

/** Datas escritas no texto: 15/12/2026, 15/12/26, com hora opcional ("às 14h", "14h30", "14:30"). */
const RE_DATA = /\b(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})\b(?:,?\s*(?:às|as|a partir das|das)?\s*(\d{1,2})(?:h(\d{2})?|:(\d{2}))(?!\d))?/gi;
function datas(blocos) {
  const out = [];
  for (const b of blocos) {
    const textos = b.tipo === "tabela" ? b.linhas.map((l) => l.join(" · ")) : [b.texto || ""];
    for (const bruto of textos) {
      const t = textoPuro(bruto);
      for (const m of t.matchAll(RE_DATA)) {
        const ano = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
        const mes = Number(m[2]), dia = Number(m[1]);
        const dt = new Date(Date.UTC(ano, mes - 1, dia));
        if (dt.getUTCMonth() !== mes - 1 || dt.getUTCDate() !== dia || ano < 2000 || ano > 2100) continue;
        let hora = null;
        if (m[4] != null) { const h = Number(m[4]), mi = Number(m[5] ?? m[6] ?? 0); if (h < 24 && mi < 60) hora = `${String(h).padStart(2, "0")}:${String(mi).padStart(2, "0")}`; }
        const texto = t.replace(/\s+/g, " ").trim().slice(0, 140);
        out.push({ bloco_id: b.id, data: dt.toISOString().slice(0, 10), hora, texto });
        if (out.length >= LIMITES.datas) return out;
      }
    }
  }
  return out;
}

/* ----------------------------- Leitura ----------------------------- */
const buscar = (id) => db.prepare("SELECT * FROM planner_paginas WHERE id = ?").get(Number(id));

function paraApi(p, { completo = true } = {}) {
  if (!p) return null;
  const blocos = JSON.parse(p.blocos || "[]");
  const autor = p.criado_por ? db.prepare("SELECT nome FROM usuarios WHERE id = ?").get(p.criado_por)?.nome : null;
  const editor = p.atualizado_por ? db.prepare("SELECT nome FROM usuarios WHERE id = ?").get(p.atualizado_por)?.nome : null;
  const base = { id: p.id, titulo: p.titulo, modelo: p.modelo, modelo_nome: MODELOS[p.modelo]?.nome || null, versao: p.versao,
    arquivada: !!p.arquivada_em, demo: !!p.demo, autor, editor, criado_em: p.criado_em, atualizado_em: p.atualizado_em };
  if (!completo) {
    const primeiro = blocos.find((b) => b.texto && b.tipo !== "titulo1");
    return { ...base, resumo: textoPuro(primeiro?.texto || "").slice(0, 160), blocos_total: blocos.length,
      checklist: { total: blocos.filter((b) => b.tipo === "checklist").length, feitos: blocos.filter((b) => b.tipo === "checklist" && b.feito).length } };
  }
  const vinc = db.prepare("SELECT tipo, ref_id, bloco_id FROM planner_vinculos WHERE pagina_id = ?").all(p.id).map((v) => {
    const x = { ...v };
    if (v.tipo === "municipe") x.nome = db.prepare("SELECT nome FROM municipes WHERE id = ?").get(v.ref_id)?.nome;
    if (v.tipo === "demanda") { const d = db.prepare("SELECT protocolo, titulo, etapa FROM demandas WHERE id = ?").get(v.ref_id); Object.assign(x, d ? { protocolo: d.protocolo, nome: d.titulo, etapa: d.etapa } : {}); }
    if (v.tipo === "documento") { const d = db.prepare("SELECT tipo, numero, ano, assunto, status FROM documentos WHERE id = ?").get(v.ref_id); if (d) x.nome = require("../documentos/documentos").rotulo(d) + (d.assunto ? ` · ${d.assunto}` : ""); }
    return x;
  });
  const dts = db.prepare("SELECT bloco_id, data, hora, texto FROM planner_datas WHERE pagina_id = ? ORDER BY data, hora").all(p.id).map((d) => ({ ...d }));
  return { ...base, blocos, vinculos: vinc, datas: dts };
}

function listar(q = {}) {
  const where = [q.arquivadas === "1" ? "arquivada_em IS NOT NULL" : "arquivada_em IS NULL"], args = [];
  if (q.busca) { const t = `%${String(q.busca).slice(0, 80)}%`; where.push("(titulo LIKE ? OR blocos LIKE ?)"); args.push(t, t); }
  if (MODELOS[q.modelo]) { where.push("modelo = ?"); args.push(q.modelo); }
  return db.prepare(`SELECT * FROM planner_paginas WHERE ${where.join(" AND ")} ORDER BY atualizado_em DESC LIMIT 300`).all(...args)
    .map((p) => paraApi(p, { completo: false }));
}

/** Páginas que citam um munícipe / demanda / documento (para as fichas). */
function citadoEm(tipo, refId) {
  return db.prepare(`SELECT p.id, p.titulo, p.atualizado_em, v.criado_em citado_em FROM planner_vinculos v JOIN planner_paginas p ON p.id = v.pagina_id
    WHERE v.tipo = ? AND v.ref_id = ? AND p.arquivada_em IS NULL ORDER BY v.criado_em DESC`).all(tipo, Number(refId)).map((x) => ({ ...x }));
}

/** LGPD: munícipe anonimizado sai do texto das páginas (vira "[munícipe anonimizado]") e dos vínculos. Chamado dentro da transação. */
function anonimizarMunicipe(municipeId) {
  const id = Number(municipeId);
  const re = new RegExp(`@\\[[^\\]\\n]{1,160}\\]\\(municipe:${id}\\)`, "g");
  const paginas = db.prepare("SELECT p.id, p.blocos FROM planner_paginas p JOIN planner_vinculos v ON v.pagina_id = p.id AND v.tipo = 'municipe' AND v.ref_id = ?").all(id);
  for (const p of paginas) {
    const blocos = JSON.parse(p.blocos).map((b) => ({ ...b, ...(b.texto !== undefined ? { texto: b.texto.replace(re, "[munícipe anonimizado]") } : {}),
      ...(b.linhas ? { linhas: b.linhas.map((l) => l.map((c) => c.replace(re, "[munícipe anonimizado]"))) } : {}) }));
    db.prepare("UPDATE planner_paginas SET blocos = ?, versao = versao + 1 WHERE id = ?").run(JSON.stringify(blocos), p.id);
  }
  db.prepare("DELETE FROM planner_vinculos WHERE tipo = 'municipe' AND ref_id = ?").run(id);
  return paginas.length;
}

/* ----------------------------- Gravação ----------------------------- */
/** Recalcula vínculos e datas; demanda citada pela primeira vez ganha nota no histórico. */
function sincronizar(pagina, usuario) {
  const blocos = JSON.parse(pagina.blocos);
  const existe = {
    municipe: (id) => !!db.prepare("SELECT 1 FROM municipes WHERE id = ? AND anonimizado_em IS NULL").get(id),
    demanda: (id) => !!db.prepare("SELECT 1 FROM demandas WHERE id = ?").get(id),
    documento: (id) => !!db.prepare("SELECT 1 FROM documentos WHERE id = ?").get(id),
  };
  const novos = citacoes(blocos).filter((c) => existe[c.tipo](c.ref_id));
  const antes = new Set(db.prepare("SELECT tipo || ':' || ref_id k FROM planner_vinculos WHERE pagina_id = ?").all(pagina.id).map((r) => r.k));
  db.prepare("DELETE FROM planner_vinculos WHERE pagina_id = ? AND (tipo || ':' || ref_id) NOT IN (SELECT value FROM json_each(?))")
    .run(pagina.id, JSON.stringify(novos.map((c) => `${c.tipo}:${c.ref_id}`)));
  const ins = db.prepare("INSERT INTO planner_vinculos (pagina_id, tipo, ref_id, bloco_id) VALUES (?,?,?,?) ON CONFLICT DO UPDATE SET bloco_id = excluded.bloco_id");
  for (const c of novos) {
    ins.run(pagina.id, c.tipo, c.ref_id, c.bloco_id);
    if (!antes.has(`${c.tipo}:${c.ref_id}`) && c.tipo === "demanda") {
      const d = db.prepare("SELECT id, etapa FROM demandas WHERE id = ?").get(c.ref_id);
      require("../demandas").registrar(d.id, { tipo: "nota", etapa: d.etapa, nota: `Citada no Planner: ${pagina.titulo}`, usuario });
    }
  }
  db.prepare("DELETE FROM planner_datas WHERE pagina_id = ?").run(pagina.id);
  const insD = db.prepare("INSERT INTO planner_datas (pagina_id, bloco_id, data, hora, texto) VALUES (?,?,?,?,?)");
  for (const d of datas(blocos)) insD.run(pagina.id, d.bloco_id, d.data, d.hora, d.texto);
  return { novos: novos.filter((c) => !antes.has(`${c.tipo}:${c.ref_id}`)) };
}

function criar({ titulo, modelo, blocos } = {}, usuario) {
  const m = MODELOS[modelo] || null;
  const t = limpar(titulo, 160).trim() || (m ? m.titulo() : "Página sem título");
  const b = normalizarBlocos(blocos || (m ? m.blocos() : [{ tipo: "paragrafo", texto: "" }]));
  return transacao(() => {
    const id = Number(db.prepare(`INSERT INTO planner_paginas (titulo, modelo, blocos, demo, criado_por, atualizado_por) VALUES (?,?,?,?,?,?)`)
      .run(t, m ? modelo : null, JSON.stringify(b), modoDemonstracao() ? 1 : 0, usuario?.id ?? null, usuario?.id ?? null).lastInsertRowid);
    sincronizar(buscar(id), usuario);
    return buscar(id);
  });
}

function editar(id, c, usuario) {
  return transacao(() => {
    const antes = buscar(id);
    if (!antes) throw erro(404, "Página não encontrada.");
    if (antes.arquivada_em && c.arquivada !== false) throw erro(409, "Página arquivada: desarquive para editar.");
    if (c.versao !== undefined && Number(c.versao) !== antes.versao) {
      const quem = antes.atualizado_por ? db.prepare("SELECT nome FROM usuarios WHERE id = ?").get(antes.atualizado_por)?.nome : null;
      throw erro(409, `${quem || "Outra pessoa"} salvou esta página enquanto você editava. Recarregue para ver a versão atual (copie antes o que escreveu).`, { versao_atual: antes.versao });
    }
    const sets = {};
    if (c.titulo !== undefined) { sets.titulo = limpar(c.titulo, 160).trim() || "Página sem título"; }
    if (c.blocos !== undefined) sets.blocos = JSON.stringify(normalizarBlocos(c.blocos));
    if (c.arquivada !== undefined) sets.arquivada_em = c.arquivada ? new Date().toISOString() : null;
    if (!Object.keys(sets).length) return { antes, depois: antes, novos: [] };
    db.prepare(`UPDATE planner_paginas SET ${Object.keys(sets).map((k) => `${k} = ?`).join(", ")}, versao = versao + 1, atualizado_por = ?,
      atualizado_em = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`).run(...Object.values(sets), usuario?.id ?? null, antes.id);
    const depois = buscar(antes.id);
    const { novos } = sincronizar(depois, usuario);
    return { antes, depois, novos };
  });
}

function excluir(id) {
  const p = buscar(id);
  if (!p) throw erro(404, "Página não encontrada.");
  db.prepare("UPDATE documentos SET planner_pagina_id = NULL WHERE planner_pagina_id = ?").run(p.id);
  db.prepare("DELETE FROM planner_paginas WHERE id = ?").run(p.id);
  return p;
}

/** Item de checklist virou demanda: guarda o protocolo no bloco e registra a origem no histórico da demanda. */
function ligarDemanda(id, blocoId, demandaId, usuario) {
  return transacao(() => {
    const p = buscar(id);
    if (!p) throw erro(404, "Página não encontrada.");
    const d = db.prepare("SELECT id, protocolo, etapa FROM demandas WHERE id = ?").get(Number(demandaId));
    if (!d) throw erro(404, "Demanda não encontrada.");
    const blocos = JSON.parse(p.blocos);
    const b = blocos.find((x) => x.id === blocoId);
    if (!b || b.tipo !== "checklist") throw erro(404, "Item de checklist não encontrado (a página pode ter mudado; recarregue).");
    if (b.demanda?.id && b.demanda.id !== d.id) throw erro(409, `Este item já virou a demanda ${b.demanda.protocolo}.`);
    b.demanda = { id: d.id, protocolo: d.protocolo };
    db.prepare(`UPDATE planner_paginas SET blocos = ?, versao = versao + 1, atualizado_por = ?, atualizado_em = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`)
      .run(JSON.stringify(blocos), usuario?.id ?? null, p.id);
    // a nota de origem vem antes da nota genérica "citada"
    require("../demandas").registrar(d.id, { tipo: "nota", etapa: d.etapa, nota: `Criada a partir do Planner: ${p.titulo} — "${textoPuro(b.texto).slice(0, 160)}"`, usuario });
    db.prepare("INSERT OR IGNORE INTO planner_vinculos (pagina_id, tipo, ref_id, bloco_id) VALUES (?, 'demanda', ?, ?)").run(p.id, d.id, b.id);
    sincronizar(buscar(p.id), usuario);
    return buscar(p.id);
  });
}

/* ----------------------------- Word / PDF ----------------------------- */
/** Gera o .docx (e o .pdf, se o LibreOffice estiver disponível). Devolve { docx, pdf } com caminhos absolutos. */
async function gerarArquivo(id, usuario) {
  const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
  const { promisify } = require("node:util");
  const exec = promisify(require("node:child_process").execFile);
  const config = require("../config");
  const p = buscar(id);
  if (!p) throw erro(404, "Página não encontrada.");
  const blocos = JSON.parse(p.blocos).map((b) => ({ tipo: b.tipo, feito: b.feito, protocolo: b.demanda?.protocolo,
    texto: b.texto != null ? textoPuro(b.texto) : undefined, linhas: b.linhas?.map((l) => l.map(textoPuro)) }));
  const quando = (iso) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
  const dados = {
    titulo: p.titulo,
    subtitulo: `Gabinete do ${config.vereador.cargo} ${config.vereador.nome} · Planner · atualizada em ${quando(p.atualizado_em)}`,
    rodape: `Gerado em ${quando(new Date().toISOString())}${usuario?.nome ? ` por ${usuario.nome}` : ""}. Documento interno do gabinete.`,
    blocos,
  };
  const pasta = path.join(config.pastas.dados, "planner", String(p.id));
  fs.rmSync(pasta, { recursive: true, force: true });
  fs.mkdirSync(pasta, { recursive: true });
  const nome = (p.titulo.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").slice(0, 60) || "pagina").toLowerCase();
  const docx = path.join(pasta, `${nome}.docx`);
  const json = path.join(os.tmpdir(), `planner-${p.id}-${process.pid}.json`);
  fs.writeFileSync(json, JSON.stringify(dados));
  try {
    await exec(config.documento.python, [path.join(config.pastas.scripts, "planner_docx.py"), path.join(config.pastas.templates, "documento.docx"), docx, json], { timeout: 60000 });
  } catch (e) {
    throw erro(500, `Falha ao montar o Word: ${String(e.stderr || e.message).trim().slice(-300)}`);
  } finally { fs.rmSync(json, { force: true }); }
  let pdf = null;
  try { pdf = await require("../documentos/indicacao").converterPdf(docx); }
  catch (e) { console.warn(`[planner] ${p.id}: PDF não gerado (${String(e.message).slice(0, 200)})`); }
  return { docx, pdf, nome };
}

module.exports = { anonimizarMunicipe, gerarArquivo, TIPOS, MODELOS, normalizarBlocos, citacoes, datas, textoPuro, buscar, paraApi, listar, citadoEm, criar, editar, excluir, ligarDemanda, RE_CITACAO };
