"use strict";
/**
 * Fase 10: emendas parlamentares.
 * Status: Indicada → Aprovada → Empenhada → Paga → Entregue. Valores em centavos (indicado ≥ empenhado ≥ pago).
 * Cada emenda pode ter ponto no mapa (marcado, ou localizado pelo endereço em segundo plano — só o endereço sai).
 */
const { db, transacao } = require("./db");
const { modoDemonstracao } = require("./modo");

const STATUS = {
  indicada: { nome: "Indicada", ordem: 1 },
  aprovada: { nome: "Aprovada", ordem: 2 },
  empenhada: { nome: "Empenhada", ordem: 3 },
  paga: { nome: "Paga", ordem: 4 },
  entregue: { nome: "Entregue", ordem: 5 },
};
const AREAS = {
  saude: "Saúde", educacao: "Educação", infraestrutura: "Infraestrutura", esporte: "Esporte e lazer", assistencia: "Assistência social",
  cultura: "Cultura", seguranca: "Segurança", meio_ambiente: "Meio ambiente", outros: "Outros",
};
const erro = (status, msg) => Object.assign(new Error(msg), { status });
const limpar = (v, max) => String(v ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim().slice(0, max);

/** "R$ 150.000,50" | "150000.5" | 150000.5 → centavos. */
function centavos(v) {
  if (v == null || v === "") return 0;
  if (typeof v === "number") { if (!Number.isFinite(v) || v < 0) throw erro(422, "Valor inválido."); return Math.round(v * 100); }
  let s = String(v).replace(/[R$\s]/g, "");
  if (/,\d{1,2}$/.test(s) || (s.includes(",") && s.includes("."))) s = s.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  const n = Number(s);
  if (!Number.isFinite(n) || n < 0) throw erro(422, `Valor inválido: ${String(v).slice(0, 30)}`);
  return Math.round(n * 100);
}

const hojeSP = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
const dataOuHoje = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || "") && !Number.isNaN(Date.parse(v)) ? v : hojeSP());

const buscar = (id) => db.prepare("SELECT * FROM emendas WHERE id = ?").get(Number(id));

function paraApi(e, { completo = false } = {}) {
  if (!e) return null;
  const orgao = e.orgao_id ? db.prepare("SELECT nome FROM orgaos WHERE id = ?").get(e.orgao_id)?.nome : null;
  const o = {
    id: e.id, numero: e.numero, ano: e.ano, rotulo: `Emenda ${e.numero ? `nº ${e.numero}/${e.ano}` : `de ${e.ano} (sem número)`}`,
    objeto: e.objeto, orgao_id: e.orgao_id, orgao: orgao || null, beneficiario: e.beneficiario, area: e.area, area_nome: AREAS[e.area] || e.area,
    bairro: e.bairro, endereco: e.endereco, latitude: e.latitude, longitude: e.longitude, geo_origem: e.geo_origem,
    valor_indicado: e.valor_indicado / 100, valor_empenhado: e.valor_empenhado / 100, valor_pago: e.valor_pago / 100,
    pct_pago: e.valor_indicado ? Math.round((1000 * e.valor_pago) / e.valor_indicado) / 10 : 0,
    status: e.status, status_nome: STATUS[e.status]?.nome || e.status, status_em: e.status_em, entregue_em: e.entregue_em,
    observacoes: e.observacoes, demo: !!e.demo, criado_em: e.criado_em, atualizado_em: e.atualizado_em,
  };
  if (completo) o.historico = db.prepare(`SELECT h.status, h.nota, h.em, u.nome usuario FROM emendas_historico h LEFT JOIN usuarios u ON u.id = h.usuario_id
    WHERE h.emenda_id = ? ORDER BY h.em DESC, h.id DESC`).all(e.id).map((h) => ({ ...h, status_nome: STATUS[h.status]?.nome || h.status }));
  return o;
}

