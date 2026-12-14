"use strict";
/**
 * Pedidos de agenda vindos da página pública (reunião, visita ao bairro, convite para evento).
 * Protocolo próprio AG-AAAA-NNNNNN. O pedido vira compromisso na fase 5 (Agenda); por enquanto
 * a equipe responde, marca a data combinada e avisa o cidadão pelo WhatsApp (wa.me).
 */
const config = require("./config");
const { db, transacao } = require("./db");
const { proximoNumero, anoBrasilia } = require("./numeracao");
const { normalizarTelefone, formatarTelefone, ehCelular } = require("./telefone");
const { modoDemonstracao } = require("./modo");
const { CanalMensagem } = require("./canal-mensagem");

const TIPOS = { reuniao: "Reunião no gabinete", visita: "Visita ao bairro", evento: "Convite para evento", outro: "Outro" };
const PERIODOS = { manha: "Manhã", tarde: "Tarde", noite: "Noite", qualquer: "Qualquer horário" };
const SITUACOES = {
  novo: { nome: "Novo", publico: "recebido" },
  em_analise: { nome: "Em análise", publico: "em_analise" },
  agendado: { nome: "Agendado", publico: "respondido" },
  recusado: { nome: "Não foi possível agendar", publico: "respondido" },
  cancelado: { nome: "Cancelado", publico: "respondido" },
};
const ETAPAS_PUBLICAS = { recebido: "Recebido", em_analise: "Em análise", respondido: "Respondido" };

const erro = (status, msg) => Object.assign(new Error(msg), { status });
const limpar = (v, max) => String(v ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim().slice(0, max);
const hojeBR = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
const dataValida = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v + "T12:00:00Z"));

function validarPublico(c) {
  const d = {};
  d.nome = limpar(c.nome, 120).replace(/\s+/g, " ");
  if (d.nome.length < 3 || !/\s/.test(d.nome)) throw erro(422, "Informe seu nome completo.");
  d.telefone = normalizarTelefone(limpar(c.telefone, 40));
  if (!d.telefone) throw erro(422, "Informe um telefone com DDD.");
  d.email = limpar(c.email, 120).toLowerCase() || null;
  if (d.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(d.email)) throw erro(422, "E-mail inválido.");
  if (!TIPOS[c.tipo]) throw erro(422, "Escolha o tipo de pedido.");
  d.tipo = c.tipo;
  d.assunto = limpar(c.assunto, 140);
  if (d.assunto.length < 5) throw erro(422, "Conte em poucas palavras o assunto.");
  d.descricao = limpar(c.descricao, 1500) || null;
  d.bairro = limpar(c.bairro, 80) || null;
  d.endereco = limpar(c.endereco, 200) || null;
  if (d.tipo === "visita" && !d.bairro) throw erro(422, "Para visita, informe o bairro.");
  d.data_preferida = limpar(c.data_preferida, 10) || null;
  if (d.data_preferida && (!dataValida(d.data_preferida) || d.data_preferida < hojeBR())) throw erro(422, "A data preferida precisa ser hoje ou depois.");
  d.periodo = PERIODOS[c.periodo] ? c.periodo : "qualquer";
  if (!c.consentimento) throw erro(422, "É preciso aceitar o aviso de privacidade.");
  return d;
}

function proximoProtocolo() {
  const ano = anoBrasilia();
  return `AG-${ano}-${String(proximoNumero("pedido_agenda", ano)).padStart(6, "0")}`;
}

/** Cria o pedido público. Pedido igual (mesmo telefone e assunto) em 10 minutos devolve o mesmo protocolo. */
function criarPublico(c, ipHash) {
  const d = validarPublico(c);
  const dup = db.prepare(`SELECT protocolo FROM pedidos_agenda WHERE telefone = ? AND assunto = ?
                          AND criado_em > strftime('%Y-%m-%dT%H:%M:%fZ','now','-10 minutes')`).get(d.telefone, d.assunto);
  if (dup) return { protocolo: dup.protocolo, duplicado: true };
  const M = require("./municipes");
  let protocolo;
  const id = transacao(() => {
    const municipeId = M.doFormulario({ nome: d.nome, whatsapp: d.telefone, email: d.email, logradouro: d.endereco, bairro: d.bairro, latitude: null, longitude: null });
    protocolo = proximoProtocolo();
    return Number(db.prepare(`INSERT INTO pedidos_agenda (protocolo, nome, telefone, email, municipe_id, tipo, assunto, descricao, bairro, endereco,
                               data_preferida, periodo, consentimento_em, ip_hash, demo)
                              VALUES (?,?,?,?,?,?,?,?,?,?,?,?, strftime('%Y-%m-%dT%H:%M:%fZ','now'), ?, ?)`)
      .run(protocolo, d.nome, d.telefone, d.email, municipeId, d.tipo, d.assunto, d.descricao, d.bairro, d.endereco,
           d.data_preferida, d.periodo, ipHash ?? null, modoDemonstracao() ? 1 : 0).lastInsertRowid);
  });
  require("./avisos").avisarQuemPode("agenda", "editar", { tipo: "pedido_agenda", titulo: `Novo pedido de agenda: ${protocolo}`,
    texto: `${TIPOS[d.tipo]} — ${d.assunto}`, link: `#/agenda/pedidos/${id}`, chave: `pedido_agenda:${id}` });
  return { id, protocolo, duplicado: false };
}

