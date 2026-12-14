"use strict";
/** Rotas públicas (sem login): envio de demanda, consulta de protocolo e saúde do serviço. */
const config = require("../config");
const { db } = require("../db");
const H = require("../http");
const D = require("../demandas");
const E = require("../estatisticas");
const fila = require("../fila");
const { whatsappAtivo } = require("../notificacoes/whatsapp");
const { publica } = require("./registro");

publica("post", "/api/demandas", async (req, res) => {
  const ip = H.ipCliente(req);
  H.limitarTaxa("envio:" + ip, config.seguranca.limiteEnviosPorIp, config.seguranca.janelaLimiteMin * 60000);
  const fd = await H.lerFormulario(req, (config.seguranca.fotoMaxMB + 1) * 1024 * 1024);
  if (fd.get("website")) return H.json(res, 201, { protocolo: "LL-0000-000000", notificacao_whatsapp: false }); // honeypot: finge sucesso
  const { protocolo, duplicada } = await D.criarDemanda(fd, H.hashIp(ip));
  setImmediate(() => fila.processar().catch(console.error));
  H.json(res, duplicada ? 200 : 201, { protocolo, duplicada, notificacao_whatsapp: whatsappAtivo() });
});

publica("get", "/api/protocolo/:protocolo", async (req, res, p) => {
  H.limitarTaxa("consulta:" + H.ipCliente(req), 30, 10 * 60000);
  const finais = new URL(req.url, "http://x").searchParams.get("final") || "";
  const d = D.buscarPorProtocolo(p.protocolo);
  if (!d || !/^\d{4}$/.test(finais) || !d.whatsapp.endsWith(finais)) throw new H.ErroHttp(404, "Protocolo não encontrado. Confira o número e os 4 últimos dígitos do WhatsApp.");
  const pub = D.paraApi(d);
  H.json(res, 200, { protocolo: pub.protocolo, criado_em: pub.criado_em, categoria: pub.categoria_nome, bairro: pub.bairro,
    status: pub.status_nome, numero_indicacao: pub.numero_indicacao,
    // só mudanças de situação (sem notas internas), sem repetições seguidas
    historico: E.historico(d.id).filter((h) => h.tipo === "etapa").filter((h, i, arr) => i === 0 || h.status !== arr[i - 1].status)
      .map((h) => ({ data: h.criado_em, status: h.status_nome })) });
});

publica("get", "/api/saude", (req, res) => {
  const t = db.prepare("SELECT status, COUNT(*) n FROM tarefas GROUP BY status").all();
  H.json(res, 200, { ok: true, versao: "2.0.0-fase2", tarefas: Object.fromEntries(t.map((x) => [x.status, x.n])) });
});
