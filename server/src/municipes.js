"use strict";
/**
 * Munícipes: cadastro único por pessoa, ligado às demandas.
 * Duplicado = mesmo telefone (normalizado) OU mesmo nome + data de nascimento.
 */
const { db, transacao } = require("./db");
const { normalizarTelefone, ehCelular, formatarTelefone } = require("./telefone");
const { ORIGENS, ETAPAS, nomeEtapa } = require("./catalogo");
const { modoDemonstracao } = require("./modo");

const erro = (status, msg, extra) => Object.assign(new Error(msg), { status }, extra);
const limpar = (v, max) => String(v ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim().slice(0, max);
const semAcento = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

/** "1980-03-15", "15/03/1980", "15-03-80" ou número de série do Excel → "AAAA-MM-DD" (ou null). */
function normalizarData(v) {
  const s = String(v ?? "").trim();
  if (!s) return null;
  let a, m, d;
  let r = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (r) [, a, m, d] = r;
  else if ((r = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/))) { [, d, m, a] = r; if (a.length === 2) a = (Number(a) > 30 ? "19" : "20") + a; }
  else if (/^\d{4,5}(\.\d+)?$/.test(s)) { const dt = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(s)) * 864e5); return dt.toISOString().slice(0, 10); }
  else return null;
  const dt = new Date(Date.UTC(Number(a), Number(m) - 1, Number(d)));
  if (dt.getUTCMonth() !== Number(m) - 1 || dt.getUTCDate() !== Number(d) || Number(a) < 1900 || dt > new Date()) return null;
  return dt.toISOString().slice(0, 10);
}

function etiquetasDe(v) {
  const lista = Array.isArray(v) ? v : String(v ?? "").split(/[,;|]/);
  return [...new Set(lista.map((e) => limpar(e, 30).toLowerCase()).filter(Boolean))].slice(0, 20);
}

function paraApi(m) {
  if (!m) return null;
  return {
    id: m.id, nome: m.nome, telefone: m.telefone, telefone_formatado: formatarTelefone(m.telefone), whatsapp: ehCelular(m.telefone),
    conversa_url: require("./canal-mensagem").CanalMensagem.conversa?.(m.telefone) ?? null,
    email: m.email, endereco: m.endereco, bairro: m.bairro, latitude: m.latitude, longitude: m.longitude,
    nascimento: m.nascimento, etiquetas: JSON.parse(m.etiquetas || "[]"), observacoes: m.observacoes,
    origem: m.origem, origem_nome: ORIGENS[m.origem] || m.origem, privacidade_em: m.privacidade_em,
    indicado_por_lideranca_id: m.indicado_por_lideranca_id ?? null, geo_origem: m.geo_origem ?? null,
    anonimizado: !!m.anonimizado_em, demo: !!m.demo, criado_em: m.criado_em, atualizado_em: m.atualizado_em,
    ...(m.total_demandas !== undefined ? { total_demandas: m.total_demandas, abertas: m.abertas } : {}),
  };
}

const buscar = (id) => db.prepare("SELECT * FROM municipes WHERE id = ?").get(Number(id));

/** Valida campos de cadastro/edição. `parcial` = só os campos enviados. */
function validar(dados, { parcial = false } = {}) {
  const d = {};
  const tem = (k) => !parcial || dados[k] !== undefined;
  if (tem("nome")) { d.nome = limpar(dados.nome, 120).replace(/\s+/g, " "); if (d.nome.length < 3) throw erro(422, "Informe o nome."); }
  if (tem("telefone")) {
    const bruto = limpar(dados.telefone, 40);
    d.telefone = bruto ? normalizarTelefone(bruto) : null;
    if (bruto && !d.telefone) throw erro(422, "Telefone inválido. Use DDD + número.");
  }
  if (tem("email")) { d.email = limpar(dados.email, 120).toLowerCase() || null; if (d.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(d.email)) throw erro(422, "E-mail inválido."); }
  if (tem("nascimento")) { const b = limpar(dados.nascimento, 20); d.nascimento = b ? normalizarData(b) : null; if (b && !d.nascimento) throw erro(422, "Data de nascimento inválida."); }
  for (const [k, max] of [["endereco", 200], ["bairro", 80], ["observacoes", 2000]]) if (tem(k)) d[k] = limpar(dados[k], max) || null;
  if (tem("etiquetas")) d.etiquetas = JSON.stringify(etiquetasDe(dados.etiquetas));
  for (const k of ["latitude", "longitude"]) if (dados[k] !== undefined) { const n = parseFloat(dados[k]); d[k] = Number.isFinite(n) ? n : null; }
  if (d.latitude !== undefined) d.geo_origem = d.latitude != null ? "manual" : null;
  // fase 7: quem trouxe o munícipe ao gabinete
  if (dados.indicado_por_lideranca_id !== undefined) {
    const lid = dados.indicado_por_lideranca_id ? Number(dados.indicado_por_lideranca_id) : null;
    if (lid && !db.prepare("SELECT 1 FROM liderancas WHERE id = ?").get(lid)) throw erro(422, "Liderança não encontrada.");
    d.indicado_por_lideranca_id = lid;
  }
  return d;
}

