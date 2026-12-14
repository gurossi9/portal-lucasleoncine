"use strict";
/**
 * Fase 13: Suporte. Qualquer pessoa da equipe abre um chamado (dúvida, problema ou sugestão); quem pode "editar" Suporte
 * (Titular e Chefe, por padrão) vê todos, responde e muda a situação. Cada um vê os próprios.
 * Aviso no sino para quem atende; e-mail para SUPORTE_EMAIL quando EMAIL_PROVEDOR estiver configurado (opcional).
 */
const config = require("./config");
const { db } = require("./db");
const { pode } = require("./permissoes");
const { avisar, avisarQuemPode } = require("./avisos");

const TIPOS = { duvida: "Dúvida", problema: "Problema", sugestao: "Sugestão" };
const STATUS = { aberto: "Aberto", em_andamento: "Em andamento", respondido: "Respondido", fechado: "Fechado" };
const erro = (status, msg) => Object.assign(new Error(msg), { status });
const limpar = (v, max) => String(v ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim().slice(0, max);
const atende = (u) => pode(u, "suporte", "editar");

const COLS = `c.*, u.nome autor_nome, r.nome respondido_por_nome`;
const JUNTA = `FROM suporte_chamados c LEFT JOIN usuarios u ON u.id = c.usuario_id LEFT JOIN usuarios r ON r.id = c.respondido_por`;
const paraApi = (c) => c && ({ id: c.id, tipo: c.tipo, tipo_nome: TIPOS[c.tipo], assunto: c.assunto, mensagem: c.mensagem, pagina: c.pagina,
  status: c.status, status_nome: STATUS[c.status], resposta: c.resposta, autor_nome: c.autor_nome, usuario_id: c.usuario_id,
  respondido_por_nome: c.respondido_por_nome, respondido_em: c.respondido_em, email_enviado: !!c.email_enviado,
  criado_em: c.criado_em, atualizado_em: c.atualizado_em });

function listar(usuario, { status } = {}) {
  const onde = []; const arg = [];
  if (!atende(usuario)) { onde.push("c.usuario_id = ?"); arg.push(usuario.id); }
  if (STATUS[status]) { onde.push("c.status = ?"); arg.push(status); }
  return db.prepare(`SELECT ${COLS} ${JUNTA} ${onde.length ? "WHERE " + onde.join(" AND ") : ""} ORDER BY (c.status IN ('aberto','em_andamento')) DESC, c.id DESC LIMIT 300`)
    .all(...arg).map(paraApi);
}

function buscar(id, usuario) {
  const c = db.prepare(`SELECT ${COLS} ${JUNTA} WHERE c.id = ?`).get(Number(id));
  if (!c || (!atende(usuario) && c.usuario_id !== usuario.id)) throw erro(404, "Chamado não encontrado.");
  return paraApi(c);
}

async function abrir(dados, usuario, { enviarEmail = require("./notificacoes/email").enviarEmail } = {}) {
  const tipo = TIPOS[dados.tipo] ? dados.tipo : "duvida";
  const assunto = limpar(dados.assunto, 120);
  const mensagem = limpar(dados.mensagem, 4000);
  if (assunto.length < 3) throw erro(422, "Escreva um assunto curto.");
  if (mensagem.length < 5) throw erro(422, "Conte o que aconteceu ou o que você precisa.");
  // nos últimos 10 minutos, no máximo 5 chamados por pessoa (evita envio repetido)
  const recentes = db.prepare("SELECT COUNT(*) n FROM suporte_chamados WHERE usuario_id = ? AND criado_em >= ?").get(usuario.id, new Date(Date.now() - 600000).toISOString()).n;
  if (recentes >= 5) throw erro(429, "Você abriu vários chamados agora há pouco. Aguarde alguns minutos.");
  const pagina = /^#\/[\w/-]{0,80}$/.test(dados.pagina || "") ? dados.pagina.replace(/\/[A-Z]{2}-\d{4}-\d{6}.*$/, "/…") : null;
  const id = Number(db.prepare("INSERT INTO suporte_chamados (usuario_id, tipo, assunto, mensagem, pagina, navegador) VALUES (?,?,?,?,?,?)")
    .run(usuario.id, tipo, assunto, mensagem, pagina, limpar(dados.navegador, 200) || null).lastInsertRowid);
  avisarQuemPode("suporte", "editar", { tipo: "suporte", titulo: `${TIPOS[tipo]}: ${assunto}`, texto: `Aberto por ${usuario.nome}`, link: `#/suporte/${id}`, chave: `suporte:${id}` }, usuario.id);
  const para = process.env.SUPORTE_EMAIL;
  if (para && config.email.provedor !== "desligado") {
    try {
      await enviarEmail({ para, assunto: `[Suporte do painel] ${TIPOS[tipo]}: ${assunto}`,
        texto: `${usuario.nome} (${usuario.perfil}) abriu o chamado #${id}.\n\n${mensagem}\n\nTela: ${pagina || "—"}`,
        html: `<p><strong>${esc(usuario.nome)}</strong> abriu o chamado #${id} (${TIPOS[tipo]}).</p><p>${esc(mensagem).replace(/\n/g, "<br>")}</p><p>Tela: ${esc(pagina || "—")}</p>` });
      db.prepare("UPDATE suporte_chamados SET email_enviado = 1 WHERE id = ?").run(id);
    } catch (e) { console.error("[suporte] e-mail não enviado:", e.message); }
  }
  return buscar(id, usuario);
}
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function responder(id, dados, usuario) {
  const antes = buscar(id, usuario);
  const resposta = dados.resposta !== undefined ? limpar(dados.resposta, 4000) || null : undefined;
  // resposta nova num chamado aberto vira "respondido", a menos que quem atende escolha outra situação
  const manteve = !STATUS[dados.status] || dados.status === antes.status;
  const status = resposta && manteve && ["aberto", "em_andamento"].includes(antes.status) ? "respondido" : STATUS[dados.status] ? dados.status : antes.status;
  db.prepare(`UPDATE suporte_chamados SET status = ?, resposta = COALESCE(?, resposta), respondido_por = CASE WHEN ? IS NOT NULL THEN ? ELSE respondido_por END,
      respondido_em = CASE WHEN ? IS NOT NULL THEN strftime('%Y-%m-%dT%H:%M:%fZ','now') ELSE respondido_em END,
      atualizado_em = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`)
    .run(status, resposta ?? null, resposta ?? null, usuario.id, resposta ?? null, antes.id);
  const depois = buscar(id, usuario);
  if (antes.usuario_id && antes.usuario_id !== usuario.id && (resposta || status !== antes.status))
    avisar(antes.usuario_id, { tipo: "suporte", titulo: `Seu chamado "${antes.assunto}": ${STATUS[status]}`, texto: resposta ? resposta.slice(0, 200) : null,
      link: `#/suporte/${antes.id}`, chave: `suporte:${antes.id}:${Date.now()}` });
  return { antes, depois };
}

module.exports = { TIPOS, STATUS, listar, buscar, abrir, responder, atende };
