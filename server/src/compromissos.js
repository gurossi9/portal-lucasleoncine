"use strict";
/**
 * Fase 5: agenda do vereador e da equipe.
 *
 * Calendário unificado (eventos()): compromissos + prazos das demandas em aberto (tipo "prazo").
 * Datas em horário de Brasília: "AAAA-MM-DDTHH:MM" (dia inteiro: "AAAA-MM-DD").
 * Cancelar marca cancelado_em (a linha fica para a exclusão chegar ao Google Agenda).
 * Toda mudança zera google_sinc_em, e a sincronização (integracoes/google-agenda.js) leva ao Google.
 */
const { db, transacao } = require("./db");
const { modoDemonstracao } = require("./modo");
const { avisar } = require("./avisos");
const { CATEGORIAS, ETAPAS } = require("./catalogo");

const erro = (status, mensagem, extra = {}) => Object.assign(new Error(mensagem), { status, ...extra });
const limpar = (v, max) => String(v ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").replace(/\r\n?/g, "\n").trim().slice(0, max);
const RE_DATA = /^\d{4}-\d{2}-\d{2}$/, RE_HORA = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const TIPOS = { vereador: "Vereador", equipe: "Equipe" };
const ETAPAS_ABERTAS = Object.entries(ETAPAS).filter(([, e]) => e.aberta).map(([k]) => k);

const SELECT = `SELECT c.*, u.nome responsavel_nome, d.protocolo demanda_protocolo, p.protocolo pedido_protocolo
  FROM compromissos c LEFT JOIN usuarios u ON u.id = c.responsavel_id LEFT JOIN demandas d ON d.id = c.demanda_id
  LEFT JOIN pedidos_agenda p ON p.id = c.pedido_agenda_id`;

const paraApi = (c) => c && ({ ...c, dia_inteiro: !!c.dia_inteiro, demo: !!c.demo, tipo_nome: TIPOS[c.tipo], no_google: !!c.google_evento_id });

function buscar(id) {
  return paraApi(db.prepare(`${SELECT} WHERE c.id = ?`).get(Number(id)));
}

/** Valida e normaliza os campos enviados. `parcial` = edição (só o que veio). */
function normalizar(c, antes = null) {
  const d = {};
  if (c.titulo !== undefined || !antes) {
    d.titulo = limpar(c.titulo, 160);
    if (d.titulo.length < 3) throw erro(422, "Dê um título ao compromisso.", { campos: { titulo: "Obrigatório." } });
  }
  for (const [k, max] of [["descricao", 2000], ["local", 300]]) if (c[k] !== undefined) d[k] = limpar(c[k], max) || null;
  if (c.dia_inteiro !== undefined) d.dia_inteiro = c.dia_inteiro === true || c.dia_inteiro === 1 || c.dia_inteiro === "1" || c.dia_inteiro === "on" ? 1 : 0;
  const diaInteiro = d.dia_inteiro ?? antes?.dia_inteiro ?? 0;
  for (const k of ["inicio", "fim"]) if (c[k] !== undefined) {
    let v = limpar(c[k], 16) || null;
    if (v && diaInteiro) v = v.slice(0, 10);
    if (v && !(diaInteiro ? RE_DATA : RE_HORA).test(v)) throw erro(422, diaInteiro ? "Use a data AAAA-MM-DD." : "Informe data e hora.", { campos: { [k]: "Data inválida." } });
    d[k] = v;
  }
  if (!antes && !d.inicio) throw erro(422, "Informe quando é o compromisso.", { campos: { inicio: "Obrigatório." } });
  // mudou para dia inteiro (ou o contrário) sem mandar as datas: ajusta o formato
  if (d.dia_inteiro !== undefined && antes && d.dia_inteiro !== antes.dia_inteiro) {
    if (d.inicio === undefined) d.inicio = d.dia_inteiro ? antes.inicio.slice(0, 10) : `${antes.inicio.slice(0, 10)}T09:00`;
    if (d.fim === undefined) d.fim = null;
  }
  const inicio = d.inicio ?? antes?.inicio, fim = d.fim !== undefined ? d.fim : antes?.fim;
  if (fim && fim < inicio) throw erro(422, "O fim não pode ser antes do início.", { campos: { fim: "Antes do início." } });
  if (c.tipo !== undefined) { if (!TIPOS[c.tipo]) throw erro(422, "Tipo inválido."); d.tipo = c.tipo; }
  if (c.responsavel_id !== undefined) {
    if (!c.responsavel_id) d.responsavel_id = null;
    else { const u = db.prepare("SELECT id FROM usuarios WHERE id = ? AND ativo = 1").get(Number(c.responsavel_id)); if (!u) throw erro(422, "Responsável inválido."); d.responsavel_id = u.id; }
  }
  if (c.demanda_id !== undefined) {
    if (!c.demanda_id) d.demanda_id = null;
    else { const x = db.prepare("SELECT id, municipe_id FROM demandas WHERE id = ? OR protocolo = ?").get(Number(c.demanda_id) || 0, String(c.demanda_id).toUpperCase()); if (!x) throw erro(422, "Demanda não encontrada."); d.demanda_id = x.id; if (!antes?.municipe_id && x.municipe_id) d.municipe_id = x.municipe_id; }
  }
  return d;
}

function avisarResponsavel(c, usuario) {
  if (!c.responsavel_id || c.responsavel_id === usuario?.id) return;
  avisar(c.responsavel_id, { tipo: "atribuicao", titulo: `${usuario?.nome || "A equipe"} marcou um compromisso para você`,
    texto: `${c.titulo} — ${dataHumana(c)}`, link: `#/agenda/compromisso/${c.id}`, chave: `compromisso:${c.id}:${c.responsavel_id}:${c.inicio}` });
}

function criar(c, usuario, extra = {}) {
  const d = normalizar(c);
  const id = Number(db.prepare(`INSERT INTO compromissos (titulo, descricao, local, inicio, fim, dia_inteiro, tipo, responsavel_id, demanda_id,
      pedido_agenda_id, municipe_id, origem, demo, criado_por) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(d.titulo, d.descricao ?? null, d.local ?? null, d.inicio, d.fim ?? null, d.dia_inteiro ?? 0, d.tipo || "equipe",
      d.responsavel_id === undefined ? usuario?.id ?? null : d.responsavel_id, d.demanda_id ?? null, extra.pedido_agenda_id ?? null,
      d.municipe_id ?? extra.municipe_id ?? null, extra.origem || (d.demanda_id ? "demanda" : "painel"), modoDemonstracao() ? 1 : 0, usuario?.id ?? null).lastInsertRowid);
  const novo = buscar(id);
  avisarResponsavel(novo, usuario);
  if (novo.demanda_id) registrarNaDemanda(novo, usuario, "Compromisso marcado");
  return novo;
}

function editar(id, c, usuario) {
  const antes = buscar(id);
  if (!antes || antes.cancelado_em) throw erro(404, "Compromisso não encontrado.");
  const d = normalizar(c, antes);
  const campos = Object.keys(d).filter((k) => d[k] !== antes[k] && !(k === "dia_inteiro" && !!d[k] === antes.dia_inteiro));
  if (campos.length) db.prepare(`UPDATE compromissos SET ${campos.map((k) => `${k} = ?`).join(", ")}, google_sinc_em = NULL,
      atualizado_em = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`).run(...campos.map((k) => d[k]), antes.id);
  const depois = buscar(antes.id);
  if (campos.includes("responsavel_id") || campos.includes("inicio")) avisarResponsavel(depois, usuario);
  return { antes, depois, campos };
}

function cancelar(id) {
  const antes = buscar(id);
  if (!antes || antes.cancelado_em) throw erro(404, "Compromisso não encontrado.");
  db.prepare(`UPDATE compromissos SET cancelado_em = strftime('%Y-%m-%dT%H:%M:%fZ','now'), google_sinc_em = NULL,
    atualizado_em = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`).run(antes.id);
  if (antes.pedido_agenda_id) db.prepare("UPDATE pedidos_agenda SET compromisso_id = NULL WHERE id = ? AND compromisso_id = ?").run(antes.pedido_agenda_id, antes.id);
  return antes;
}

/** Pedido público de agenda → compromisso (o pedido passa a "agendado"). */
function doPedido(pedidoId, c, usuario) {
  return transacao(() => {
    const p = db.prepare("SELECT * FROM pedidos_agenda WHERE id = ?").get(Number(pedidoId));
    if (!p) throw erro(404, "Pedido não encontrado.");
    if (p.compromisso_id && db.prepare("SELECT 1 FROM compromissos WHERE id = ? AND cancelado_em IS NULL").get(p.compromisso_id))
      throw erro(409, "Este pedido já virou compromisso.", { compromisso_id: p.compromisso_id });
    const inicio = c.inicio || p.data_agendada;
    if (!inicio) throw erro(422, "Informe a data e o horário combinados.", { campos: { inicio: "Obrigatório." } });
    const tipoNome = { reuniao: "Reunião", visita: "Visita", evento: "Evento", outro: "Compromisso" }[p.tipo];
    const novo = criar({
      titulo: c.titulo || (p.assunto.toLowerCase().startsWith(tipoNome.toLowerCase()) ? p.assunto : `${tipoNome}: ${p.assunto}`).slice(0, 160),
      descricao: c.descricao ?? [`Pedido ${p.protocolo} — ${p.nome}`, p.descricao].filter(Boolean).join("\n"),
      local: c.local ?? ([p.endereco, p.bairro].filter(Boolean).join(" — ") || (p.tipo === "reuniao" ? "Gabinete" : null)),
      inicio, fim: c.fim, tipo: c.tipo || "vereador", responsavel_id: c.responsavel_id ?? p.responsavel_id ?? usuario?.id,
    }, usuario, { pedido_agenda_id: p.id, municipe_id: p.municipe_id, origem: "pedido" });
    db.prepare(`UPDATE pedidos_agenda SET compromisso_id = ?, situacao = 'agendado', data_agendada = ?,
      tratado_por = COALESCE(tratado_por, ?), tratado_em = COALESCE(tratado_em, strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      atualizado_em = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`).run(novo.id, novo.dia_inteiro ? `${novo.inicio}T09:00` : novo.inicio, usuario?.id ?? null, p.id);
    return novo;
  });
}

function registrarNaDemanda(c, usuario, nota) {
  try {
    const d = db.prepare("SELECT id, etapa FROM demandas WHERE id = ?").get(c.demanda_id);
    if (d) require("./demandas").registrar(d.id, { tipo: "nota", etapa: d.etapa, nota: `${nota}: ${c.titulo} (${dataHumana(c)})`, usuario });
  } catch { /* histórico é complemento: não impede o compromisso */ }
}

function dataHumana(c) {
  if (c.dia_inteiro) return c.inicio.split("-").reverse().join("/");
  return new Date(`${c.inicio}:00-03:00`).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

/**
 * Calendário entre `de` e `ate` (AAAA-MM-DD, inclusive).
 * Filtros: pessoa (id; inclui os compromissos do vereador quando pessoa=vereador), prazos=0 para esconder prazos.
 */
function eventos({ de, ate, pessoa, prazos, planner } = {}) {
  if (!RE_DATA.test(de || "") || !RE_DATA.test(ate || "")) throw erro(422, "Período inválido.");
  if (Date.parse(ate) - Date.parse(de) > 400 * 864e5) throw erro(422, "Período longo demais.");
  const onde = ["c.cancelado_em IS NULL", "substr(c.inicio, 1, 10) <= ?", "substr(COALESCE(c.fim, c.inicio), 1, 10) >= ?"], args = [ate, de];
  if (pessoa === "vereador") onde.push("c.tipo = 'vereador'");
  else if (/^\d+$/.test(pessoa || "")) { onde.push("c.responsavel_id = ?"); args.push(Number(pessoa)); }
  const itens = db.prepare(`${SELECT} WHERE ${onde.join(" AND ")} ORDER BY c.inicio`).all(...args).map((c) => ({
    chave: `c${c.id}`, id: c.id, categoria: c.tipo, titulo: c.titulo, inicio: c.inicio, fim: c.fim, dia_inteiro: !!c.dia_inteiro,
    local: c.local, responsavel_id: c.responsavel_id, responsavel_nome: c.responsavel_nome, no_google: !!c.google_evento_id,
    demanda_protocolo: c.demanda_protocolo, pedido_protocolo: c.pedido_protocolo, demo: !!c.demo,
  }));
  if (prazos !== "0" && pessoa !== "vereador") {
    const a2 = [de, ate, ...ETAPAS_ABERTAS];
    let filtro = "";
    if (/^\d+$/.test(pessoa || "")) { filtro = "AND d.responsavel_id = ?"; a2.push(Number(pessoa)); }
    for (const d of db.prepare(`SELECT d.id, d.protocolo, d.titulo, d.categoria, d.prazo, d.responsavel_id, u.nome responsavel_nome FROM demandas d
        LEFT JOIN usuarios u ON u.id = d.responsavel_id WHERE d.prazo BETWEEN ? AND ? AND d.etapa IN (${ETAPAS_ABERTAS.map(() => "?").join(",")}) ${filtro}`).all(...a2)) {
      itens.push({ chave: `p${d.id}`, demanda_id: d.id, categoria: "prazo", titulo: `Prazo: ${d.titulo || CATEGORIAS[d.categoria]?.nome || d.protocolo}`, local: d.protocolo,
        inicio: d.prazo, fim: null, dia_inteiro: true, responsavel_id: d.responsavel_id, responsavel_nome: d.responsavel_nome, demanda_protocolo: d.protocolo });
    }
  }
  // fase 8: datas escritas nas páginas do Planner (só quando não há filtro por pessoa)
  if (planner && !pessoa) {
    for (const d of db.prepare(`SELECT d.id, d.pagina_id, d.bloco_id, d.data, d.hora, d.texto, p.titulo FROM planner_datas d
        JOIN planner_paginas p ON p.id = d.pagina_id WHERE p.arquivada_em IS NULL AND d.data BETWEEN ? AND ?`).all(de, ate)) {
      itens.push({ chave: `n${d.id}`, pagina_id: d.pagina_id, bloco_id: d.bloco_id, categoria: "planner", titulo: d.texto || d.titulo, local: `Planner: ${d.titulo}`,
        inicio: d.hora ? `${d.data}T${d.hora}` : d.data, fim: null, dia_inteiro: !d.hora });
    }
  }
  itens.sort((a, b) => a.inicio.localeCompare(b.inicio) || Number(b.dia_inteiro) - Number(a.dia_inteiro));
  const pessoas = db.prepare("SELECT id, nome FROM usuarios WHERE ativo = 1 ORDER BY nome").all().map((x) => ({ ...x }));
  return { de, ate, itens, pessoas };
}

module.exports = { TIPOS, buscar, criar, editar, cancelar, doPedido, eventos, dataHumana, paraApi };
