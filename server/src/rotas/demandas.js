"use strict";
/** Rotas do painel: resumo, demandas, Indicação e arquivos (comportamento da versão 1.1, agora com permissões). */
const path = require("node:path");
const config = require("../config");
const { db } = require("../db");
const H = require("../http");
const D = require("../demandas");
const E = require("../estatisticas");
const fila = require("../fila");
const { CATEGORIAS, STATUS } = require("../catalogo");
const { textoPadrao, textoFinal } = require("../documentos/indicacao");
const ia = require("../documentos/redacao-ia");
const { pode } = require("../permissoes");
const { auditar } = require("../auditoria");
const { painel } = require("./registro");

const consulta = (req) => Object.fromEntries(new URL(req.url, "http://x").searchParams);
const demandaOu404 = (id) => { const d = D.buscarPorId(id); if (!d) throw new H.ErroHttp(404, "Demanda não encontrada."); return d; };

painel("get", "/api/painel/catalogo", ["demandas", "ver"], (req, res) =>
  H.json(res, 200, { categorias: CATEGORIAS, status: STATUS, ia: ia.ativa(),
    bairros: db.prepare("SELECT DISTINCT bairro FROM demandas ORDER BY bairro").all().map((x) => x.bairro) }));

painel("get", "/api/painel/resumo", ["painel", "ver"], (req, res) => H.json(res, 200, E.resumo(consulta(req))));

painel("get", "/api/painel/demandas", ["demandas", "ver"], (req, res) => {
  const out = E.listar(consulta(req));
  H.json(res, 200, { ...out, linhas: out.linhas.map((d) => D.paraApi(d, true)) });
});

painel("get", "/api/painel/relatorio.csv", ["demandas", "exportar"], (req, res, p, usuario) => {
  const q = consulta(req);
  auditar({ usuario, acao: "demandas.exportar", tabela: "demandas", detalhe: `CSV com filtros ${JSON.stringify(q)}`, ipHash: H.hashIp(H.ipCliente(req)) });
  const hoje = new Date().toISOString().slice(0, 10);
  res.writeHead(200, { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="demandas-${hoje}.csv"`, "Cache-Control": "no-store" });
  res.end(E.csv(q));
});

painel("get", "/api/painel/demandas/:id", ["demandas", "ver"], (req, res, p, usuario) => {
  const d = demandaOu404(p.id);
  const out = { ...D.paraApi(d, true), historico: E.historico(d.id), tarefas: E.tarefas(d.id) };
  if (pode(usuario, "documentos", "ver")) Object.assign(out, { texto_padrao: textoPadrao(d), indicacao: textoFinal(d) });
  else Object.assign(out, { tem_docx: false, tem_pdf: false }); // documento oficial fica fora para quem não pode vê-lo
  H.json(res, 200, out);
});

painel("patch", "/api/painel/demandas/:id", ["demandas", "editar"], async (req, res, p, usuario) => {
  const corpo = await H.lerJson(req);
  const antes = demandaOu404(p.id);
  const d = D.mudarStatus(p.id, corpo, usuario.login);
  auditar({ usuario, acao: "demanda.situacao", tabela: "demandas", registro: d.protocolo,
    antes: { status: antes.status, numero_indicacao: antes.numero_indicacao },
    depois: { status: d.status, numero_indicacao: d.numero_indicacao }, detalhe: corpo.nota ? String(corpo.nota).slice(0, 200) : null });
  setImmediate(() => fila.processar().catch(console.error));
  H.json(res, 200, D.paraApi(d, true));
});

/** Salva ajustes no texto da Indicação (ementa e corpo) e regenera o documento. Corpo vazio = volta ao texto automático. */
painel("post", "/api/painel/demandas/:id/indicacao", ["documentos", "editar"], async (req, res, p, usuario) => {
  const d = demandaOu404(p.id);
  const c = await H.lerJson(req);
  const ajustes = {};
  for (const k of ["ementa", "corpo"]) if (typeof c[k] === "string" && c[k].trim()) ajustes[k] = D.limpar(c[k], 4000);
  if (ajustes.ementa && !/^Indica\s/.test(ajustes.ementa)) throw new H.ErroHttp(422, "A ementa deve começar com \"Indica\".");
  db.prepare("UPDATE demandas SET texto_indicacao = ? WHERE id = ?").run(Object.keys(ajustes).length ? JSON.stringify(ajustes) : null, d.id);
  auditar({ usuario, acao: "indicacao.texto", tabela: "demandas", registro: d.protocolo,
    antes: d.texto_indicacao ? JSON.parse(d.texto_indicacao) : null, depois: Object.keys(ajustes).length ? ajustes : null });
  db.prepare("INSERT INTO tarefas (demanda_id, tipo) VALUES (?, 'documento')").run(d.id);
  await fila.processar();
  H.json(res, 200, D.paraApi(D.buscarPorId(d.id), true));
});

/** Descarta ajustes e a redação anterior e pede uma nova redação à IA. */
painel("post", "/api/painel/demandas/:id/indicacao/ia", ["documentos", "editar"], async (req, res, p, usuario) => {
  const d = demandaOu404(p.id);
  if (!ia.ativa()) throw new H.ErroHttp(409, "A redação por IA está desligada (IA_PROVEDOR no .env).");
  db.prepare("UPDATE demandas SET indicacao_ia = NULL, texto_indicacao = NULL WHERE id = ?").run(d.id);
  auditar({ usuario, acao: "indicacao.ia", tabela: "demandas", registro: d.protocolo });
  db.prepare("INSERT INTO tarefas (demanda_id, tipo) VALUES (?, 'documento')").run(d.id);
  await fila.processar();
  H.json(res, 200, D.paraApi(D.buscarPorId(d.id), true));
});

painel("post", "/api/painel/demandas/:id/reenviar", ["demandas", "editar"], async (req, res, p) => {
  const n = fila.reenviar(Number(demandaOu404(p.id).id));
  await fila.processar();
  H.json(res, 200, { reagendadas: n });
});

const arquivoDaDemanda = (campo) => (req, res, p) => {
  const d = D.buscarPorId(p.id); if (!d || !d[campo]) throw new H.ErroHttp(404, "Arquivo ainda não disponível.");
  const abs = path.join(config.pastas.dados, d[campo]);
  H.enviarArquivo(res, abs, { download: campo === "foto_arquivo" ? null : path.basename(abs) });
};
painel("get", "/api/painel/demandas/:id/foto", ["demandas", "ver"], arquivoDaDemanda("foto_arquivo"));
painel("get", "/api/painel/demandas/:id/indicacao.docx", ["documentos", "ver"], arquivoDaDemanda("documento_docx"));
painel("get", "/api/painel/demandas/:id/indicacao.pdf", ["documentos", "ver"], arquivoDaDemanda("documento_pdf"));
