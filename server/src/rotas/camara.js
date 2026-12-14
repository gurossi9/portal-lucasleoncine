"use strict";
/** Fase 9: Na Câmara (proposições, situação oficial, presença em sessões). */
const H = require("../http");
const K = require("../camara/camara");
const { auditar } = require("../auditoria");
const { painel } = require("./registro");

const consulta = (req) => Object.fromEntries(new URL(req.url, "http://x").searchParams);
const ipHash = (req) => H.hashIp(H.ipCliente(req));

painel("get", "/api/painel/camara", ["camara", "ver"], (req, res) => {
  const q = consulta(req);
  H.json(res, 200, { indicadores: K.indicadores(q.ano), anos: K.anos(), situacoes: K.SITUACOES, importacao: K.situacaoImportacao() });
});

painel("get", "/api/painel/camara/proposicoes", ["camara", "ver"], (req, res) => H.json(res, 200, K.listar(consulta(req))));

painel("get", "/api/painel/camara/proposicoes.csv", ["camara", "exportar"], (req, res, p, usuario) => {
  const texto = K.csv(consulta(req));
  auditar({ usuario, acao: "camara.exportar", tabela: "proposicoes_camara", ipHash: ipHash(req) });
  res.writeHead(200, { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="proposicoes-camara-${new Date().toISOString().slice(0, 10)}.csv"`, "Cache-Control": "no-store" });
  res.end(texto);
});

painel("get", "/api/painel/camara/presencas", ["camara", "ver"], (req, res) => H.json(res, 200, { itens: K.presencas(consulta(req).ano) }));

painel("get", "/api/painel/camara/importacao", ["camara", "ver"], (req, res) => H.json(res, 200, K.situacaoImportacao()));

// "Atualizar agora": a primeira importação pode levar alguns minutos (todas as sessões), então roda em segundo plano
painel("post", "/api/painel/camara/atualizar", ["camara", "editar"], (req, res, p, usuario) => {
  if (!K.fonte()) throw new H.ErroHttp(409, "Importação automática desligada (CAMARA_FONTE=manual). Use a importação por CSV.");
  if (K.situacaoImportacao().em_andamento) throw new H.ErroHttp(409, "Já há uma atualização em andamento.");
  K.importar({ origem: "manual", usuario }).catch((e) => console.error("[câmara]", e.message));
  auditar({ usuario, acao: "camara.atualizar", tabela: "camara_importacoes", ipHash: ipHash(req) });
  H.json(res, 202, K.situacaoImportacao());
});

painel("post", "/api/painel/camara/importar", ["camara", "editar"], async (req, res, p, usuario) => {
  const fd = await H.lerFormulario(req, 8 * 1024 * 1024);
  const arq = fd.get("arquivo");
  if (!arq || typeof arq === "string" || !arq.size) throw new H.ErroHttp(422, "Escolha um arquivo .csv ou .xlsx.");
  const nome = String(arq.name || "planilha").slice(0, 120);
  const r = K.importarCsv(Buffer.from(await arq.arrayBuffer()), nome, usuario);
  auditar({ usuario, acao: "camara.importar_csv", tabela: r.tipo === "presencas" ? "presencas_camara" : "proposicoes_camara", detalhe: `${nome}: ${JSON.stringify(r)}`, ipHash: ipHash(req) });
  H.json(res, 200, r);
});
