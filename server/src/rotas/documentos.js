"use strict";
/** Documentos legislativos (fase 4): lista, editor, rascunho por IA, Word/PDF e modelos por tipo (Dados do mandato). */
const fs = require("node:fs");
const path = require("node:path");
const config = require("../config");
const H = require("../http");
const C = require("../configuracoes");
const Doc = require("../documentos/documentos");
const ia = require("../ia/provedor");
const { auditar } = require("../auditoria");
const { painel } = require("./registro");

const consulta = (req) => Object.fromEntries(new URL(req.url, "http://x").searchParams);
const ipHash = (req) => H.hashIp(H.ipCliente(req));
const docOu404 = (id) => { const d = Doc.buscar(id); if (!d) throw new H.ErroHttp(404, "Documento não encontrado."); return d; };
const TEXTOS = ["assunto", "ementa", "considerandos", "dispositivo", "justificativa"];
const resumo = (d) => Object.fromEntries(["tipo", "numero", "ano", "status", ...TEXTOS].map((k) => [k, d[k]]));

painel("get", "/api/painel/documentos/catalogo", ["documentos", "ver"], (req, res) => H.json(res, 200, {
  tipos: Object.entries(Doc.TIPOS).map(([id, t]) => ({ id, nome: t.nome })),
  status: Object.entries(Doc.STATUS).map(([id, s]) => ({ id, nome: s.nome })),
  ia: ia.situacao(),
}));

painel("get", "/api/painel/documentos", ["documentos", "ver"], (req, res) => H.json(res, 200, Doc.listar(consulta(req))));

painel("post", "/api/painel/documentos", ["documentos", "criar"], async (req, res, p, usuario) => {
  const d = await Doc.criar(await H.lerJson(req), usuario);
  auditar({ usuario, acao: "documento.criar", tabela: "documentos", registro: String(d.id), depois: resumo(d),
    detalhe: d.origem === "ia" ? "rascunho por IA" : d.origem === "modelo" ? "rascunho automático" : null, ipHash: ipHash(req) });
  H.json(res, 201, d);
});

painel("get", "/api/painel/documentos/:id", ["documentos", "ver"], (req, res, p) => H.json(res, 200, docOu404(p.id)));

painel("patch", "/api/painel/documentos/:id", ["documentos", "editar"], async (req, res, p, usuario) => {
  const { antes, depois, campos } = Doc.editar(p.id, await H.lerJson(req), usuario);
  if (campos.length) auditar({ usuario, acao: "documento.editar", tabela: "documentos", registro: String(antes.id),
    antes: Object.fromEntries(campos.map((k) => [k, k === "demandas" ? antes.demandas.map((m) => m.id) : antes[k]])),
    depois: Object.fromEntries(campos.map((k) => [k, k === "demandas" ? depois.demandas.map((m) => m.id) : depois[k]])), ipHash: ipHash(req) });
  H.json(res, 200, depois);
});

painel("post", "/api/painel/documentos/:id/rascunho", ["documentos", "editar"], async (req, res, p, usuario) => {
  const { antes, depois } = await Doc.reescrever(p.id, await H.lerJson(req), usuario);
  auditar({ usuario, acao: "documento.rascunho", tabela: "documentos", registro: String(antes.id), antes: resumo(antes), depois: resumo(depois),
    detalhe: depois.origem === "ia" ? "rascunho por IA" : "rascunho automático", ipHash: ipHash(req) });
  H.json(res, 200, depois);
});

painel("post", "/api/painel/documentos/:id/arquivos", ["documentos", "editar"], async (req, res, p, usuario) => {
  const d = await Doc.gerarArquivos(docOu404(p.id).id);
  auditar({ usuario, acao: "documento.gerar", tabela: "documentos", registro: String(d.id), detalhe: path.basename(d.arquivo_docx), ipHash: ipHash(req) });
  H.json(res, 200, d);
});

const arquivo = (campo) => (req, res, p) => {
  const d = docOu404(p.id);
  if (!d[campo]) throw new H.ErroHttp(404, "Arquivo ainda não gerado.");
  const abs = path.join(config.pastas.dados, d[campo]);
  H.enviarArquivo(res, abs, { download: path.basename(abs) });
};
painel("get", "/api/painel/documentos/:id/documento.docx", ["documentos", "ver"], arquivo("arquivo_docx"));
painel("get", "/api/painel/documentos/:id/documento.pdf", ["documentos", "ver"], arquivo("arquivo_pdf"));

