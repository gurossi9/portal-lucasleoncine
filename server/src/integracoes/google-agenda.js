"use strict";
/**
 * Sincronização com o Google Agenda (OAuth 2.0, escopo só de eventos), sem bibliotecas.
 *
 * - Cada pessoa da equipe conecta a própria agenda principal. O refresh token fica cifrado (AES-GCM, SEGREDO_APP).
 * - Vão para a agenda da pessoa os compromissos em que ela é responsável (e, para o Titular, os do vereador sem
 *   responsável). Eventos criados direto no Google entram no portal como compromissos dela.
 * - Janela: 30 dias para trás até 6 meses à frente. Mudança local (google_sinc_em vazio) vence; senão, vale a
 *   versão mais nova do Google (campo `updated`).
 * - Desconectar revoga o acesso, apaga os tokens e mantém os compromissos no portal (e os eventos no Google).
 */
const crypto = require("node:crypto");
const config = require("../config");
const { db } = require("../db");
const { cifrar, decifrar } = require("../auth");

const TZ = "America/Sao_Paulo";
const G = () => config.google;
const ativo = () => !!(G().clienteId && G().segredo);
const urlRetorno = () => `${config.urlPublica}/api/painel/agenda/google/retorno`;
const agoraIso = () => new Date().toISOString();
const estados = new Map(); // state do OAuth → { usuarioId, expira }

class ErroGoogle extends Error {
  constructor(mensagem, status = 502, codigo = null) { super(mensagem); this.status = status; this.codigo = codigo; }
}

