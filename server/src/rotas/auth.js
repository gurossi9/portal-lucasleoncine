"use strict";
/**
 * Entrar, sair, 2º passo (2FA), trocar senha e configurar o 2FA.
 * Estas rotas funcionam mesmo com pendências (troca de senha obrigatória, 2FA do Titular).
 */
const config = require("../config");
const H = require("../http");
const A = require("../auth");
const U = require("../usuarios");
const { auditar } = require("../auditoria");
const { permissoesDoUsuario, moduloLigado } = require("../permissoes");
const { MODULOS, PERFIS, ACOES } = require("../permissoes-padrao");
const { modoDemonstracao } = require("../modo");
const { publica } = require("./registro");

const limpar = (v, max) => String(v ?? "").trim().slice(0, max);

function abrirSessao(req, res, usuario) {
  const { token, maxAgeSeg } = A.criarSessao(usuario.id, { ipHash: H.hashIp(H.ipCliente(req)), navegador: req.headers["user-agent"] });
  H.definirCookie(res, A.COOKIE, token, { maxAgeSeg });
}

/** Usuário logado (com pendências ou não). */
function exigirSessao(req) {
  const u = A.usuarioDaSessao(H.lerCookies(req)[A.COOKIE]);
  if (!u) throw new H.ErroHttp(401, "Sua sessão terminou. Entre de novo.");
  return u;
}

publica("post", "/api/auth/entrar", async (req, res) => {
  const c = await H.lerJson(req);
  const login = limpar(c.login, 60).toLowerCase(), senha = String(c.senha ?? "").slice(0, 200);
  const ipHash = H.hashIp(H.ipCliente(req));
  const chaves = ["ip:" + H.ipCliente(req), "login:" + login];
  H.verificarBloqueioLogin(chaves);
  const u = login ? U.buscarPorLogin(login) : null;
  const senhaOk = A.conferirSenha(senha, u ? u.senha_hash : A.HASH_FALSO);
  if (!u || !senhaOk || !u.ativo) {
    H.registrarFalhaLogin(chaves);
    auditar({ login: login || null, acao: "login.falhou", detalhe: u && senhaOk && !u.ativo ? "usuário desativado" : null, ipHash });
    throw new H.ErroHttp(401, "Usuário ou senha incorretos.");
  }
  if (u.totp_ativo) return H.json(res, 200, { etapa: "2fa", desafio: A.criarDesafio(u.id) });
  abrirSessao(req, res, u);
  auditar({ usuario: u, acao: "login", ipHash });
  H.json(res, 200, { etapa: "ok" });
});

publica("post", "/api/auth/2fa", async (req, res) => {
  const c = await H.lerJson(req);
  const ipHash = H.hashIp(H.ipCliente(req));
  const desafio = A.lerDesafio(c.desafio);
  if (!desafio) throw new H.ErroHttp(401, "O tempo para digitar o código acabou. Entre de novo.");
  const chaves = ["ip:" + H.ipCliente(req), "usuario:" + desafio.usuarioId];
  H.verificarBloqueioLogin(chaves);
  const u = U.buscar(desafio.usuarioId);
  const tipo = u?.ativo ? U.conferirSegundoPasso(u.id, c.codigo) : null;
  if (!tipo) {
    H.registrarFalhaLogin(chaves);
    auditar({ usuario: u, acao: "login.2fa_falhou", ipHash });
    throw new H.ErroHttp(401, "Código incorreto.");
  }
  A.consumirDesafio(c.desafio);
  abrirSessao(req, res, u);
  auditar({ usuario: u, acao: "login", detalhe: tipo === "recuperacao" ? "com código de recuperação" : "com app autenticador", ipHash });
  H.json(res, 200, { etapa: "ok", recuperacao_usada: tipo === "recuperacao" });
});

publica("post", "/api/auth/sair", async (req, res) => {
  const token = H.lerCookies(req)[A.COOKIE];
  const u = A.usuarioDaSessao(token);
  A.encerrarSessao(token);
  H.definirCookie(res, A.COOKIE, "", { maxAgeSeg: 0 });
  if (u) auditar({ usuario: u, acao: "logout" });
  H.json(res, 200, { ok: true });
});

publica("get", "/api/auth/eu", async (req, res) => {
  const u = exigirSessao(req);
  const modulos = Object.fromEntries(Object.entries(MODULOS).filter(([m]) => moduloLigado(m)));
  H.json(res, 200, {
    usuario: { ...u, perfil_nome: PERFIS[u.perfil].nome },
    pendencias: u.pendencias,
    permissoes: u.pendencias.length ? {} : permissoesDoUsuario(u),
    modulos, perfis: PERFIS, acoes: ACOES,
    demonstracao: modoDemonstracao(),
    gabinete: { nome: `Gabinete ${config.vereador.nome}`, vereador: config.vereador.nome },
  });
});

publica("post", "/api/auth/senha", async (req, res) => {
  const u = exigirSessao(req);
  const c = await H.lerJson(req);
  U.trocarSenha(u.id, String(c.atual ?? ""), String(c.nova ?? ""));
  A.encerrarSessoesDoUsuario(u.id, H.lerCookies(req)[A.COOKIE]); // derruba os outros aparelhos
  auditar({ usuario: u, acao: "conta.senha_trocada", tabela: "usuarios", registro: u.id });
  H.json(res, 200, { ok: true });
});

publica("post", "/api/auth/2fa/iniciar", async (req, res) => {
  const u = exigirSessao(req);
  H.json(res, 200, U.iniciar2fa(u.id));
});

publica("post", "/api/auth/2fa/ativar", async (req, res) => {
  const u = exigirSessao(req);
  const c = await H.lerJson(req);
  const codigos = U.ativar2fa(u.id, c.codigo);
  auditar({ usuario: u, acao: "conta.2fa_ativado", tabela: "usuarios", registro: u.id });
  H.json(res, 200, { codigos_recuperacao: codigos });
});

publica("post", "/api/auth/2fa/desativar", async (req, res) => {
  const u = exigirSessao(req);
  const c = await H.lerJson(req);
  U.desativar2fa(u.id, String(c.senha ?? ""));
  auditar({ usuario: u, acao: "conta.2fa_desativado", tabela: "usuarios", registro: u.id });
  H.json(res, 200, { ok: true });
});

module.exports = { exigirSessao };
