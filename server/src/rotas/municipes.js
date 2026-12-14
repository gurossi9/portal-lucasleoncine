"use strict";
/** Munícipes: lista, ficha, cadastro, edição, anonimização (LGPD), exportação e importação de planilhas. */
const H = require("../http");
const M = require("../municipes");
const I = require("../importacao");
const { auditar } = require("../auditoria");
const { painel } = require("./registro");

const consulta = (req) => Object.fromEntries(new URL(req.url, "http://x").searchParams);
const ipHash = (req) => H.hashIp(H.ipCliente(req));
/** Para a auditoria: o que mudou, sem repetir o cadastro inteiro. */
const diferenca = (a, b) => { const ch = Object.keys(b).filter((k) => !["atualizado_em", "criado_em"].includes(k) && a[k] !== b[k]);
  return [Object.fromEntries(ch.map((k) => [k, a[k]])), Object.fromEntries(ch.map((k) => [k, b[k]]))]; };

painel("get", "/api/painel/municipes", ["municipes", "ver"], (req, res) => H.json(res, 200, M.listar(consulta(req))));
painel("get", "/api/painel/municipes/contadores", ["municipes", "ver"], (req, res) => H.json(res, 200, M.contadores()));

painel("get", "/api/painel/municipes.csv", ["municipes", "exportar"], (req, res, p, usuario) => {
  const q = consulta(req);
  const { texto, total } = M.csv(q);
  auditar({ usuario, acao: "municipes.exportar", tabela: "municipes", detalhe: `${total} munícipes · filtros ${JSON.stringify(q)}`, ipHash: ipHash(req) });
  res.writeHead(200, { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="municipes-${new Date().toISOString().slice(0, 10)}.csv"`, "Cache-Control": "no-store" });
  res.end(texto);
});

painel("post", "/api/painel/municipes/importar/analisar", ["municipes", "criar"], async (req, res) => {
  const fd = await H.lerFormulario(req, 12 * 1024 * 1024);
  const arq = fd.get("arquivo");
  if (!arq || typeof arq === "string" || !arq.size) throw new H.ErroHttp(422, "Escolha um arquivo .xlsx ou .csv.");
  H.json(res, 200, I.analisar(Buffer.from(await arq.arrayBuffer()), String(arq.name || "planilha").slice(0, 120)));
});
painel("post", "/api/painel/municipes/importar/previa", ["municipes", "criar"], async (req, res) => {
  const c = await H.lerJson(req);
  H.json(res, 200, I.previa(c.token, c.mapa || {}, c.etiqueta));
});
painel("post", "/api/painel/municipes/importar/confirmar", ["municipes", "criar"], async (req, res, p, usuario) => {
  const c = await H.lerJson(req);
  const r = I.confirmar(c.token, c.mapa || {}, { duplicados: c.duplicados === "mesclar" ? "mesclar" : "ignorar", etiqueta: c.etiqueta }, usuario);
  auditar({ usuario, acao: "municipes.importar", tabela: "municipes",
    detalhe: `${r.arquivo}: ${r.criados} novos, ${r.mesclados} mesclados, ${r.ignorados} ignorados, ${r.repetidos} repetidos, ${r.invalidos} inválidos`, ipHash: ipHash(req) });
  H.json(res, 200, r);
});

painel("get", "/api/painel/municipes/:id", ["municipes", "ver"], (req, res, p) => {
  const f = M.ficha(p.id);
  if (!f) throw new H.ErroHttp(404, "Munícipe não encontrado.");
  H.json(res, 200, f);
});

painel("post", "/api/painel/municipes", ["municipes", "criar"], async (req, res, p, usuario) => {
  const c = await H.lerJson(req);
  const m = M.criar(c, usuario, { origem: c.origem || "presencial", forcar: !!c.forcar });
  auditar({ usuario, acao: "municipe.criar", tabela: "municipes", registro: m.id, depois: M.paraApi(m), ipHash: ipHash(req) });
  H.json(res, 201, M.paraApi(m));
});

painel("patch", "/api/painel/municipes/:id", ["municipes", "editar"], async (req, res, p, usuario) => {
  const { antes, depois } = M.editar(p.id, await H.lerJson(req), usuario);
  const [a, d] = diferenca(antes, depois);
  if (Object.keys(d).length) auditar({ usuario, acao: "municipe.editar", tabela: "municipes", registro: depois.id, antes: a, depois: d, ipHash: ipHash(req) });
  H.json(res, 200, M.paraApi(depois));
});

painel("post", "/api/painel/municipes/:id/anonimizar", ["municipes", "excluir"], (req, res, p, usuario) => {
  const m = M.anonimizar(p.id);
  auditar({ usuario, acao: "municipe.anonimizar", tabela: "municipes", registro: m.id, detalhe: "dados pessoais apagados a pedido (LGPD)", ipHash: ipHash(req) });
  H.json(res, 200, M.paraApi(m));
});