painel("delete", "/api/painel/documentos/:id", ["documentos", "excluir"], (req, res, p, usuario) => {
  const d = Doc.excluir(p.id);
  auditar({ usuario, acao: "documento.excluir", tabela: "documentos", registro: String(d.id), antes: resumo(d), ipHash: ipHash(req) });
  H.json(res, 200, { ok: true });
});

/* ---------------- Modelos por tipo (Dados do mandato) ---------------- */
const limpar = (v, max) => String(v ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").replace(/\r\n?/g, "\n").trim().slice(0, max);
const tipoOu404 = (t) => { if (!Doc.TIPOS[t]) throw new H.ErroHttp(404, "Tipo de documento não encontrado."); return t; };

painel("get", "/api/painel/mandato/documentos", ["mandato", "ver"], (req, res) => {
  const textos = Doc.textosPadrao();
  H.json(res, 200, {
    tipos: Object.entries(Doc.TIPOS).map(([id, t]) => ({
      id, nome: t.nome, ...textos[id], padrao: { vocativo: t.vocativo, fecho: t.fecho, local: t.local },
      modelo_personalizado: fs.existsSync(Doc.modeloPersonalizado(id)),
    })),
    ia: ia.situacao(),
  });
});

painel("patch", "/api/painel/mandato/documentos/:tipo", ["mandato", "editar"], async (req, res, p, usuario) => {
  const tipo = tipoOu404(p.tipo);
  const c = await H.lerJson(req);
  const antes = C.ler("documentos_textos", {}) || {};
  const novo = { ...antes, [tipo]: { ...(antes[tipo] || {}) } };
  for (const [k, max] of [["vocativo", 200], ["fecho", 1000], ["local", 200]]) if (c[k] !== undefined) {
    const v = limpar(c[k], max);
    if (v === Doc.TIPOS[tipo][k] || (c[k] === null)) delete novo[tipo][k]; else novo[tipo][k] = v;
  }
  if (!Object.keys(novo[tipo]).length) delete novo[tipo];
  C.gravar("documentos_textos", novo, usuario.id);
  auditar({ usuario, acao: "mandato.documentos", tabela: "configuracoes", registro: tipo, antes: antes[tipo] || null, depois: novo[tipo] || null });
  H.json(res, 200, { ok: true });
});

painel("get", "/api/painel/mandato/documentos/:tipo/modelo.docx", ["mandato", "ver"], (req, res, p) => {
  const tipo = tipoOu404(p.tipo);
  H.enviarArquivo(res, Doc.modeloDoTipo(tipo), { download: `modelo-${tipo}.docx` });
});

painel("post", "/api/painel/mandato/documentos/:tipo/modelo", ["mandato", "editar"], async (req, res, p, usuario) => {
  const tipo = tipoOu404(p.tipo);
  const fd = await H.lerFormulario(req, 6 * 1024 * 1024);
  const arq = fd.get("arquivo");
  if (!arq || typeof arq === "string") throw new H.ErroHttp(422, "Escolha o arquivo .docx do modelo.");
  const buf = Buffer.from(await arq.arrayBuffer());
  Doc.validarModeloDocx(buf);
  fs.mkdirSync(Doc.pastaModelos(), { recursive: true });
  fs.writeFileSync(Doc.modeloPersonalizado(tipo), buf);
  auditar({ usuario, acao: "mandato.modelo_documento", tabela: "configuracoes", registro: tipo, detalhe: `modelo enviado (${Math.round(buf.length / 1024)} KB)` });
  H.json(res, 200, { ok: true });
});

painel("delete", "/api/painel/mandato/documentos/:tipo/modelo", ["mandato", "editar"], (req, res, p, usuario) => {
  const tipo = tipoOu404(p.tipo);
  fs.rmSync(Doc.modeloPersonalizado(tipo), { force: true });
  auditar({ usuario, acao: "mandato.modelo_documento", tabela: "configuracoes", registro: tipo, detalhe: "voltou ao modelo padrão" });
  H.json(res, 200, { ok: true });
});