/** Procura alguém que já esteja cadastrado (telefone, ou nome + nascimento). */
function duplicadoDe({ telefone, nome, nascimento }, ignorarId = 0) {
  if (telefone) {
    const m = db.prepare("SELECT * FROM municipes WHERE telefone = ? AND id <> ? AND anonimizado_em IS NULL ORDER BY id LIMIT 1").get(telefone, ignorarId);
    if (m) return { municipe: m, motivo: "telefone" };
  }
  if (nome && nascimento) {
    const m = db.prepare("SELECT * FROM municipes WHERE nascimento = ? AND id <> ? AND anonimizado_em IS NULL").all(nascimento, ignorarId)
      .find((x) => semAcento(x.nome) === semAcento(nome));
    if (m) return { municipe: m, motivo: "nome e nascimento" };
  }
  return null;
}

function criar(dados, usuario, { origem = "presencial", forcar = false } = {}) {
  const d = validar(dados);
  if (!forcar) {
    const dup = duplicadoDe(d);
    if (dup) throw erro(409, `Já existe ${dup.municipe.nome} com o mesmo ${dup.motivo}.`, { existente: paraApi(dup.municipe) });
  }
  const id = Number(db.prepare(`INSERT INTO municipes (nome, telefone, email, endereco, bairro, latitude, longitude, nascimento, etiquetas, observacoes,
                                  origem, privacidade_em, demo, criado_por, geo_origem, indicado_por_lideranca_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(d.nome, d.telefone ?? null, d.email ?? null, d.endereco ?? null, d.bairro ?? null, d.latitude ?? null, d.longitude ?? null,
         d.nascimento ?? null, d.etiquetas ?? "[]", d.observacoes ?? null, ORIGENS[origem] ? origem : "presencial",
         dados.privacidade_em || null, modoDemonstracao() ? 1 : 0, usuario?.id ?? null, d.geo_origem ?? null, d.indicado_por_lideranca_id ?? null).lastInsertRowid);
  return buscar(id);
}

function editar(id, dados, usuario) {
  const antes = buscar(id);
  if (!antes) throw erro(404, "Munícipe não encontrado.");
  if (antes.anonimizado_em) throw erro(409, "Este cadastro foi anonimizado e não pode ser editado.");
  const d = validar(dados, { parcial: true });
  if (d.telefone) {
    const dup = duplicadoDe({ telefone: d.telefone }, antes.id);
    if (dup) throw erro(409, `O telefone já está no cadastro de ${dup.municipe.nome}.`, { existente: paraApi(dup.municipe) });
  }
  if (d.endereco !== undefined && d.endereco !== antes.endereco && antes.geo_origem === "geocodificado" && d.latitude === undefined)
    Object.assign(d, { latitude: null, longitude: null, geo_origem: null });
  const campos = Object.keys(d);
  if (campos.length) db.prepare(`UPDATE municipes SET ${campos.map((c) => `${c} = ?`).join(", ")}, atualizado_em = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`)
    .run(...campos.map((c) => d[c]), antes.id);
  return { antes, depois: buscar(antes.id) };
}

/** Completa um cadastro existente com dados novos (sem apagar o que já existe). */
function mesclar(existente, novos) {
  const d = {};
  for (const k of ["telefone", "email", "endereco", "bairro", "nascimento", "latitude", "longitude"])
    if ((existente[k] === null || existente[k] === "") && novos[k] != null && novos[k] !== "") d[k] = novos[k];
  const etq = etiquetasDe([...JSON.parse(existente.etiquetas || "[]"), ...JSON.parse(novos.etiquetas || "[]")]);
  if (etq.length !== JSON.parse(existente.etiquetas || "[]").length) d.etiquetas = JSON.stringify(etq);
  if (novos.observacoes && !(existente.observacoes || "").includes(novos.observacoes))
    d.observacoes = [existente.observacoes, novos.observacoes].filter(Boolean).join("\n").slice(0, 2000);
  if (d.endereco !== undefined && d.endereco !== antes.endereco && antes.geo_origem === "geocodificado" && d.latitude === undefined)
    Object.assign(d, { latitude: null, longitude: null, geo_origem: null });
  const campos = Object.keys(d);
  if (campos.length) db.prepare(`UPDATE municipes SET ${campos.map((c) => `${c} = ?`).join(", ")}, atualizado_em = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`)
    .run(...campos.map((c) => d[c]), existente.id);
  return campos;
}

/** Demanda vinda do formulário público: acha a pessoa pelo WhatsApp ou cria o cadastro. */
function doFormulario(f) {
  const existente = duplicadoDe({ telefone: f.whatsapp })?.municipe;
  if (existente) {
    mesclar(existente, { email: f.email, endereco: f.logradouro, bairro: f.bairro, latitude: f.latitude, longitude: f.longitude, etiquetas: "[]" });
    if (!existente.privacidade_em) db.prepare("UPDATE municipes SET privacidade_em = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(existente.id);
    return existente.id;
  }
  return Number(db.prepare(`INSERT INTO municipes (nome, telefone, email, endereco, bairro, latitude, longitude, origem, privacidade_em, demo)
                            VALUES (?,?,?,?,?,?,?, 'formulario', strftime('%Y-%m-%dT%H:%M:%fZ','now'), ?)`)
    .run(f.nome, f.whatsapp, f.email, f.logradouro, f.bairro, f.latitude, f.longitude, modoDemonstracao() ? 1 : 0).lastInsertRowid);
}

/* ------------------------------ Consultas ------------------------------ */
const ABERTAS = `(${Object.keys(ETAPAS).filter((e) => ETAPAS[e].aberta).map((e) => `'${e}'`).join(",")})`;
const COLUNAS_LISTA = `m.*, (SELECT COUNT(*) FROM demandas d WHERE d.municipe_id = m.id) total_demandas,
  (SELECT COUNT(*) FROM demandas d WHERE d.municipe_id = m.id AND d.etapa IN ${ABERTAS}) abertas`;

function filtros(q) {
  const where = ["m.anonimizado_em IS NULL"], args = [];
  const t = limpar(q.busca, 80);
  if (t) {
    const dig = t.replace(/\D/g, "");
    where.push(`(m.nome LIKE ? OR m.email LIKE ? OR m.bairro LIKE ? OR m.endereco LIKE ? OR m.etiquetas LIKE ?${dig.length >= 4 ? " OR m.telefone LIKE ?" : ""})`);
    args.push(...Array(5).fill(`%${t}%`), ...(dig.length >= 4 ? [`%${dig}%`] : []));
  }
  if (q.bairro) { where.push("m.bairro = ?"); args.push(String(q.bairro)); }
  if (q.etiqueta) { where.push("m.etiquetas LIKE ?"); args.push(`%"${String(q.etiqueta).toLowerCase().replace(/["%_]/g, "")}"%`); }
  if (q.aniversario) {
    const md = diasDoPeriodo(q.aniversario);
    if (md) { where.push(`substr(m.nascimento, 6) IN (${md.map(() => "?").join(",")})`); args.push(...md); }
  }
  return { sql: "WHERE " + where.join(" AND "), args };
}