function validar(c, { parcial = false, atual = null } = {}) {
  const d = {};
  const tem = (k) => !parcial || c[k] !== undefined;
  if (tem("objeto")) { d.objeto = limpar(c.objeto, 600); if (d.objeto.length < 5) throw erro(422, "Descreva o objeto da emenda."); }
  if (tem("ano")) { d.ano = Number(c.ano); if (!Number.isInteger(d.ano) || d.ano < 2000 || d.ano > 2100) throw erro(422, "Ano inválido."); }
  if (c.numero !== undefined) d.numero = limpar(c.numero, 30) || null;
  for (const [k, max] of [["beneficiario", 200], ["bairro", 80], ["endereco", 200], ["observacoes", 2000]]) if (c[k] !== undefined) d[k] = limpar(c[k], max) || null;
  if (c.area !== undefined) { if (!AREAS[c.area]) throw erro(422, "Área inválida."); d.area = c.area; }
  if (c.orgao_id !== undefined) {
    d.orgao_id = c.orgao_id ? Number(c.orgao_id) : null;
    if (d.orgao_id && !db.prepare("SELECT 1 FROM orgaos WHERE id = ?").get(d.orgao_id)) throw erro(422, "Órgão não encontrado.");
  }
  for (const k of ["valor_indicado", "valor_empenhado", "valor_pago"]) if (c[k] !== undefined) d[k] = centavos(c[k]);
  if (c.status !== undefined) { if (!STATUS[c.status]) throw erro(422, "Status inválido."); d.status = c.status; }
  for (const k of ["latitude", "longitude"]) if (c[k] !== undefined) { const n = c[k] === "" || c[k] == null ? null : parseFloat(c[k]); d[k] = Number.isFinite(n) ? n : null; }
  if (d.latitude !== undefined || d.longitude !== undefined) {
    if ((d.latitude == null) !== (d.longitude == null)) throw erro(422, "Informe latitude e longitude juntas.");
    d.geo_origem = d.latitude != null ? "manual" : null;
  }
  // endereço mudou e o ponto era aproximado → sai para localizar de novo
  if (atual && (d.endereco !== undefined || d.bairro !== undefined) && atual.geo_origem === "geocodificado" && d.latitude === undefined
      && ((d.endereco ?? atual.endereco) !== atual.endereco || (d.bairro ?? atual.bairro) !== atual.bairro)) Object.assign(d, { latitude: null, longitude: null, geo_origem: null });
  const v = { ...(atual || {}), ...d };
  if ((v.valor_empenhado || 0) > (v.valor_indicado || 0) && v.valor_indicado) throw erro(422, "O valor empenhado não pode passar do valor indicado.");
  if ((v.valor_pago || 0) > Math.max(v.valor_empenhado || 0, v.valor_indicado || 0)) throw erro(422, "O valor pago não pode passar do empenhado.");
  return d;
}

function criar(c, usuario) {
  const d = validar(c);
  d.status ||= "indicada";
  return transacao(() => {
    if (d.numero && db.prepare("SELECT 1 FROM emendas WHERE ano = ? AND numero = ?").get(d.ano, d.numero)) throw erro(409, `Já existe a emenda nº ${d.numero}/${d.ano}.`);
    const campos = { ...d, status_em: new Date().toISOString(), entregue_em: d.status === "entregue" ? dataOuHoje(c.entregue_em) : null,
      demo: modoDemonstracao() ? 1 : 0, criado_por: usuario?.id ?? null };
    const ks = Object.keys(campos);
    const id = Number(db.prepare(`INSERT INTO emendas (${ks.join(",")}) VALUES (${ks.map((k) => ":" + k).join(",")})`).run(campos).lastInsertRowid);
    db.prepare("INSERT INTO emendas_historico (emenda_id, status, nota, usuario_id) VALUES (?,?,?,?)").run(id, d.status, "Cadastrada", usuario?.id ?? null);
    return buscar(id);
  });
}

