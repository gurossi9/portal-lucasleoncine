"use strict";
/** Fase 8: Planner (páginas em blocos). */
const H = require("../http");
const P = require("../planner/planner");
const { auditar } = require("../auditoria");
const { pode } = require("../permissoes");
const { painel } = require("./registro");

const consulta = (req) => Object.fromEntries(new URL(req.url, "http://x").searchParams);
const ipHash = (req) => H.hashIp(H.ipCliente(req));
const paginaOu404 = (id) => { const p = P.buscar(id); if (!p) throw new H.ErroHttp(404, "Página não encontrada."); return p; };

painel("get", "/api/painel/planner", ["planner", "ver"], (req, res) => H.json(res, 200, { itens: P.listar(consulta(req)) }));
painel("get", "/api/painel/planner/modelos", ["planner", "ver"], (req, res) =>
  H.json(res, 200, { modelos: Object.entries(P.MODELOS).map(([id, m]) => ({ id, nome: m.nome, descricao: m.descricao })) }));

// páginas que citam um munícipe / demanda / documento (fichas)
painel("get", "/api/painel/planner/citacoes", ["planner", "ver"], (req, res, p, usuario) => {
  const q = consulta(req);
  const modulo = { municipe: "municipes", demanda: "demandas", documento: "documentos" }[q.tipo];
  if (!modulo || !/^\d+$/.test(q.id || "")) throw new H.ErroHttp(422, "Informe tipo e id.");
  if (!pode(usuario, modulo, "ver")) throw new H.ErroHttp(403, "Sem permissão.");
  H.json(res, 200, { itens: P.citadoEm(q.tipo, q.id) });
});

painel("get", "/api/painel/planner/:id", ["planner", "ver"], (req, res, p) => H.json(res, 200, P.paraApi(paginaOu404(p.id))));

painel("post", "/api/painel/planner", ["planner", "criar"], async (req, res, p, usuario) => {
  const pg = P.criar(await H.lerJson(req, 1024 * 1024), usuario);
  auditar({ usuario, acao: "planner.criar", tabela: "planner_paginas", registro: String(pg.id), depois: { titulo: pg.titulo, modelo: pg.modelo }, ipHash: ipHash(req) });
  H.json(res, 201, P.paraApi(pg));
});

painel("patch", "/api/painel/planner/:id", ["planner", "editar"], async (req, res, p, usuario) => {
  const c = await H.lerJson(req, 1024 * 1024);
  const { antes, depois, novos } = P.editar(p.id, c, usuario);
  if (antes.titulo !== depois.titulo || !!antes.arquivada_em !== !!depois.arquivada_em || novos.some((n) => n.tipo === "municipe"))
    auditar({ usuario, acao: "planner.editar", tabela: "planner_paginas", registro: String(depois.id),
      antes: { titulo: antes.titulo, arquivada: !!antes.arquivada_em }, depois: { titulo: depois.titulo, arquivada: !!depois.arquivada_em },
      detalhe: novos.length ? `citou ${novos.map((n) => `${n.tipo} ${n.ref_id}`).join(", ")}` : null, ipHash: ipHash(req) });
  H.json(res, 200, P.paraApi(depois));
});

painel("delete", "/api/painel/planner/:id", ["planner", "excluir"], (req, res, p, usuario) => {
  const pg = P.excluir(p.id);
  auditar({ usuario, acao: "planner.excluir", tabela: "planner_paginas", registro: String(pg.id), antes: { titulo: pg.titulo }, ipHash: ipHash(req) });
  H.json(res, 200, { ok: true });
});

// item de checklist que virou demanda (a demanda é criada pela rota de demandas, com a permissão dela)
painel("post", "/api/painel/planner/:id/blocos/:bloco/demanda", ["planner", "editar"], async (req, res, p, usuario) => {
  const c = await H.lerJson(req);
  if (!pode(usuario, "demandas", "criar")) throw new H.ErroHttp(403, "Seu perfil não pode registrar demandas.");
  const pg = P.ligarDemanda(p.id, p.bloco, c.demanda_id, usuario);
  H.json(res, 200, P.paraApi(pg));
});

// Word ou PDF da página
painel("get", "/api/painel/planner/:id/arquivo", ["planner", "ver"], async (req, res, p, usuario) => {
  paginaOu404(p.id);
  const formato = consulta(req).formato === "docx" ? "docx" : "pdf";
  const r = await P.gerarArquivo(p.id, usuario);
  if (formato === "pdf" && !r.pdf) throw new H.ErroHttp(503, "Não foi possível gerar o PDF agora (LibreOffice indisponível). Baixe em Word.");
  auditar({ usuario, acao: "planner.exportar", tabela: "planner_paginas", registro: String(p.id), detalhe: formato, ipHash: ipHash(req) });
  H.enviarArquivo(res, formato === "pdf" ? r.pdf : r.docx, { download: `${r.nome}.${formato}` });
});
