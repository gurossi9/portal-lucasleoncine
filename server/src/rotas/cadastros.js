"use strict";
/** Tipos de demanda e órgãos (editáveis por quem pode editar os Dados do mandato) e avisos internos. */
const { db } = require("../db");
const H = require("../http");
const { CATEGORIAS } = require("../catalogo");
const { auditar } = require("../auditoria");
const A = require("../avisos");
const { painel } = require("./registro");

const limpar = (v, max) => String(v ?? "").replace(/[\u0000-\u001F\u007F]/g, "").trim().slice(0, max);
const duplicado = (err) => { if (/UNIQUE/.test(err.message)) throw new H.ErroHttp(409, "Já existe um item com esse nome."); throw err; };

painel("post", "/api/painel/tipos", ["mandato", "editar"], async (req, res, p, usuario) => {
  const c = await H.lerJson(req);
  const nome = limpar(c.nome, 60); if (nome.length < 3) throw new H.ErroHttp(422, "Informe o nome do tipo.");
  const categoria = CATEGORIAS[c.categoria] ? c.categoria : "outros";
  let id;
  try { id = Number(db.prepare("INSERT INTO tipos_demanda (nome, categoria, orgao_id, ordem) VALUES (?,?,?, (SELECT COALESCE(MAX(ordem),0)+1 FROM tipos_demanda))")
    .run(nome, categoria, c.orgao_id ? Number(c.orgao_id) : null).lastInsertRowid); } catch (e) { duplicado(e); }
  auditar({ usuario, acao: "cadastro.tipo_criar", tabela: "tipos_demanda", registro: id, depois: { nome, categoria } });
  H.json(res, 201, { id });
});
painel("patch", "/api/painel/tipos/:id", ["mandato", "editar"], async (req, res, p, usuario) => {
  const c = await H.lerJson(req);
  const antes = db.prepare("SELECT * FROM tipos_demanda WHERE id = ?").get(Number(p.id));
  if (!antes) throw new H.ErroHttp(404, "Tipo não encontrado.");
  const nome = c.nome !== undefined ? limpar(c.nome, 60) : antes.nome; if (nome.length < 3) throw new H.ErroHttp(422, "Informe o nome do tipo.");
  const categoria = c.categoria !== undefined ? (CATEGORIAS[c.categoria] ? c.categoria : "outros") : antes.categoria;
  const orgao = c.orgao_id !== undefined ? (c.orgao_id ? Number(c.orgao_id) : null) : antes.orgao_id;
  const ativo = c.ativo !== undefined ? (c.ativo ? 1 : 0) : antes.ativo;
  try { db.prepare("UPDATE tipos_demanda SET nome = ?, categoria = ?, orgao_id = ?, ativo = ? WHERE id = ?").run(nome, categoria, orgao, ativo, antes.id); } catch (e) { duplicado(e); }
  auditar({ usuario, acao: "cadastro.tipo_editar", tabela: "tipos_demanda", registro: antes.id, antes: { ...antes }, depois: { nome, categoria, orgao_id: orgao, ativo } });
  H.json(res, 200, { ok: true });
});

painel("post", "/api/painel/orgaos", ["mandato", "editar"], async (req, res, p, usuario) => {
  const c = await H.lerJson(req);
  const nome = limpar(c.nome, 100); if (nome.length < 3) throw new H.ErroHttp(422, "Informe o nome do órgão.");
  let id;
  try { id = Number(db.prepare("INSERT INTO orgaos (nome, sigla) VALUES (?, ?)").run(nome, limpar(c.sigla, 30) || null).lastInsertRowid); } catch (e) { duplicado(e); }
  auditar({ usuario, acao: "cadastro.orgao_criar", tabela: "orgaos", registro: id, depois: { nome } });
  H.json(res, 201, { id });
});
painel("patch", "/api/painel/orgaos/:id", ["mandato", "editar"], async (req, res, p, usuario) => {
  const c = await H.lerJson(req);
  const antes = db.prepare("SELECT * FROM orgaos WHERE id = ?").get(Number(p.id));
  if (!antes) throw new H.ErroHttp(404, "Órgão não encontrado.");
  const nome = c.nome !== undefined ? limpar(c.nome, 100) : antes.nome; if (nome.length < 3) throw new H.ErroHttp(422, "Informe o nome do órgão.");
  const sigla = c.sigla !== undefined ? limpar(c.sigla, 30) || null : antes.sigla;
  const ativo = c.ativo !== undefined ? (c.ativo ? 1 : 0) : antes.ativo;
  try { db.prepare("UPDATE orgaos SET nome = ?, sigla = ?, ativo = ? WHERE id = ?").run(nome, sigla, ativo, antes.id); } catch (e) { duplicado(e); }
  auditar({ usuario, acao: "cadastro.orgao_editar", tabela: "orgaos", registro: antes.id, antes: { ...antes }, depois: { nome, sigla, ativo } });
  H.json(res, 200, { ok: true });
});

/* ---------------- Avisos (cada pessoa vê só os seus) ---------------- */
painel("get", "/api/painel/avisos", "logado", (req, res, p, usuario) =>
  H.json(res, 200, A.listar(usuario.id, { somenteNaoLidos: new URL(req.url, "http://x").searchParams.get("nao_lidos") === "1" })));
painel("post", "/api/painel/avisos/lidos", "logado", async (req, res, p, usuario) => {
  const c = await H.lerJson(req);
  A.marcarLidos(usuario.id, c.ids);
  H.json(res, 200, A.listar(usuario.id));
});
