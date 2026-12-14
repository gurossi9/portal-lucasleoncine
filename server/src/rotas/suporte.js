"use strict";
/** Fase 13: Suporte (chamados da equipe) e Eleições (só estrutura, desligada por padrão com MODULO_ELEICOES). */
const H = require("../http");
const S = require("../suporte");
const { auditar } = require("../auditoria");
const { painel } = require("./registro");

painel("get", "/api/painel/suporte", ["suporte", "ver"], (req, res, p, usuario) => {
  const q = Object.fromEntries(new URL(req.url, "http://x").searchParams);
  H.json(res, 200, { chamados: S.listar(usuario, q), tipos: S.TIPOS, status: S.STATUS, atende: S.atende(usuario),
    email: !!process.env.SUPORTE_EMAIL && require("../config").email.provedor !== "desligado" });
});
painel("get", "/api/painel/suporte/:id", ["suporte", "ver"], (req, res, p, usuario) => H.json(res, 200, S.buscar(p.id, usuario)));
painel("post", "/api/painel/suporte", ["suporte", "criar"], async (req, res, p, usuario) => {
  const c = await S.abrir(await H.lerJson(req, 32 * 1024), usuario);
  H.json(res, 201, c);
});
painel("patch", "/api/painel/suporte/:id", ["suporte", "editar"], async (req, res, p, usuario) => {
  const { antes, depois } = S.responder(p.id, await H.lerJson(req, 32 * 1024), usuario);
  auditar({ usuario, acao: "suporte.responder", tabela: "suporte_chamados", registro: String(depois.id), antes: { status: antes.status }, depois: { status: depois.status } });
  H.json(res, 200, depois);
});

/* Eleições: estrutura reservada. Com MODULO_ELEICOES desligado (padrão), `pode` nega tudo e a rota responde 403. */
painel("get", "/api/painel/eleicoes", ["eleicoes", "ver"], (req, res) =>
  H.json(res, 200, { ativo: true, situacao: "estrutura", funcoes: [],
    aviso: "Módulo reservado. As funções serão definidas com a assessoria jurídica, respeitando a legislação eleitoral; nada aqui usa dados do gabinete." }));
