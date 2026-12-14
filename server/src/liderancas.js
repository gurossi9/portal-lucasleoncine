"use strict";
/**
 * Fase 7: lideranças locais.
 * Uma liderança pode ser (ou não) um munícipe cadastrado; atua em regiões (bairros) e traz pessoas ao gabinete:
 * quem ela trouxe = munícipes com indicado_por_lideranca_id = id (e, por eles, as demandas).
 */
const { db } = require("./db");
const { modoDemonstracao } = require("./modo");
const { normalizarTelefone, formatarTelefone } = require("./telefone");

const erro = (status, msg, extra) => Object.assign(new Error(msg), { status }, extra);
const limpar = (v, max) => String(v ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim().slice(0, max);
const ABERTAS = "('recebido','em_analise','encaminhado','aguardando')";

const buscar = (id) => db.prepare("SELECT * FROM liderancas WHERE id = ?").get(Number(id));

function regioesDe(v) {
  const lista = Array.isArray(v) ? v : String(v || "").split(/[;,\n]/);
  return [...new Set(lista.map((s) => limpar(s, 80)).filter(Boolean))].slice(0, 40);
}

function paraApi(l) {
  if (!l) return null;
  return {
    id: l.id, nome: l.nome, municipe_id: l.municipe_id, telefone: l.telefone, telefone_formatado: l.telefone ? formatarTelefone(l.telefone) : null,
    conversa_url: l.telefone ? require("./canal-mensagem").CanalMensagem.conversa?.(l.telefone) ?? null : null,
    email: l.email, endereco: l.endereco, bairro: l.bairro, regioes: JSON.parse(l.regioes || "[]"),
    latitude: l.latitude, longitude: l.longitude, geo_origem: l.geo_origem, observacoes: l.observacoes,
    ativo: !!l.ativo, demo: !!l.demo, criado_em: l.criado_em, atualizado_em: l.atualizado_em,
    ...(l.trazidos !== undefined ? { trazidos: l.trazidos, demandas: l.demandas, demandas_abertas: l.demandas_abertas } : {}),
  };
}

function validar(dados, { parcial = false } = {}) {
  const d = {};
  const tem = (k) => !parcial || dados[k] !== undefined;
  if (tem("nome")) { d.nome = limpar(dados.nome, 120).replace(/\s+/g, " "); if (d.nome.length < 3) throw erro(422, "Informe o nome da liderança."); }
  if (tem("telefone")) {
    const bruto = limpar(dados.telefone, 40);
    d.telefone = bruto ? normalizarTelefone(bruto) : null;
    if (bruto && !d.telefone) throw erro(422, "Telefone inválido. Use DDD + número.");
  }
  if (tem("email")) { d.email = limpar(dados.email, 120).toLowerCase() || null; if (d.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(d.email)) throw erro(422, "E-mail inválido."); }
  for (const [k, max] of [["endereco", 200], ["bairro", 80], ["observacoes", 2000]]) if (tem(k)) d[k] = limpar(dados[k], max) || null;
  if (tem("regioes")) d.regioes = JSON.stringify(regioesDe(dados.regioes));
  if (dados.municipe_id !== undefined) {
    const id = dados.municipe_id ? Number(dados.municipe_id) : null;
    if (id && !db.prepare("SELECT 1 FROM municipes WHERE id = ? AND anonimizado_em IS NULL").get(id)) throw erro(422, "Munícipe não encontrado.");
    d.municipe_id = id;
  }
  if (dados.ativo !== undefined) d.ativo = dados.ativo ? 1 : 0;
  for (const k of ["latitude", "longitude"]) if (dados[k] !== undefined) { const n = parseFloat(dados[k]); d[k] = Number.isFinite(n) ? n : null; }
  if (d.latitude !== undefined || d.longitude !== undefined) d.geo_origem = d.latitude != null ? "manual" : null;
  return d;
}

/** Cadastro a partir de um munícipe completa nome/telefone/endereço que faltarem. */
function completarDoMunicipe(d) {
  if (!d.municipe_id) return d;
  const m = db.prepare("SELECT nome, telefone, email, endereco, bairro, latitude, longitude FROM municipes WHERE id = ?").get(d.municipe_id);
  for (const k of ["nome", "telefone", "email", "endereco", "bairro"]) if (!d[k] && m[k]) d[k] = m[k];
  if (d.latitude == null && m.latitude != null) Object.assign(d, { latitude: m.latitude, longitude: m.longitude, geo_origem: "manual" });
  return d;
}

function criar(dados, usuario) {
  const nomeMunicipe = !limpar(dados.nome, 120) && dados.municipe_id
    ? db.prepare("SELECT nome FROM municipes WHERE id = ? AND anonimizado_em IS NULL").get(Number(dados.municipe_id))?.nome : null;
  const d = completarDoMunicipe(validar({ ...dados, nome: nomeMunicipe || dados.nome }));
  if (d.municipe_id && db.prepare("SELECT 1 FROM liderancas WHERE municipe_id = ? AND ativo = 1").get(d.municipe_id))
    throw erro(409, "Este munícipe já está cadastrado como liderança.");
  const campos = Object.keys(d);
  const id = Number(db.prepare(`INSERT INTO liderancas (${campos.join(", ")}, demo, criado_por) VALUES (${campos.map(() => "?").join(", ")}, ?, ?)`)
    .run(...campos.map((c) => d[c]), modoDemonstracao() ? 1 : 0, usuario?.id ?? null).lastInsertRowid);
  return buscar(id);
}

function editar(id, dados) {
  const antes = buscar(id);
  if (!antes) throw erro(404, "Liderança não encontrada.");
  const d = validar(dados, { parcial: true });
  // endereço mudou e o ponto era aproximado: apaga o ponto para localizar de novo
  if ((d.endereco !== undefined && d.endereco !== antes.endereco) && antes.geo_origem === "geocodificado" && d.latitude === undefined)
    Object.assign(d, { latitude: null, longitude: null, geo_origem: null });
  const campos = Object.keys(d);
  if (campos.length) db.prepare(`UPDATE liderancas SET ${campos.map((c) => `${c} = ?`).join(", ")}, atualizado_em = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`)
    .run(...campos.map((c) => d[c]), antes.id);
  return { antes, depois: buscar(antes.id) };
}

/** Exclui a liderança; os munícipes que ela trouxe continuam, só sem o vínculo. */
function excluir(id) {
  const antes = buscar(id);
  if (!antes) throw erro(404, "Liderança não encontrada.");
  db.prepare("UPDATE municipes SET indicado_por_lideranca_id = NULL WHERE indicado_por_lideranca_id = ?").run(antes.id);
  db.prepare("DELETE FROM liderancas WHERE id = ?").run(antes.id);
  return antes;
}

const COM_CONTAGENS = `SELECT l.*,
    (SELECT COUNT(*) FROM municipes m WHERE m.indicado_por_lideranca_id = l.id) trazidos,
    (SELECT COUNT(*) FROM demandas d JOIN municipes m ON m.id = d.municipe_id WHERE m.indicado_por_lideranca_id = l.id) demandas,
    (SELECT COUNT(*) FROM demandas d JOIN municipes m ON m.id = d.municipe_id WHERE m.indicado_por_lideranca_id = l.id AND d.etapa IN ${ABERTAS}) demandas_abertas
  FROM liderancas l`;

function listar(q = {}) {
  const where = [], args = [];
  if (q.ativos !== "todos") where.push("l.ativo = 1");
  if (q.busca) { const t = `%${String(q.busca).slice(0, 80)}%`; where.push("(l.nome LIKE ? OR l.bairro LIKE ? OR l.regioes LIKE ?)"); args.push(t, t, t); }
  if (q.bairro) { where.push("(l.bairro = ? OR EXISTS (SELECT 1 FROM json_each(l.regioes) j WHERE j.value = ?))"); args.push(q.bairro, q.bairro); }
  return db.prepare(`${COM_CONTAGENS} ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY l.ativo DESC, l.nome COLLATE NOCASE`).all(...args).map(paraApi);
}

function ficha(id) {
  const l = db.prepare(`${COM_CONTAGENS} WHERE l.id = ?`).get(Number(id));
  if (!l) return null;
  const trazidos = db.prepare(`SELECT m.id, m.nome, m.bairro, m.criado_em,
      (SELECT COUNT(*) FROM demandas d WHERE d.municipe_id = m.id) total_demandas
    FROM municipes m WHERE m.indicado_por_lideranca_id = ? AND m.anonimizado_em IS NULL ORDER BY m.nome COLLATE NOCASE`).all(l.id).map((x) => ({ ...x }));
  const demandas = db.prepare(`SELECT d.protocolo, d.titulo, d.etapa, d.bairro, d.criado_em FROM demandas d JOIN municipes m ON m.id = d.municipe_id
    WHERE m.indicado_por_lideranca_id = ? ORDER BY d.id DESC LIMIT 50`).all(l.id).map((x) => ({ ...x }));
  const municipe = l.municipe_id ? db.prepare("SELECT id, nome FROM municipes WHERE id = ?").get(l.municipe_id) : null;
  return { ...paraApi(l), municipe: municipe ? { ...municipe } : null, trazidos: trazidos, total_trazidos: trazidos.length, demandas_lista: demandas };
}

/** Marca (ou desfaz, com liderancaId null) quem trouxe o munícipe ao gabinete. */
function vincularMunicipe(municipeId, liderancaId) {
  const m = db.prepare("SELECT id, nome, indicado_por_lideranca_id FROM municipes WHERE id = ? AND anonimizado_em IS NULL").get(Number(municipeId));
  if (!m) throw erro(404, "Munícipe não encontrado.");
  if (liderancaId && !buscar(liderancaId)) throw erro(404, "Liderança não encontrada.");
  db.prepare("UPDATE municipes SET indicado_por_lideranca_id = ?, atualizado_em = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?")
    .run(liderancaId ? Number(liderancaId) : null, m.id);
  return { municipe: m, antes: m.indicado_por_lideranca_id, depois: liderancaId ? Number(liderancaId) : null };
}

module.exports = { buscar, paraApi, validar, criar, editar, excluir, listar, ficha, vincularMunicipe, regioesDe };
