"use strict";
/** Fase 10: emendas parlamentares (cadastro, cards, CSV) e prestação de contas (indicadores, PDF, página pública). */
const H = require("../http");
const E = require("../emendas");
const P = require("../prestacao");
const config = require("../config");
const { auditar } = require("../auditoria");
const { db } = require("../db");
const { painel, publica } = require("./registro");

const consulta = (req) => Object.fromEntries(new URL(req.url, "http://x").searchParams);
const ipHash = (req) => H.hashIp(H.ipCliente(req));
const resumo = (e) => e && { numero: e.numero, ano: e.ano, objeto: e.objeto, status: e.status, bairro: e.bairro,
  valor_indicado: e.valor_indicado, valor_empenhado: e.valor_empenhado, valor_pago: e.valor_pago };

/* ----------------------------- Emendas ----------------------------- */
painel("get", "/api/painel/emendas", ["emendas", "ver"], (req, res) =>
  H.json(res, 200, { ...E.listar(consulta(req)), status: E.STATUS, areas: E.AREAS,
    orgaos: db.prepare("SELECT id, nome FROM orgaos WHERE ativo = 1 ORDER BY nome").all().map((o) => ({ ...o })),
    bairros: db.prepare("SELECT nome FROM bairros ORDER BY nome COLLATE NOCASE").all().map((b) => b.nome) }));

painel("get", "/api/painel/emendas.csv", ["emendas", "exportar"], (req, res, p, usuario) => {
  const texto = E.csv(consulta(req));
  auditar({ usuario, acao: "emendas.exportar", tabela: "emendas", ipHash: ipHash(req) });
  res.writeHead(200, { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="emendas-${new Date().toISOString().slice(0, 10)}.csv"`, "Cache-Control": "no-store" });
  res.end(texto);
});

painel("get", "/api/painel/emendas/:id", ["emendas", "ver"], (req, res, p) => {
  const e = E.buscar(p.id);
  if (!e) throw new H.ErroHttp(404, "Emenda não encontrada.");
  H.json(res, 200, E.paraApi(e, { completo: true }));
});

painel("post", "/api/painel/emendas", ["emendas", "criar"], async (req, res, p, usuario) => {
  const e = E.criar(await H.lerJson(req), usuario);
  auditar({ usuario, acao: "emendas.criar", tabela: "emendas", registro: String(e.id), depois: resumo(e), ipHash: ipHash(req) });
  require("../mapa/geocodificador").processar(5).catch(() => {});
  H.json(res, 201, E.paraApi(e, { completo: true }));
});

painel("patch", "/api/painel/emendas/:id", ["emendas", "editar"], async (req, res, p, usuario) => {
  const { antes, depois } = E.editar(p.id, await H.lerJson(req), usuario);
  auditar({ usuario, acao: "emendas.editar", tabela: "emendas", registro: String(depois.id), antes: resumo(antes), depois: resumo(depois), ipHash: ipHash(req) });
  if (depois.latitude == null && depois.endereco) require("../mapa/geocodificador").processar(5).catch(() => {});
  H.json(res, 200, E.paraApi(depois, { completo: true }));
});

painel("delete", "/api/painel/emendas/:id", ["emendas", "excluir"], (req, res, p, usuario) => {
  const e = E.excluir(p.id);
  auditar({ usuario, acao: "emendas.excluir", tabela: "emendas", registro: String(e.id), antes: resumo(e), ipHash: ipHash(req) });
  H.json(res, 200, { ok: true });
});

/* ----------------------------- Prestação de contas ----------------------------- */
const urlPublica = () => `${String(config.urlPublica || "").replace(/\/$/, "")}/prestacao.html`;

painel("get", "/api/painel/prestacao", ["prestacao", "ver"], (req, res) =>
  H.json(res, 200, { ...P.relatorio(consulta(req)), publicacao: { ...P.publicacao(), url: urlPublica() } }));

painel("get", "/api/painel/prestacao/arquivo", ["prestacao", "exportar"], async (req, res, p, usuario) => {
  const q = consulta(req);
  const formato = q.formato === "docx" ? "docx" : "pdf";
  const r = await P.gerarArquivo(q, usuario);
  if (formato === "pdf" && !r.pdf) throw new H.ErroHttp(503, "Não foi possível gerar o PDF agora (LibreOffice indisponível). Baixe em Word.");
  auditar({ usuario, acao: "prestacao.exportar", tabela: "prestacao", detalhe: `${formato} ${q.periodo || "ano"}`, ipHash: ipHash(req) });
  H.enviarArquivo(res, formato === "pdf" ? r.pdf : r.docx, { download: `${r.nome}.${formato}` });
});

painel("put", "/api/painel/prestacao/publicacao", ["prestacao", "editar"], async (req, res, p, usuario) => {
  const c = await H.lerJson(req);
  const r = P.publicar(!!c.ativa, usuario);
  auditar({ usuario, acao: "prestacao.publicacao", tabela: "configuracoes", registro: "prestacao_publica", depois: { ativa: r.ativa }, ipHash: ipHash(req) });
  H.json(res, 200, { ...r, url: urlPublica() });
});

// Página pública: só números agregados (nenhum dado pessoal), e só quando o gabinete publicou.
publica("get", "/api/prestacao", (req, res) => {
  const r = P.publico(consulta(req));
  if (!r) throw new H.ErroHttp(404, "A prestação de contas ainda não foi publicada.");
  res.setHeader("Cache-Control", "public, max-age=300");
  H.json(res, 200, r);
});

// Contorno do município (IBGE, dado público) para o mapa da prestação de contas.
publica("get", "/api/municipio.geojson", (req, res) => {
  res.setHeader("Cache-Control", "public, max-age=86400");
  H.json(res, 200, require("../mapa/mapa").municipioGeojson());
});