/** Lista de "MM-DD" do período (dia, semana a partir de hoje, ou mês) no fuso de Brasília. */
function diasDoPeriodo(periodo, hoje = new Date()) {
  const base = new Date(hoje.toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
  const md = (d) => `${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  if (periodo === "dia") return [md(base)];
  if (periodo === "semana") return Array.from({ length: 7 }, (_, i) => md(new Date(base.getFullYear(), base.getMonth(), base.getDate() + i)));
  if (periodo === "mes") { const n = new Date(base.getFullYear(), base.getMonth() + 1, 0).getDate(); return Array.from({ length: n }, (_, i) => md(new Date(base.getFullYear(), base.getMonth(), i + 1))); }
  return null;
}

function listar(q = {}) {
  const f = filtros(q);
  const limite = Math.min(Math.max(parseInt(q.limite) || 50, 1), 200);
  const pagina = Math.max(parseInt(q.pagina) || 1, 1);
  const ordem = { nome: "m.nome COLLATE NOCASE", recentes: "m.id DESC", aniversario: "substr(m.nascimento, 6), m.nome", demandas: "total_demandas DESC, m.nome" }[q.ordem] || "m.nome COLLATE NOCASE";
  const total = db.prepare(`SELECT COUNT(*) n FROM municipes m ${f.sql}`).get(...f.args).n;
  const linhas = db.prepare(`SELECT ${COLUNAS_LISTA} FROM municipes m ${f.sql} ORDER BY ${ordem} LIMIT ? OFFSET ?`).all(...f.args, limite, (pagina - 1) * limite).map(paraApi);
  return { total, pagina, limite, linhas };
}

function contadores() {
  const aniv = (p) => db.prepare(`SELECT COUNT(*) n FROM municipes m ${filtros({ aniversario: p }).sql}`).get(...filtros({ aniversario: p }).args).n;
  return {
    total: db.prepare("SELECT COUNT(*) n FROM municipes WHERE anonimizado_em IS NULL").get().n,
    novos_30_dias: db.prepare("SELECT COUNT(*) n FROM municipes WHERE anonimizado_em IS NULL AND criado_em >= strftime('%Y-%m-%dT%H:%M:%fZ','now','-30 days')").get().n,
    aniversariantes: { dia: aniv("dia"), semana: aniv("semana"), mes: aniv("mes") },
    etiquetas: db.prepare("SELECT j.value e, COUNT(*) n FROM municipes, json_each(municipes.etiquetas) j WHERE anonimizado_em IS NULL GROUP BY j.value ORDER BY n DESC LIMIT 30").all().map((x) => ({ ...x })),
    bairros: db.prepare("SELECT DISTINCT bairro FROM municipes WHERE bairro IS NOT NULL AND anonimizado_em IS NULL ORDER BY bairro").all().map((x) => x.bairro),
  };
}

function ficha(id) {
  const m = db.prepare(`SELECT ${COLUNAS_LISTA} FROM municipes m WHERE m.id = ?`).get(Number(id));
  if (!m) return null;
  const demandas = db.prepare(`SELECT d.id, d.protocolo, d.titulo, d.etapa, d.prioridade, d.criado_em, d.bairro, t.nome tipo
                               FROM demandas d LEFT JOIN tipos_demanda t ON t.id = d.tipo_id WHERE d.municipe_id = ? ORDER BY d.id DESC`).all(m.id)
    .map((d) => ({ ...d, etapa_nome: nomeEtapa(d.etapa) }));
  const lid = m.indicado_por_lideranca_id ? db.prepare("SELECT id, nome FROM liderancas WHERE id = ?").get(m.indicado_por_lideranca_id) : null;
  const ehLideranca = db.prepare("SELECT id FROM liderancas WHERE municipe_id = ? AND ativo = 1").get(m.id);
  return { ...paraApi(m), demandas, indicado_por: lid ? { ...lid } : null, lideranca_id: ehLideranca?.id ?? null };
}

/** LGPD: apaga os dados pessoais, mantendo as demandas (sem identificação) para a estatística. */
function anonimizar(id) {
  const m = buscar(id);
  if (!m) throw erro(404, "Munícipe não encontrado.");
  if (m.anonimizado_em) return m;
  transacao(() => {
    db.prepare(`UPDATE municipes SET nome = 'Munícipe anonimizado', telefone = NULL, email = NULL, endereco = NULL, latitude = NULL, longitude = NULL,
                nascimento = NULL, etiquetas = '[]', observacoes = NULL, anonimizado_em = strftime('%Y-%m-%dT%H:%M:%fZ','now'),
                atualizado_em = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`).run(m.id);
    db.prepare("UPDATE demandas SET nome = 'Munícipe anonimizado', whatsapp = '', email = NULL WHERE municipe_id = ?").run(m.id);
    // fase 7: se a pessoa também era liderança, os dados pessoais copiados para lá também saem
    db.prepare(`UPDATE liderancas SET nome = 'Liderança anonimizada', telefone = NULL, email = NULL, endereco = NULL, latitude = NULL,
                longitude = NULL, geo_origem = NULL, observacoes = NULL, municipe_id = NULL, ativo = 0 WHERE municipe_id = ?`).run(m.id);
    // fase 8: citações nas páginas do Planner
    require("./planner/planner").anonimizarMunicipe(m.id);
    // o registro de auditoria não pode guardar o que acabou de ser apagado
    db.prepare("UPDATE auditoria SET antes = NULL, depois = NULL WHERE tabela = 'municipes' AND registro_id = ?").run(String(m.id));
  });
  return buscar(m.id);
}

function csv(q) {
  const linhas = db.prepare(`SELECT ${COLUNAS_LISTA} FROM municipes m ${filtros(q).sql} ORDER BY m.nome COLLATE NOCASE`).all(...filtros(q).args);
  const col = ["Nome", "Telefone", "E-mail", "Endereço", "Bairro", "Nascimento", "Etiquetas", "Observações", "Origem", "Demandas", "Cadastrado em"];
  const esc = (v) => { const s = v == null ? "" : String(v); return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const corpo = linhas.map((m) => [m.nome, formatarTelefone(m.telefone), m.email, m.endereco, m.bairro,
    m.nascimento ? m.nascimento.split("-").reverse().join("/") : "", JSON.parse(m.etiquetas).join(", "), m.observacoes,
    ORIGENS[m.origem] || m.origem, m.total_demandas, new Date(m.criado_em).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })].map(esc).join(";"));
  return { texto: "﻿" + [col.join(";"), ...corpo].join("\r\n"), total: linhas.length };
}

module.exports = { paraApi, buscar, validar, criar, editar, mesclar, duplicadoDe, doFormulario, listar, contadores, ficha, anonimizar, csv,
  normalizarData, etiquetasDe, diasDoPeriodo, semAcento };
