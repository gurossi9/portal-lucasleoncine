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
const { ETAPAS, ETAPA_DO_STATUS, ETAPAS_PUBLICAS } = require("../catalogo");

/** Etapa pública (Recebido / Em análise / Encaminhado ao órgão / Concluído) de um código novo ou de status antigo. */
const etapaPublica = (codigo) => ETAPAS[ETAPAS[codigo] ? codigo : ETAPA_DO_STATUS[codigo]]?.publico || "recebido";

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
  if (/^AG-/i.test(p.protocolo)) {
    const r = require("../pedidos-agenda").consultaPublica(p.protocolo, finais);
    if (!r) throw new H.ErroHttp(404, "Protocolo não encontrado. Confira o número e os 4 últimos dígitos do telefone.");
    return H.json(res, 200, { ...r, pedido_agenda: true });
  }
  const d = D.buscarPorProtocolo(p.protocolo);
  if (!d || !/^\d{4}$/.test(finais) || !d.whatsapp.endsWith(finais)) throw new H.ErroHttp(404, "Protocolo não encontrado. Confira o número e os 4 últimos dígitos do WhatsApp.");
  const pub = D.paraApi(d);
  const atual = etapaPublica(pub.etapa);
  const ordem = Object.keys(ETAPAS_PUBLICAS);
  // só mudanças de etapa (sem notas internas, responsáveis ou órgãos), sem repetir a mesma etapa pública seguida
  const historico = E.historico(d.id).filter((h) => h.tipo === "etapa").map((h) => ({ data: h.criado_em, etapa: etapaPublica(h.status) }))
    .filter((h, i, arr) => i === 0 || h.etapa !== arr[i - 1].etapa).map((h) => ({ data: h.data, etapa: h.etapa, status: ETAPAS_PUBLICAS[h.etapa] }));
  H.json(res, 200, { protocolo: pub.protocolo, criado_em: pub.criado_em, categoria: pub.categoria_nome, bairro: pub.bairro,
    etapa: atual, status: ETAPAS_PUBLICAS[atual], numero_indicacao: pub.numero_indicacao,
    resultado: pub.etapa === "resolvido" ? "Pedido atendido" : pub.etapa === "nao_atendido" ? "Pedido encerrado sem atendimento" : null,
    etapas: ordem.map((e, i) => ({ codigo: e, nome: ETAPAS_PUBLICAS[e], feito: i < ordem.indexOf(atual) || (e === atual && e === "concluido"), atual: e === atual })),
    historico });
});

/** Pedido público de agenda (reunião, visita, evento). */
publica("post", "/api/pedidos-agenda", async (req, res) => {
  const ip = H.ipCliente(req);
  H.limitarTaxa("agenda:" + ip, 5, 60 * 60000);
  const c = await H.lerJson(req, 32 * 1024);
  if (c.website) return H.json(res, 201, { protocolo: "AG-0000-000000" }); // honeypot: finge sucesso
  const r = require("../pedidos-agenda").criarPublico(c, H.hashIp(ip));
  H.json(res, r.duplicado ? 200 : 201, { protocolo: r.protocolo, duplicado: r.duplicado });
});

/** Assuntos do formulário (os tipos de demanda ativos, por categoria). */
publica("get", "/api/assuntos", (req, res) =>
  H.json(res, 200, { assuntos: db.prepare("SELECT id, nome, categoria FROM tipos_demanda WHERE ativo = 1 ORDER BY ordem, nome").all().map((x) => ({ ...x })) }));

publica("get", "/api/saude", (req, res) => {
  const t = db.prepare("SELECT status, COUNT(*) n FROM tarefas GROUP BY status").all();
  H.json(res, 200, { ok: true, versao: "2.1.0-fase3", tarefas: Object.fromEntries(t.map((x) => [x.status, x.n])) });
});