function paraApi(p) {
  if (!p) return null;
  return { ...p, tipo_nome: TIPOS[p.tipo], periodo_nome: PERIODOS[p.periodo], situacao_nome: SITUACOES[p.situacao]?.nome,
           telefone_formatado: formatarTelefone(p.telefone), tem_whatsapp: ehCelular(p.telefone), demo: !!p.demo };
}

const SELECT = `SELECT p.*, u.nome responsavel_nome, t.nome tratado_por_nome FROM pedidos_agenda p
                LEFT JOIN usuarios u ON u.id = p.responsavel_id LEFT JOIN usuarios t ON t.id = p.tratado_por`;

function buscar(id) { return paraApi(db.prepare(`${SELECT} WHERE p.id = ?`).get(Number(id))); }

function listar(q = {}) {
  const where = [], args = [];
  if (q.situacao === "abertos") where.push("p.situacao IN ('novo','em_analise')");
  else if (SITUACOES[q.situacao]) { where.push("p.situacao = ?"); args.push(q.situacao); }
  if (TIPOS[q.tipo]) { where.push("p.tipo = ?"); args.push(q.tipo); }
  const t = limpar(q.busca, 80);
  if (t) {
    const dig = t.replace(/\D/g, "");
    where.push(`(p.protocolo LIKE ? OR p.nome LIKE ? OR p.assunto LIKE ? OR p.bairro LIKE ?${dig.length >= 4 ? " OR p.telefone LIKE ?" : ""})`);
    args.push(...Array(4).fill(`%${t}%`), ...(dig.length >= 4 ? [`%${dig}%`] : []));
  }
  const sql = where.length ? "WHERE " + where.join(" AND ") : "";
  const limite = Math.min(Math.max(parseInt(q.limite) || 30, 1), 100), pagina = Math.max(parseInt(q.pagina) || 1, 1);
  const total = db.prepare(`SELECT COUNT(*) n FROM pedidos_agenda p ${sql}`).get(...args).n;
  const linhas = db.prepare(`${SELECT} ${sql} ORDER BY CASE p.situacao WHEN 'novo' THEN 0 WHEN 'em_analise' THEN 1 ELSE 2 END, p.id DESC LIMIT ? OFFSET ?`)
    .all(...args, limite, (pagina - 1) * limite).map(paraApi);
  const contagem = Object.fromEntries(db.prepare("SELECT situacao, COUNT(*) n FROM pedidos_agenda GROUP BY situacao").all().map((x) => [x.situacao, x.n]));
  return { total, pagina, limite, linhas, contagem };
}

/** Atualiza situação, data combinada, resposta ao cidadão, observação interna e responsável. */
function editar(id, c, usuario) {
  const antes = db.prepare("SELECT * FROM pedidos_agenda WHERE id = ?").get(Number(id));
  if (!antes) throw erro(404, "Pedido não encontrado.");
  const d = {};
  if (c.situacao !== undefined) { if (!SITUACOES[c.situacao]) throw erro(422, "Situação inválida."); d.situacao = c.situacao; }
  if (c.data_agendada !== undefined) {
    const v = limpar(c.data_agendada, 16);
    if (v && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v)) throw erro(422, "Data e hora inválidas.");
    d.data_agendada = v || null;
  }
  if (c.resposta !== undefined) d.resposta = limpar(c.resposta, 1000) || null;
  if (c.observacao !== undefined) d.observacao = limpar(c.observacao, 1000) || null;
  if (c.responsavel_id !== undefined) {
    if (!c.responsavel_id) d.responsavel_id = null;
    else { const u = db.prepare("SELECT id FROM usuarios WHERE id = ? AND ativo = 1").get(Number(c.responsavel_id)); if (!u) throw erro(422, "Responsável inválido."); d.responsavel_id = u.id; }
  }
  const situacaoFinal = d.situacao ?? antes.situacao;
  if (situacaoFinal === "agendado" && !("data_agendada" in d ? d.data_agendada : antes.data_agendada)) throw erro(422, "Informe a data e o horário combinados.");
  const campos = Object.keys(d).filter((k) => d[k] !== antes[k]);
  if (campos.length) {
    const extra = d.situacao && d.situacao !== antes.situacao ? ", tratado_por = ?, tratado_em = strftime('%Y-%m-%dT%H:%M:%fZ','now')" : "";
    db.prepare(`UPDATE pedidos_agenda SET ${campos.map((k) => `${k} = ?`).join(", ")}${extra}, atualizado_em = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`)
      .run(...campos.map((k) => d[k]), ...(extra ? [usuario.id] : []), antes.id);
  }
  if (d.responsavel_id && d.responsavel_id !== antes.responsavel_id && d.responsavel_id !== usuario.id)
    require("./avisos").avisar(d.responsavel_id, { tipo: "atribuicao", titulo: `${usuario.nome} passou a você o pedido de agenda ${antes.protocolo}`,
      texto: antes.assunto, link: `#/agenda/pedidos/${antes.id}`, chave: `atribuicao_pedido:${antes.id}:${d.responsavel_id}:${Date.now()}` });
  return { antes, depois: db.prepare("SELECT * FROM pedidos_agenda WHERE id = ?").get(antes.id), campos };
}

