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

/* ---------------- Fase 5: calendário, compromissos e Google Agenda ---------------- */
const Cp = require("../compromissos");
const Google = require("../integracoes/google-agenda");
const compOu404 = (id) => { const c = Cp.buscar(id); if (!c || c.cancelado_em) throw new H.ErroHttp(404, "Compromisso não encontrado."); return c; };
const RESUMO = ["titulo", "inicio", "fim", "dia_inteiro", "local", "tipo", "responsavel_id", "demanda_id"];
const resumo = (c) => Object.fromEntries(RESUMO.map((k) => [k, c[k]]));

painel("get", "/api/painel/agenda/eventos", ["agenda", "ver"], (req, res, p, usuario) =>
  H.json(res, 200, Cp.eventos({ ...consulta(req), planner: consulta(req).planner !== "0" && require("../permissoes").pode(usuario, "planner", "ver") })));

painel("post", "/api/painel/agenda/compromissos", ["agenda", "criar"], async (req, res, p, usuario) => {
  const c = Cp.criar(await H.lerJson(req), usuario);
  auditar({ usuario, acao: "compromisso.criar", tabela: "compromissos", registro: String(c.id), depois: resumo(c), ipHash: ipHash(req) });
  Google.agendarSincronizacao();
  H.json(res, 201, c);
});
painel("get", "/api/painel/agenda/compromissos/:id", ["agenda", "ver"], (req, res, p) => H.json(res, 200, compOu404(p.id)));
painel("patch", "/api/painel/agenda/compromissos/:id", ["agenda", "editar"], async (req, res, p, usuario) => {
  const { antes, depois, campos } = Cp.editar(p.id, await H.lerJson(req), usuario);
  if (campos.length) {
    auditar({ usuario, acao: "compromisso.editar", tabela: "compromissos", registro: String(antes.id),
      antes: Object.fromEntries(campos.map((k) => [k, antes[k]])), depois: Object.fromEntries(campos.map((k) => [k, depois[k]])), ipHash: ipHash(req) });
    Google.agendarSincronizacao();
  }
  H.json(res, 200, depois);
});
painel("delete", "/api/painel/agenda/compromissos/:id", ["agenda", "excluir"], (req, res, p, usuario) => {
  const c = Cp.cancelar(p.id);
  auditar({ usuario, acao: "compromisso.cancelar", tabela: "compromissos", registro: String(c.id), antes: resumo(c), ipHash: ipHash(req) });
  Google.agendarSincronizacao();
  H.json(res, 200, { ok: true });
});

painel("post", "/api/painel/agenda/pedidos/:id/compromisso", ["agenda", "editar"], async (req, res, p, usuario) => {
  const c = Cp.doPedido(p.id, await H.lerJson(req), usuario);
  auditar({ usuario, acao: "compromisso.do_pedido", tabela: "compromissos", registro: String(c.id), depois: resumo(c), detalhe: c.pedido_protocolo, ipHash: ipHash(req) });
  Google.agendarSincronizacao();
  H.json(res, 201, c);
});

/* Google Agenda: cada pessoa conecta a própria agenda. */
painel("get", "/api/painel/agenda/google", ["agenda", "ver"], (req, res, p, usuario) => H.json(res, 200, Google.situacao(usuario.id)));
painel("get", "/api/painel/agenda/google/conectar", ["agenda", "editar"], (req, res, p, usuario) => {
  res.writeHead(302, { Location: Google.urlConectar(usuario.id), "Cache-Control": "no-store" }).end();
});
painel("get", "/api/painel/agenda/google/retorno", ["agenda", "editar"], async (req, res, p, usuario) => {
  const q = consulta(req);
  let destino = "/painel/#/agenda/google/conectado";
  try {
    if (q.error) throw new Error(q.error === "access_denied" ? "Conexão cancelada no Google." : `Google: ${q.error}`);
    const r = await Google.concluir(usuario.id, q.code, q.state);
    auditar({ usuario, acao: "google.conectar", tabela: "google_conexoes", registro: String(usuario.id), detalhe: `${r.enviados} enviados, ${r.recebidos} recebidos`, ipHash: ipHash(req) });
  } catch (e) {
    destino = `/painel/#/agenda/google/erro/${encodeURIComponent(String(e.message).slice(0, 200))}`;
  }
  res.writeHead(302, { Location: destino, "Cache-Control": "no-store" }).end();
});
painel("post", "/api/painel/agenda/google/sincronizar", ["agenda", "editar"], async (req, res, p, usuario) => {
  try { H.json(res, 200, { ...(await Google.sincronizar(usuario.id)), ...Google.situacao(usuario.id) }); }
  catch (e) { throw new H.ErroHttp(e.status && e.status < 500 ? e.status : 502, e.message); }
});
painel("post", "/api/painel/agenda/google/desconectar", ["agenda", "editar"], async (req, res, p, usuario) => {
  await Google.desconectar(usuario.id);
  auditar({ usuario, acao: "google.desconectar", tabela: "google_conexoes", registro: String(usuario.id), ipHash: ipHash(req) });
  H.json(res, 200, Google.situacao(usuario.id));
});
