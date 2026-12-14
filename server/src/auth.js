"use strict";
/**
 * Login individual: senhas (scrypt), verificação em 2 etapas (TOTP, RFC 6238), códigos de
 * recuperação e sessões por cookie httpOnly. Tudo com o módulo crypto do Node, sem dependências.
 */
const crypto = require("node:crypto");
const config = require("./config");
const { db } = require("./db");
const { modoDemonstracao } = require("./modo");

/* =================================== Senhas =================================== */
const SCRYPT = { N: 16384, r: 8, p: 1, tamanho: 64 };

function hashSenha(senha) {
  const sal = crypto.randomBytes(16);
  const h = crypto.scryptSync(String(senha), sal, SCRYPT.tamanho, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${sal.toString("base64")}$${h.toString("base64")}`;
}

function conferirSenha(senha, guardado) {
  const [alg, N, r, p, sal, hash] = String(guardado || "").split("$");
  if (alg !== "scrypt" || !hash) return false;
  const esperado = Buffer.from(hash, "base64");
  const h = crypto.scryptSync(String(senha), Buffer.from(sal, "base64"), esperado.length, { N: +N, r: +r, p: +p });
  return crypto.timingSafeEqual(h, esperado);
}
/** Hash calculado para login inexistente, para o tempo de resposta não revelar se o usuário existe. */
const HASH_FALSO = hashSenha(crypto.randomBytes(12).toString("hex"));

/** Regras da senha nova. Retorna a mensagem de erro ou null. */
function problemaSenha(senha, login = "") {
  const s = String(senha || "");
  if (s.length < 10) return "A senha precisa ter pelo menos 10 caracteres.";
  if (s.length > 200) return "Senha longa demais.";
  if (login && s.toLowerCase().includes(String(login).toLowerCase())) return "A senha não pode conter o nome de usuário.";
  if (/^(.)\1+$/.test(s) || /^(0123456789|1234567890|abcdefghij)/i.test(s)) return "Escolha uma senha menos óbvia.";
  return null;
}

/* ============================ Cifra dos segredos do 2FA ============================ */
// Chave derivada de SEGREDO_APP (ou SEGREDO_IP, que o Render já gera). Se o segredo mudar,
// os 2FA já ativados deixam de funcionar e precisam ser reconfigurados.
const CHAVE = crypto.hkdfSync("sha256", config.seguranca.segredoApp, "portal-demandas", "segredos-2fa", 32);

function cifrar(texto) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", Buffer.from(CHAVE), iv);
  const dados = Buffer.concat([c.update(String(texto), "utf8"), c.final()]);
  return [iv, c.getAuthTag(), dados].map((b) => b.toString("base64")).join(".");
}
function decifrar(guardado) {
  const [iv, tag, dados] = String(guardado || "").split(".").map((x) => Buffer.from(x, "base64"));
  const d = crypto.createDecipheriv("aes-256-gcm", Buffer.from(CHAVE), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(dados), d.final()]).toString("utf8");
}

/* ===================================== TOTP ===================================== */
const { base32, PASSO_SEG, passoAtual, codigoTotp, conferirTotp, novoSegredoTotp } = require("./totp");

function uriTotp(segredoB32, login) {
  const emissor = `Gabinete ${config.vereador.nome}`;
  return `otpauth://totp/${encodeURIComponent(emissor)}:${encodeURIComponent(login)}?secret=${segredoB32}` +
    `&issuer=${encodeURIComponent(emissor)}&algorithm=SHA1&digits=6&period=${PASSO_SEG}`;
}

/* ============================== Códigos de recuperação ============================== */
const ALFABETO = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // sem 0/O e 1/I
const hashCodigo = (c) => crypto.createHash("sha256").update(String(c).toUpperCase().replace(/[^A-Z0-9]/g, "")).digest("hex");

function novosCodigosRecuperacao(qtd = 8) {
  return Array.from({ length: qtd }, () => {
    const b = crypto.randomBytes(8);
    const s = [...b].map((x) => ALFABETO[x % ALFABETO.length]).join("");
    return `${s.slice(0, 4)}-${s.slice(4)}`;
  });
}

/** Tenta usar um código de recuperação; se servir, ele é apagado. */
function usarCodigoRecuperacao(usuarioId, codigo) {
  const u = db.prepare("SELECT codigos_recuperacao FROM usuarios WHERE id = ?").get(usuarioId);
  const lista = JSON.parse(u?.codigos_recuperacao || "[]");
  const h = hashCodigo(codigo);
  const i = lista.indexOf(h);
  if (i < 0) return false;
  lista.splice(i, 1);
  db.prepare("UPDATE usuarios SET codigos_recuperacao = ? WHERE id = ?").run(JSON.stringify(lista), usuarioId);
  return true;
}

/* ===================================== Sessões ===================================== */
const COOKIE = "sessao";
const OCIOSA_MS = 12 * 3600 * 1000;    // sai sozinho depois de 12 h sem uso
const MAXIMA_MS = 7 * 24 * 3600 * 1000; // e no máximo 7 dias depois do login
const hashToken = (t) => crypto.createHash("sha256").update(t).digest("hex");
const iso = (ms) => new Date(ms).toISOString();

function criarSessao(usuarioId, { ipHash = null, navegador = "" } = {}) {
  const token = crypto.randomBytes(32).toString("base64url");
  db.prepare("INSERT INTO sessoes (id, usuario_id, expira_em, ip_hash, navegador) VALUES (?, ?, ?, ?, ?)")
    .run(hashToken(token), usuarioId, iso(Date.now() + OCIOSA_MS), ipHash, String(navegador).slice(0, 200));
  db.prepare("UPDATE usuarios SET ultimo_acesso = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(usuarioId);
  return { token, maxAgeSeg: OCIOSA_MS / 1000 };
}

function encerrarSessao(token) {
  if (token) db.prepare("DELETE FROM sessoes WHERE id = ?").run(hashToken(token));
}
/** Derruba todas as sessões do usuário (exceto a atual, se informada). */
function encerrarSessoesDoUsuario(usuarioId, excetoToken = null) {
  if (excetoToken) db.prepare("DELETE FROM sessoes WHERE usuario_id = ? AND id <> ?").run(usuarioId, hashToken(excetoToken));
  else db.prepare("DELETE FROM sessoes WHERE usuario_id = ?").run(usuarioId);
}

/** O que falta o usuário fazer antes de usar o painel. */
function pendencias(u) {
  const p = [];
  if (u.deve_trocar_senha) p.push("trocar_senha");
  if (u.perfil === "titular" && !u.totp_ativo && !modoDemonstracao()) p.push("ativar_2fa");
  return p;
}

/** Usuário da sessão do cookie (ou null). Renova o prazo de ociosidade. */
function usuarioDaSessao(token) {
  if (!token) return null;
  const id = hashToken(token);
  const agora = Date.now();
  const s = db.prepare(`SELECT s.id sessao_id, s.criada_em, s.expira_em, s.ultimo_uso, u.* FROM sessoes s
                        JOIN usuarios u ON u.id = s.usuario_id WHERE s.id = ?`).get(id);
  if (!s) return null;
  if (!s.ativo || Date.parse(s.expira_em) <= agora || Date.parse(s.criada_em) + MAXIMA_MS <= agora) {
    db.prepare("DELETE FROM sessoes WHERE id = ?").run(id);
    return null;
  }
  if (agora - Date.parse(s.ultimo_uso) > 5 * 60000)
    db.prepare("UPDATE sessoes SET ultimo_uso = ?, expira_em = ? WHERE id = ?").run(iso(agora), iso(agora + OCIOSA_MS), id);
  const u = { id: s.id, nome: s.nome, login: s.login, email: s.email, perfil: s.perfil, totp_ativo: !!s.totp_ativo,
              deve_trocar_senha: !!s.deve_trocar_senha, demo: !!s.demo };
  u.pendencias = pendencias(u);
  return u;
}

/* ================== Desafio do 2º passo (entre a senha e o código) ================== */
const desafios = new Map(); // token → { usuarioId, expira }

function criarDesafio(usuarioId) {
  const token = crypto.randomBytes(24).toString("base64url");
  desafios.set(token, { usuarioId, expira: Date.now() + 5 * 60000 });
  for (const [k, v] of desafios) if (v.expira < Date.now()) desafios.delete(k);
  return token;
}
function lerDesafio(token) {
  const d = desafios.get(String(token || ""));
  if (!d || d.expira < Date.now()) return null;
  return d;
}
function consumirDesafio(token) { desafios.delete(String(token || "")); }

module.exports = {
  COOKIE, hashSenha, conferirSenha, HASH_FALSO, problemaSenha, cifrar, decifrar,
  base32, codigoTotp, conferirTotp, novoSegredoTotp, uriTotp, passoAtual,
  novosCodigosRecuperacao, hashCodigo, usarCodigoRecuperacao,
  criarSessao, encerrarSessao, encerrarSessoesDoUsuario, usuarioDaSessao, pendencias,
  criarDesafio, lerDesafio, consumirDesafio,
};
