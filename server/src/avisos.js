"use strict";
/**
 * Avisos internos (sino do painel): atribuição, mudança de etapa, prazos, pedidos novos.
 * `chave` impede o mesmo aviso duas vezes para a mesma pessoa.
 */
const { db } = require("./db");
const { pode } = require("./permissoes");

function avisar(usuarioId, { tipo, titulo, texto = null, link = null, chave }) {
  if (!usuarioId) return;
  db.prepare(`INSERT INTO avisos (usuario_id, tipo, titulo, texto, link, chave) VALUES (?,?,?,?,?,?)
              ON CONFLICT(usuario_id, chave) DO NOTHING`).run(usuarioId, tipo, String(titulo).slice(0, 200), texto ? String(texto).slice(0, 500) : null, link, chave);
}

/** Avisa todas as pessoas ativas que podem `acao` no `modulo` (menos quem causou o evento). */
function avisarQuemPode(modulo, acao, aviso, exceto = null) {
  const pessoas = db.prepare("SELECT id, perfil FROM usuarios WHERE ativo = 1").all();
  for (const u of pessoas) if (u.id !== exceto && pode(u, modulo, acao)) avisar(u.id, aviso);
}

const hojeBR = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });

/** Gera (uma vez por dia) os avisos de prazo das demandas sob responsabilidade da pessoa. */
function gerarAvisosDePrazo(usuarioId) {
  const hoje = hojeBR();
  const amanha = new Date(Date.parse(hoje + "T12:00:00Z") + 864e5).toISOString().slice(0, 10);
  const linhas = db.prepare(`SELECT id, protocolo, titulo, prazo FROM demandas WHERE responsavel_id = ? AND prazo IS NOT NULL AND prazo <= ?
                             AND etapa IN ('recebido','em_analise','encaminhado','aguardando')`).all(usuarioId, amanha);
  for (const d of linhas) {
    const situacao = d.prazo < hoje ? "venceu" : d.prazo === hoje ? "vence hoje" : "vence amanhã";
    avisar(usuarioId, { tipo: "prazo", titulo: `Prazo ${situacao}: ${d.protocolo}`, texto: d.titulo, link: `#/demandas/${d.protocolo}`, chave: `prazo:${d.id}:${hoje}` });
  }
}

function listar(usuarioId, { somenteNaoLidos = false, limite = 50 } = {}) {
  gerarAvisosDePrazo(usuarioId);
  const linhas = db.prepare(`SELECT id, tipo, titulo, texto, link, lido_em, criado_em FROM avisos WHERE usuario_id = ? ${somenteNaoLidos ? "AND lido_em IS NULL" : ""}
                             ORDER BY id DESC LIMIT ?`).all(usuarioId, Math.min(200, limite)).map((x) => ({ ...x }));
  const nao_lidos = db.prepare("SELECT COUNT(*) n FROM avisos WHERE usuario_id = ? AND lido_em IS NULL").get(usuarioId).n;
  return { avisos: linhas, nao_lidos };
}

function marcarLidos(usuarioId, ids = null) {
  if (Array.isArray(ids) && ids.length)
    db.prepare(`UPDATE avisos SET lido_em = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE usuario_id = ? AND lido_em IS NULL AND id IN (${ids.map(() => "?").join(",")})`)
      .run(usuarioId, ...ids.map(Number));
  else db.prepare("UPDATE avisos SET lido_em = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE usuario_id = ? AND lido_em IS NULL").run(usuarioId);
}

module.exports = { avisar, avisarQuemPode, gerarAvisosDePrazo, listar, marcarLidos, hojeBR };
