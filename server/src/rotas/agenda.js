"use strict";
/** Agenda (fase 3: pedidos públicos de agenda; o calendário chega na fase 5). */
const H = require("../http");
const P = require("../pedidos-agenda");
const { auditar } = require("../auditoria");
const { painel } = require("./registro");

const consulta = (req) => Object.fromEntries(new URL(req.url, "http://x").searchParams);
const ipHash = (req) => H.hashIp(H.ipCliente(req));
const pedidoOu404 = (id) => { const p = P.buscar(id); if (!p) throw new H.ErroHttp(404, "Pedido não encontrado."); return p; };

painel("get", "/api/painel/agenda/pedidos", ["agenda", "ver"], (req, res) => H.json(res, 200, P.listar(consulta(req))));
painel("get", "/api/painel/agenda/pedidos/:id", ["agenda", "ver"], (req, res, p) => H.json(res, 200, pedidoOu404(p.id)));

painel("patch", "/api/painel/agenda/pedidos/:id", ["agenda", "editar"], async (req, res, p, usuario) => {
  const { antes, depois, campos } = P.editar(p.id, await H.lerJson(req), usuario);
  if (campos.length) auditar({ usuario, acao: "pedido_agenda.editar", tabela: "pedidos_agenda", registro: antes.protocolo,
    antes: Object.fromEntries(campos.map((k) => [k, antes[k]])), depois: Object.fromEntries(campos.map((k) => [k, depois[k]])), ipHash: ipHash(req) });
  H.json(res, 200, P.buscar(antes.id));
});

painel("get", "/api/painel/agenda/pedidos/:id/mensagem", ["agenda", "editar"], (req, res, p) =>
  H.json(res, 200, { texto: P.textoSugerido(pedidoOu404(p.id)) }));
painel("post", "/api/painel/agenda/pedidos/:id/mensagem", ["agenda", "editar"], async (req, res, p, usuario) => {
  const c = await H.lerJson(req);
  const ped = pedidoOu404(p.id);
  const r = P.prepararMensagem(ped.id, c.texto);
  auditar({ usuario, acao: "pedido_agenda.mensagem", tabela: "pedidos_agenda", registro: ped.protocolo, detalhe: r.texto.slice(0, 200), ipHash: ipHash(req) });
  H.json(res, 200, r);
});