const quando = (v) => (v ? new Date(v + ":00-03:00").toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "long", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "");

/** Texto sugerido para responder ao cidadão, conforme a situação. */
function textoSugerido(p) {
  const primeiro = String(p.nome).split(" ")[0];
  const gab = `Gabinete do Vereador ${config.vereador.nome}`;
  if (p.resposta) return `Olá, ${primeiro}! Sobre seu pedido de agenda ${p.protocolo}: ${p.resposta} ${gab}`;
  if (p.situacao === "agendado") return `Olá, ${primeiro}! Seu pedido ${p.protocolo} (${p.assunto}) foi agendado para ${quando(p.data_agendada)}. Qualquer mudança, avisamos por aqui. ${gab}`;
  if (p.situacao === "recusado") return `Olá, ${primeiro}! Sobre seu pedido ${p.protocolo} (${p.assunto}): infelizmente não conseguimos encaixar na agenda neste momento. Se quiser, responda esta mensagem para combinarmos outra forma de atendimento. ${gab}`;
  return `Olá, ${primeiro}! Aqui é do ${gab}. Recebemos seu pedido de agenda ${p.protocolo} (${p.assunto}) e vamos retornar em breve.`;
}

function prepararMensagem(id, texto) {
  const p = db.prepare("SELECT * FROM pedidos_agenda WHERE id = ?").get(Number(id));
  if (!p) throw erro(404, "Pedido não encontrado.");
  const t = limpar(texto, 2000) || textoSugerido(p);
  return { ...CanalMensagem.preparar(p.telefone, t), texto: t, canal: CanalMensagem.nome };
}

/** Consulta pública (mesma regra das demandas: protocolo + 4 últimos dígitos do telefone). Sem dados internos. */
function consultaPublica(protocolo, finais) {
  const p = db.prepare("SELECT * FROM pedidos_agenda WHERE protocolo = ?").get(String(protocolo).toUpperCase());
  if (!p || !/^\d{4}$/.test(finais) || !p.telefone.endsWith(finais)) return null;
  const atual = SITUACOES[p.situacao].publico, ordem = Object.keys(ETAPAS_PUBLICAS);
  return {
    protocolo: p.protocolo, criado_em: p.criado_em, tipo_pedido: TIPOS[p.tipo], assunto: p.assunto, bairro: p.bairro,
    etapa: atual, status: p.situacao === "agendado" ? "Agendado" : p.situacao === "em_analise" ? "Em análise" : atual === "respondido" ? "Respondido" : "Recebido",
    resultado: p.situacao === "agendado" ? `Combinado para ${quando(p.data_agendada)}` : p.situacao === "recusado" ? "Não foi possível agendar" : p.situacao === "cancelado" ? "Pedido cancelado" : null,
    etapas: ordem.map((e, i) => ({ codigo: e, nome: ETAPAS_PUBLICAS[e], feito: i < ordem.indexOf(atual) || (e === atual && e === "respondido"), atual: e === atual })),
    historico: [{ data: p.criado_em, status: "Recebido" }, ...(p.tratado_em && atual !== "recebido" ? [{ data: p.tratado_em, status: SITUACOES[p.situacao].nome }] : [])],
  };
}

module.exports = { TIPOS, PERIODOS, SITUACOES, criarPublico, listar, buscar, editar, prepararMensagem, textoSugerido, consultaPublica, paraApi };
