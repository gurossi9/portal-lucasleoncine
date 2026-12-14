"use strict";
/** Fase 11: Assistente com IA (conversas, arquivos e ações com confirmar/desfazer). */
const H = require("../http");
const S = require("../assistente/assistente");
const A = require("../assistente/acoes");
const { auditar } = require("../auditoria");
const { painel } = require("./registro");

const ipHash = (req) => H.hashIp(H.ipCliente(req));

painel("get", "/api/painel/assistente", ["assistente", "ver"], (req, res, p, usuario) => H.json(res, 200, S.inicio(usuario)));

painel("get", "/api/painel/assistente/conversas/:id", ["assistente", "ver"], (req, res, p, usuario) => H.json(res, 200, S.mensagens(p.id, usuario)));

painel("delete", "/api/painel/assistente/conversas/:id", ["assistente", "ver"], (req, res, p, usuario) => {
  S.excluirConversa(p.id, usuario);
  H.json(res, 200, { ok: true });
});

painel("post", "/api/painel/assistente/mensagens", ["assistente", "criar"], async (req, res, p, usuario) => {
  const c = await H.lerJson(req, 64 * 1024);
  H.json(res, 200, await S.enviar(c.conversa_id || null, c.texto, usuario));
});

painel("post", "/api/painel/assistente/arquivo", ["assistente", "criar"], async (req, res, p, usuario) => {
  const fd = await H.lerFormulario(req, 11 * 1024 * 1024);
  const arq = fd.get("arquivo");
  if (!arq || typeof arq === "string") throw new H.ErroHttp(422, "Envie um arquivo PDF ou planilha.");
  const r = await S.lerArquivo(Number(fd.get("conversa_id")) || null, arq, usuario);
  auditar({ usuario, acao: "assistente.arquivo", tabela: "acoes_assistente", detalhe: `${String(arq.name).slice(0, 80)}: ${r.total} pedido(s)`, ipHash: ipHash(req) });
  H.json(res, 200, r);
});

painel("get", "/api/painel/assistente/acoes/:id", ["assistente", "ver"], (req, res, p, usuario) => H.json(res, 200, A.paraApi(A.buscarDoUsuario(p.id, usuario))));

painel("post", "/api/painel/assistente/acoes/:id/confirmar", ["assistente", "criar"], async (req, res, p, usuario) => {
  const c = await H.lerJson(req, 64 * 1024);
  const a = A.confirmar(p.id, usuario, { selecionados: c.selecionados, tipo_id: c.tipo_id, bairro: c.bairro });
  const r = a.resultado || {};
  auditar({ usuario, acao: "assistente.confirmar", tabela: a.tipo === "mudar_etapa" ? "demandas" : "acoes_assistente", registro: String(a.id),
    depois: a.tipo === "mudar_etapa" ? { protocolo: r.protocolo, etapa: r.etapa } : { criadas: (r.criadas || []).map((x) => x.protocolo) }, detalhe: a.resumo, ipHash: ipHash(req) });
  H.json(res, 200, a);
});

painel("post", "/api/painel/assistente/acoes/:id/desfazer", ["assistente", "criar"], (req, res, p, usuario) => {
  const a = A.desfazer(p.id, usuario);
  auditar({ usuario, acao: "assistente.desfazer", tabela: "acoes_assistente", registro: String(a.id), depois: a.resultado?.desfeito, detalhe: a.resumo, ipHash: ipHash(req) });
  H.json(res, 200, a);
});

painel("post", "/api/painel/assistente/acoes/:id/descartar", ["assistente", "criar"], (req, res, p, usuario) => H.json(res, 200, A.descartar(p.id, usuario)));
