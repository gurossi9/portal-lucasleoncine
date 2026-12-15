"use strict";
/** Fase 12: Posts e stories (projetos de arte, fotos, legenda por IA, aniversário, arte a partir de demanda, vídeo MP4). */
const H = require("../http");
const P = require("../posts");
const config = require("../config");
const { pode } = require("../permissoes");
const { auditar } = require("../auditoria");
const { painel } = require("./registro");

const consulta = (req) => Object.fromEntries(new URL(req.url, "http://x").searchParams);
const ipHash = (req) => H.hashIp(H.ipCliente(req));
const exigir = (usuario, modulo, acao, msg) => { if (!pode(usuario, modulo, acao)) throw new H.ErroHttp(403, msg); };

painel("get", "/api/painel/posts", ["posts", "ver"], async (req, res, p, usuario) => {
  H.json(res, 200, {
    posts: P.listar(consulta(req)),
    modelos: Object.entries(P.MODELOS).map(([id, m]) => ({ id, nome: m.nome, campos: m.campos, formato: m.formato || null })),
    foto_vereador: P.FOTO_VEREADOR,
    formatos: P.FORMATOS, status: P.STATUS,
    gabinete: { nome: config.vereador.nome, cargo: config.vereador.cargo, camara: config.vereador.camara, cidade: config.vereador.cidade, uf: config.vereador.uf,
      ...require("../configuracoes").ler("gabinete", {}) },
    aniversariantes: pode(usuario, "municipes", "ver") ? P.aniversariantes().length : null,
    video_servidor: await P.temFfmpeg(),
  });
});

painel("get", "/api/painel/posts/aniversariantes", ["posts", "ver"], (req, res, p, usuario) => {
  exigir(usuario, "municipes", "ver", "Ver aniversariantes exige acesso a Munícipes.");
  H.json(res, 200, { data: consulta(req).data || null, aniversariantes: P.aniversariantes(consulta(req).data) });
});

painel("post", "/api/painel/posts/aniversario", ["posts", "criar"], async (req, res, p, usuario) => {
  exigir(usuario, "municipes", "ver", "A arte de aniversário exige acesso a Munícipes.");
  const r = P.doAniversario((await H.lerJson(req)).municipe_id, usuario);
  auditar({ usuario, acao: "posts.aniversario", tabela: "posts", registro: String(r.post.id), detalhe: `munícipe ${r.post.municipe_id}`, ipHash: ipHash(req) });
  H.json(res, 201, r);
});

painel("post", "/api/painel/posts/da-demanda", ["posts", "criar"], async (req, res, p, usuario) => {
  exigir(usuario, "demandas", "ver", "Criar arte a partir de demanda exige acesso a Demandas.");
  const corpo = await H.lerJson(req);
  const r = P.daDemanda(corpo.demanda, usuario, corpo.modelo);
  auditar({ usuario, acao: "posts.criar", tabela: "posts", registro: String(r.id), detalhe: `a partir da demanda ${r.protocolo}`, ipHash: ipHash(req) });
  H.json(res, 201, r);
});

painel("post", "/api/painel/posts/legenda", ["posts", "criar"], async (req, res) =>
  H.json(res, 200, await P.legenda(await H.lerJson(req))));

painel("post", "/api/painel/posts/video", ["posts", "ver"], async (req, res) => {
  const fd = await H.lerFormulario(req, 80 * 1024 * 1024);
  const f = fd.get("video");
  if (!f || typeof f === "string") throw new H.ErroHttp(422, "Envie o vídeo.");
  let mp4;
  try { mp4 = await P.converterVideo(Buffer.from(await f.arrayBuffer())); }
  catch (e) {
    if (e.status) return H.json(res, e.status, { erro: e.message });
    console.error("[posts] conversão de vídeo falhou:", e.message);
    return H.json(res, 422, { erro: "Não foi possível converter o vídeo. Baixe em WebM." });
  }
  res.writeHead(200, { "Content-Type": "video/mp4", "Content-Length": mp4.length, "Cache-Control": "no-store" });
  res.end(mp4);
});

painel("get", "/api/painel/posts/:id", ["posts", "ver"], (req, res, p) => H.json(res, 200, P.paraApi(P.buscarOu404(p.id), { completo: true })));

painel("post", "/api/painel/posts", ["posts", "criar"], async (req, res, p, usuario) => {
  const c = await H.lerJson(req);
  const post = P.criar(c, usuario);
  auditar({ usuario, acao: "posts.criar", tabela: "posts", registro: String(post.id), detalhe: post.titulo, ipHash: ipHash(req) });
  H.json(res, 201, P.paraApi(post, { completo: true }));
});

painel("patch", "/api/painel/posts/:id", ["posts", "editar"], async (req, res, p, usuario) => {
  const { antes, depois } = P.editar(p.id, await H.lerJson(req), usuario);
  if (antes.status !== depois.status)
    auditar({ usuario, acao: "posts.status", tabela: "posts", registro: String(depois.id), antes: { status: antes.status }, depois: { status: depois.status }, ipHash: ipHash(req) });
  H.json(res, 200, P.paraApi(depois, { completo: true }));
});

painel("delete", "/api/painel/posts/:id", ["posts", "excluir"], (req, res, p, usuario) => {
  const post = P.excluir(p.id);
  auditar({ usuario, acao: "posts.excluir", tabela: "posts", registro: String(post.id), detalhe: post.titulo, ipHash: ipHash(req) });
  H.json(res, 200, { ok: true });
});

painel("post", "/api/painel/posts/:id/imagens", ["posts", "editar"], async (req, res, p, usuario) => {
  const fd = await H.lerFormulario(req, (config.seguranca.fotoMaxMB + 1) * 1024 * 1024);
  H.json(res, 201, await P.adicionarImagem(p.id, fd.get("foto"), usuario));
});

painel("get", "/api/painel/posts/:id/imagens/:img", ["posts", "ver"], (req, res, p) => H.enviarArquivo(res, P.arquivoImagem(p.id, p.img)));
