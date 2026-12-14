"use strict";
/** Equipe, permissões, auditoria e busca global. */
const H = require("../http");
const U = require("../usuarios");
const P = require("../permissoes");
const { ACOES, ACOES_NOME, MODULOS, PERFIS } = require("../permissoes-padrao");
const { auditar, listar: listarAuditoria } = require("../auditoria");
const { buscar } = require("../busca");
const { painel } = require("./registro");

const consulta = (req) => Object.fromEntries(new URL(req.url, "http://x").searchParams);
const ipHash = (req) => H.hashIp(H.ipCliente(req));

painel("get", "/api/painel/busca", "logado", (req, res, p, usuario) => H.json(res, 200, buscar(usuario, consulta(req).q)));

painel("get", "/api/painel/equipe", ["equipe", "ver"], (req, res, p, usuario) =>
  H.json(res, 200, { usuarios: U.listar(), perfis: PERFIS, eu: usuario.id,
    pode: { criar: P.pode(usuario, "equipe", "criar"), editar: P.pode(usuario, "equipe", "editar"), excluir: P.pode(usuario, "equipe", "excluir"),
            permissoes: usuario.perfil === "titular", auditoria: P.pode(usuario, "auditoria", "ver") } }));

painel("post", "/api/painel/equipe", ["equipe", "criar"], async (req, res, p, usuario) => {
  const r = U.criar(await H.lerJson(req), usuario);
  auditar({ usuario, acao: "usuario.criar", tabela: "usuarios", registro: r.usuario.id, depois: r.usuario, ipHash: ipHash(req) });
  H.json(res, 201, r);
});

painel("patch", "/api/painel/equipe/:id", ["equipe", "editar"], async (req, res, p, usuario) => {
  const c = await H.lerJson(req);
  if (c.ativo === false && !P.pode(usuario, "equipe", "excluir")) throw new H.ErroHttp(403, "Você não tem permissão para desativar membros.");
  const { antes, depois } = U.editar(p.id, c, usuario);
  auditar({ usuario, acao: depois.ativo === antes.ativo ? "usuario.editar" : depois.ativo ? "usuario.reativar" : "usuario.desativar",
    tabela: "usuarios", registro: depois.id, antes, depois, ipHash: ipHash(req) });
  H.json(res, 200, { usuario: depois });
});

painel("post", "/api/painel/equipe/:id/senha", ["equipe", "editar"], (req, res, p, usuario) => {
  const provisoria = U.redefinirSenha(p.id, usuario);
  auditar({ usuario, acao: "usuario.senha_redefinida", tabela: "usuarios", registro: p.id, ipHash: ipHash(req) });
  H.json(res, 200, { senha_provisoria: provisoria });
});

painel("post", "/api/painel/equipe/:id/2fa", ["equipe", "editar"], (req, res, p, usuario) => {
  U.redefinir2fa(p.id, usuario);
  auditar({ usuario, acao: "usuario.2fa_redefinido", tabela: "usuarios", registro: p.id, ipHash: ipHash(req) });
  H.json(res, 200, { ok: true });
});

painel("get", "/api/painel/permissoes", ["equipe", "ver"], (req, res, p, usuario) =>
  H.json(res, 200, { matriz: P.matrizCompleta(), modulos: Object.fromEntries(Object.entries(MODULOS).filter(([m]) => P.moduloLigado(m))),
    acoes: ACOES, acoes_nome: ACOES_NOME, perfis: PERFIS, pode_editar: usuario.perfil === "titular" }));

painel("put", "/api/painel/permissoes/:perfil", ["equipe", "editar"], async (req, res, p, usuario) => {
  if (usuario.perfil !== "titular") throw new H.ErroHttp(403, "Só o Titular altera as permissões.");
  const c = await H.lerJson(req);
  const { antes, depois } = P.salvarPerfil(p.perfil, c.modulos);
  auditar({ usuario, acao: "permissoes.alterar", tabela: "permissoes_perfil", registro: p.perfil, antes, depois, ipHash: ipHash(req) });
  H.json(res, 200, { matriz: P.matrizCompleta() });
});

painel("get", "/api/painel/auditoria", ["auditoria", "ver"], (req, res) => H.json(res, 200, listarAuditoria(consulta(req))));