/* ------------------------------ Datas ------------------------------ */
const somaDias = (data, n) => new Date(Date.parse(`${data}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const hojeBR = () => new Date().toLocaleDateString("en-CA", { timeZone: TZ });
const janela = () => ({ de: somaDias(hojeBR(), -30), ate: somaDias(hojeBR(), 183) });
/** "2026-12-15T13:00:00Z" → "2026-12-15T10:00" (Brasília). */
const localDe = (iso) => new Date(iso).toLocaleString("sv-SE", { timeZone: TZ, hour12: false }).replace(" ", "T").slice(0, 16);
const maisUmaHora = (local) => localDe(new Date(Date.parse(`${local}:00-03:00`) + 3600e3).toISOString());

function paraGoogle(c) {
  const ev = {
    summary: c.titulo, description: c.descricao || "", location: c.local || "",
    extendedProperties: { private: { portal_gabinete_id: String(c.id) } },
  };
  if (c.dia_inteiro) { ev.start = { date: c.inicio }; ev.end = { date: somaDias(c.fim || c.inicio, 1) }; }
  else { ev.start = { dateTime: `${c.inicio}:00`, timeZone: TZ }; ev.end = { dateTime: `${c.fim || maisUmaHora(c.inicio)}:00`, timeZone: TZ }; }
  return ev;
}

function deGoogle(ev) {
  if (ev.start?.date) {
    const fim = ev.end?.date ? somaDias(ev.end.date, -1) : null;
    return { dia_inteiro: 1, inicio: ev.start.date, fim: fim && fim > ev.start.date ? fim : null };
  }
  return { dia_inteiro: 0, inicio: localDe(ev.start.dateTime), fim: ev.end?.dateTime ? localDe(ev.end.dateTime) : null };
}

/* ------------------------------ OAuth ------------------------------ */
function urlConectar(usuarioId) {
  if (!ativo()) throw new ErroGoogle("Google Agenda não configurado (GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET).", 409);
  const agora = Date.now();
  for (const [k, v] of estados) if (v.expira < agora) estados.delete(k);
  const state = crypto.randomBytes(24).toString("base64url");
  estados.set(state, { usuarioId, expira: agora + 10 * 60e3 });
  const q = new URLSearchParams({ client_id: G().clienteId, redirect_uri: urlRetorno(), response_type: "code", scope: G().escopo,
    access_type: "offline", prompt: "consent", include_granted_scopes: "false", state });
  return `${G().authUrl}?${q}`;
}

async function postForm(url, campos) {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(campos), signal: AbortSignal.timeout(20000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new ErroGoogle(`Google recusou (${r.status}${j.error ? `: ${j.error}` : ""}).`, 502, j.error || null);
  return j;
}

function guardarAcesso(usuarioId, j) {
  db.prepare("UPDATE google_conexoes SET acesso_cifrado = ?, acesso_expira = ? WHERE usuario_id = ?")
    .run(cifrar(j.access_token), new Date(Date.now() + (Number(j.expires_in) || 3600) * 1000).toISOString(), usuarioId);
}

/** Troca o código do retorno do Google pelos tokens e faz a primeira sincronização. */
async function concluir(usuarioId, code, state) {
  const e = estados.get(String(state || ""));
  estados.delete(String(state || ""));
  if (!e || e.usuarioId !== usuarioId || e.expira < Date.now()) throw new ErroGoogle("Pedido de conexão expirado. Tente de novo.", 400);
  if (!code) throw new ErroGoogle("O Google não autorizou a conexão.", 400);
  const j = await postForm(G().tokenUrl, { code, client_id: G().clienteId, client_secret: G().segredo, redirect_uri: urlRetorno(), grant_type: "authorization_code" });
  if (!j.refresh_token) throw new ErroGoogle("O Google não devolveu o acesso permanente. Remova o acesso do portal na sua conta Google e conecte de novo.", 400);
  if (j.scope && !String(j.scope).split(" ").includes(G().escopo)) throw new ErroGoogle("Permissão de eventos da agenda não concedida.", 400);
  db.prepare(`INSERT INTO google_conexoes (usuario_id, refresh_cifrado) VALUES (?, ?)
              ON CONFLICT(usuario_id) DO UPDATE SET refresh_cifrado = excluded.refresh_cifrado, erro = NULL`).run(usuarioId, cifrar(j.refresh_token));
  guardarAcesso(usuarioId, j);
  return sincronizar(usuarioId);
}

async function tokenAcesso(usuarioId) {
  const c = db.prepare("SELECT * FROM google_conexoes WHERE usuario_id = ?").get(usuarioId);
  if (!c) throw new ErroGoogle("Google Agenda não conectado.", 409);
  if (c.acesso_cifrado && c.acesso_expira && Date.parse(c.acesso_expira) > Date.now() + 60e3) return decifrar(c.acesso_cifrado);
  try {
    const j = await postForm(G().tokenUrl, { refresh_token: decifrar(c.refresh_cifrado), client_id: G().clienteId, client_secret: G().segredo, grant_type: "refresh_token" });
    guardarAcesso(usuarioId, j);
    return j.access_token;
  } catch (e) {
    if (e.codigo === "invalid_grant") db.prepare("UPDATE google_conexoes SET erro = ? WHERE usuario_id = ?").run("Acesso revogado no Google. Conecte de novo.", usuarioId);
    throw e;
  }
}

async function api(token, metodo, caminho, { corpo, query } = {}) {
  const url = `${G().apiUrl}/calendars/primary${caminho}${query ? `?${new URLSearchParams(query)}` : ""}`;
  const r = await fetch(url, { method: metodo, headers: { Authorization: `Bearer ${token}`, ...(corpo ? { "Content-Type": "application/json" } : {}) },
    body: corpo ? JSON.stringify(corpo) : undefined, signal: AbortSignal.timeout(20000) });
  if (metodo === "DELETE" && (r.status === 404 || r.status === 410)) return null; // já não existia
  const j = r.status === 204 ? null : await r.json().catch(() => null);
  if (!r.ok) throw new ErroGoogle(`Google Agenda respondeu ${r.status}${j?.error?.message ? `: ${j.error.message}` : ""}.`);
  return j;
}

/* ------------------------------ Sincronização ------------------------------ */
const ehTitular = (usuarioId) => db.prepare("SELECT perfil FROM usuarios WHERE id = ?").get(usuarioId)?.perfil === "titular";
const doUsuario = (usuarioId) => ehTitular(usuarioId)
  ? "(c.responsavel_id = :u OR (c.responsavel_id IS NULL AND c.tipo = 'vereador'))" : "c.responsavel_id = :u";

const emCurso = new Map();
/** Uma sincronização por pessoa de cada vez. */
function sincronizar(usuarioId) {
  if (!emCurso.has(usuarioId)) emCurso.set(usuarioId, executar(usuarioId).finally(() => emCurso.delete(usuarioId)));
  return emCurso.get(usuarioId);
}

async function executar(usuarioId) {
  const r = { enviados: 0, removidos: 0, recebidos: 0, atualizados: 0 };
  try {
    const token = await tokenAcesso(usuarioId);
    const { de, ate } = janela();
    const marcar = db.prepare("UPDATE compromissos SET google_usuario_id = ?, google_evento_id = ?, google_sinc_em = ? WHERE id = ?");

    // 1) o que saiu da agenda desta pessoa (cancelado ou passou para outra pessoa)
    const sair = db.prepare(`SELECT c.* FROM compromissos c WHERE c.google_usuario_id = :u AND c.google_sinc_em IS NULL
      AND (c.cancelado_em IS NOT NULL OR NOT ${doUsuario(usuarioId)})`).all({ u: usuarioId });
    for (const c of sair) {
      await api(token, "DELETE", `/events/${encodeURIComponent(c.google_evento_id)}`);
      marcar.run(null, null, c.cancelado_em ? agoraIso() : null, c.id);
      r.removidos++;
    }
    // 2) novos e alterados no portal
    const enviar = db.prepare(`SELECT c.* FROM compromissos c WHERE ${doUsuario(usuarioId)} AND c.cancelado_em IS NULL
      AND (c.google_usuario_id IS NULL OR c.google_usuario_id = :u)
      AND c.google_sinc_em IS NULL AND substr(COALESCE(c.fim, c.inicio), 1, 10) >= :de AND substr(c.inicio, 1, 10) <= :ate`).all({ u: usuarioId, de, ate });
    for (const c of enviar) {
      const ev = c.google_evento_id && c.google_usuario_id === usuarioId
        ? await api(token, "PATCH", `/events/${encodeURIComponent(c.google_evento_id)}`, { corpo: paraGoogle(c) })
        : await api(token, "POST", "/events", { corpo: paraGoogle(c) });
      marcar.run(usuarioId, ev.id, ev.updated || agoraIso(), c.id);
      r.enviados++;
    }
    // 3) o que mudou no Google
    let pagina = null, conta = null;
    const titular = ehTitular(usuarioId);
    do {
      const j = await api(token, "GET", "/events", { query: { timeMin: `${de}T00:00:00-03:00`, timeMax: `${ate}T23:59:59-03:00`,
        singleEvents: "true", showDeleted: "true", maxResults: "250", ...(pagina ? { pageToken: pagina } : {}) } });
      conta ||= j.summary || null;
      for (const ev of j.items || []) {
        const local = db.prepare("SELECT * FROM compromissos WHERE google_usuario_id = ? AND google_evento_id = ?").get(usuarioId, ev.id);
        if (ev.status === "cancelled") {
          if (local && !local.cancelado_em && local.google_sinc_em) {
            db.prepare("UPDATE compromissos SET cancelado_em = ?, google_sinc_em = ? WHERE id = ?").run(agoraIso(), agoraIso(), local.id);
            r.removidos++;
          }
          continue;
        }
        if (!ev.start) continue;
        const campos = { titulo: String(ev.summary || "(sem título)").slice(0, 160), descricao: ev.description ? String(ev.description).slice(0, 2000) : null,
          local: ev.location ? String(ev.location).slice(0, 300) : null, ...deGoogle(ev) };
        if (local) {
          if (local.cancelado_em || !local.google_sinc_em || !(ev.updated > local.google_sinc_em)) continue; // mudança local vence
          db.prepare(`UPDATE compromissos SET titulo = ?, descricao = ?, local = ?, inicio = ?, fim = ?, dia_inteiro = ?, google_sinc_em = ?,
            atualizado_em = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`)
            .run(campos.titulo, campos.descricao, campos.local, campos.inicio, campos.fim, campos.dia_inteiro, ev.updated, local.id);
          r.atualizados++;
        } else if (!ev.extendedProperties?.private?.portal_gabinete_id) {
          db.prepare(`INSERT INTO compromissos (titulo, descricao, local, inicio, fim, dia_inteiro, tipo, responsavel_id, origem,
              google_usuario_id, google_evento_id, google_sinc_em, criado_por) VALUES (?,?,?,?,?,?,?,?, 'google', ?,?,?,?)`)
            .run(campos.titulo, campos.descricao, campos.local, campos.inicio, campos.fim, campos.dia_inteiro, titular ? "vereador" : "equipe",
              usuarioId, usuarioId, ev.id, ev.updated || agoraIso(), usuarioId);
          r.recebidos++;
        }
      }
      pagina = j.nextPageToken || null;
    } while (pagina);
    db.prepare("UPDATE google_conexoes SET sincronizado_em = ?, erro = NULL, conta = COALESCE(?, conta) WHERE usuario_id = ?").run(agoraIso(), conta, usuarioId);
    return r;
  } catch (e) {
    db.prepare("UPDATE google_conexoes SET erro = COALESCE(erro, ?) WHERE usuario_id = ?").run(String(e.message).slice(0, 300), usuarioId);
    throw e;
  }
}

async function desconectar(usuarioId) {
  const c = db.prepare("SELECT * FROM google_conexoes WHERE usuario_id = ?").get(usuarioId);
  if (!c) return false;
  try { await postForm(G().revokeUrl, { token: decifrar(c.refresh_cifrado) }); } catch { /* já revogado: segue apagando */ }
  db.prepare("DELETE FROM google_conexoes WHERE usuario_id = ?").run(usuarioId);
  db.prepare("UPDATE compromissos SET google_usuario_id = NULL, google_evento_id = NULL, google_sinc_em = NULL WHERE google_usuario_id = ?").run(usuarioId);
  return true;
}

function situacao(usuarioId) {
  const c = db.prepare("SELECT conta, sincronizado_em, erro, criado_em FROM google_conexoes WHERE usuario_id = ?").get(usuarioId);
  return { configurado: ativo(), conectado: !!c, conta: c?.conta || null, sincronizado_em: c?.sincronizado_em || null, erro: c?.erro || null };
}

/** Sincroniza todas as conexões (em segundo plano: depois de mudanças e de tempos em tempos). */
let pendente = null;
function sincronizarTodos() {
  if (!ativo()) return Promise.resolve();
  const ids = db.prepare("SELECT usuario_id FROM google_conexoes WHERE erro IS NULL OR erro NOT LIKE 'Acesso revogado%'").all().map((x) => x.usuario_id);
  return Promise.allSettled(ids.map((id) => sincronizar(id).catch((e) => console.warn(`[google] usuário ${id}: ${e.message}`))));
}
function agendarSincronizacao(atrasoMs = 3000) {
  if (!ativo() || pendente) return;
  pendente = setTimeout(() => { pendente = null; sincronizarTodos(); }, atrasoMs);
  pendente.unref?.();
}
function iniciarAgendador() {
  if (!ativo()) return;
  setInterval(sincronizarTodos, Math.max(5, G().sincronizarMin) * 60e3).unref();
}

module.exports = { ativo, urlConectar, concluir, sincronizar, desconectar, situacao, sincronizarTodos, agendarSincronizacao,
  iniciarAgendador, paraGoogle, deGoogle, janela, urlRetorno };