function editar(id, c, usuario) {
  return transacao(() => {
    const antes = buscar(id);
    if (!antes) throw erro(404, "Emenda não encontrada.");
    const d = validar(c, { parcial: true, atual: antes });
    const ano = d.ano ?? antes.ano, numero = d.numero !== undefined ? d.numero : antes.numero;
    if (numero && db.prepare("SELECT 1 FROM emendas WHERE ano = ? AND numero = ? AND id <> ?").get(ano, numero, antes.id)) throw erro(409, `Já existe a emenda nº ${numero}/${ano}.`);
    if (d.status && d.status !== antes.status) {
      d.status_em = new Date().toISOString();
      d.entregue_em = d.status === "entregue" ? dataOuHoje(c.entregue_em) : null;
      db.prepare("INSERT INTO emendas_historico (emenda_id, status, nota, usuario_id) VALUES (?,?,?,?)").run(antes.id, d.status, limpar(c.nota, 300) || null, usuario?.id ?? null);
    } else if (c.nota && limpar(c.nota, 300)) {
      db.prepare("INSERT INTO emendas_historico (emenda_id, status, nota, usuario_id) VALUES (?,?,?,?)").run(antes.id, antes.status, limpar(c.nota, 300), usuario?.id ?? null);
    }
    const ks = Object.keys(d);
    if (ks.length) db.prepare(`UPDATE emendas SET ${ks.map((k) => `${k} = :${k}`).join(", ")}, atualizado_em = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = :id`).run({ ...d, id: antes.id });
    return { antes, depois: buscar(antes.id) };
  });
}

function excluir(id) {
  const e = buscar(id);
  if (!e) throw erro(404, "Emenda não encontrada.");
  db.prepare("DELETE FROM emendas WHERE id = ?").run(e.id);
  return e;
}

function filtros(q = {}) {
  const onde = [], args = [];
  if (/^\d{4}$/.test(q.ano || "")) { onde.push("e.ano = ?"); args.push(Number(q.ano)); }
  if (q.status && STATUS[q.status]) { onde.push("e.status = ?"); args.push(q.status); }
  if (q.area && AREAS[q.area]) { onde.push("e.area = ?"); args.push(q.area); }
  if (q.bairro) { onde.push("e.bairro = ? COLLATE NOCASE"); args.push(String(q.bairro)); }
  if (q.busca) {
    const b = `%${String(q.busca).trim().slice(0, 80)}%`;
    onde.push("(e.objeto LIKE ? OR e.beneficiario LIKE ? OR e.numero LIKE ? OR e.bairro LIKE ?)"); args.push(b, b, b, b);
  }
  return { sql: onde.length ? "WHERE " + onde.join(" AND ") : "", args };
}

/** Totais dos cards: destinado, pago (% do total), entregues, bairros atendidos. */
function totais(q = {}) {
  const f = filtros(q);
  const t = db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(valor_indicado),0) indicado, COALESCE(SUM(valor_empenhado),0) empenhado, COALESCE(SUM(valor_pago),0) pago,
      SUM(status = 'entregue') entregues, COUNT(DISTINCT CASE WHEN trim(coalesce(bairro,'')) <> '' THEN lower(bairro) END) bairros FROM emendas e ${f.sql}`).get(...f.args);
  return { quantidade: t.n, destinado: t.indicado / 100, empenhado: t.empenhado / 100, pago: t.pago / 100,
    pct_pago: t.indicado ? Math.round((1000 * t.pago) / t.indicado) / 10 : 0, entregues: t.entregues || 0, bairros: t.bairros };
}

function listar(q = {}) {
  const f = filtros(q);
  const itens = db.prepare(`SELECT e.* FROM emendas e ${f.sql} ORDER BY e.ano DESC, CAST(e.numero AS INTEGER) DESC, e.id DESC`).all(...f.args).map((e) => paraApi(e));
  const anos = db.prepare("SELECT DISTINCT ano FROM emendas ORDER BY ano DESC").all().map((r) => r.ano);
  return { itens, totais: totais(q), anos };
}

function csv(q) {
  const brl = (v) => v.toFixed(2).replace(".", ",");
  const esc = (v) => { const s = v == null ? "" : String(v); return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const col = ["Número", "Ano", "Objeto", "Órgão", "Beneficiário", "Área", "Bairro", "Endereço", "Indicado (R$)", "Empenhado (R$)", "Pago (R$)", "Status", "Entregue em"];
  const linhas = listar(q).itens.map((e) => [e.numero, e.ano, e.objeto, e.orgao, e.beneficiario, e.area_nome, e.bairro, e.endereco, brl(e.valor_indicado),
    brl(e.valor_empenhado), brl(e.valor_pago), e.status_nome, e.entregue_em ? e.entregue_em.split("-").reverse().join("/") : ""].map(esc).join(";"));
  return "﻿" + [col.join(";"), ...linhas].join("\r\n");
}

module.exports = { STATUS, AREAS, centavos, buscar, paraApi, validar, criar, editar, excluir, listar, totais, csv };
