"use strict";
/**
 * CanalMensagem: como uma mensagem do painel chega ao cidadão. TODO envio/link de WhatsApp do painel passa por aqui.
 *
 * Contrato de um canal:
 *   nome                       identificação gravada em demanda_mensagens.canal
 *   preparar(telefone, texto)  → { tipo: "link", url }  (a pessoa da equipe clica e envia)
 *                              ou { tipo: "enviado", id } (canal que envia sozinho, ex.: API oficial)
 *                              lança erro com status 422 se o número não serve
 *   conversa(telefone)         → url para abrir a conversa (sem texto) ou null
 *
 * Hoje: wa.me (o WhatsApp do próprio aparelho/computador do gabinete).
 * Futuro (fase "WhatsApp oficial", fora do escopo atual): API oficial do WhatsApp Business (Cloud API da Meta).
 *   Para trocar: implementar `preparar` chamando a API (mensagem iniciada pelo gabinete exige modelo aprovado pela Meta;
 *   texto livre só dentro de 24 h depois da última mensagem do cidadão; ver docs/templates-whatsapp-meta.md e
 *   notificacoes/whatsapp.js, que já fala com a API para os avisos automáticos), registrar em CANAIS e ligar com
 *   CANAL_MENSAGEM=oficial. Quem chama (demandas, pedidos de agenda, aniversário, Assistente) não muda.
 */
const { ehCelular } = require("./telefone");

const WaMe = {
  nome: "wa.me",
  preparar(telefone, texto) {
    if (!ehCelular(telefone)) throw Object.assign(new Error("Este munícipe não tem celular com WhatsApp cadastrado."), { status: 422 });
    return { tipo: "link", url: `https://wa.me/${telefone}?text=${encodeURIComponent(texto)}` };
  },
  conversa(telefone) {
    return ehCelular(telefone) ? `https://wa.me/${telefone}` : null;
  },
};

/** Lugar reservado para a API oficial: ainda não envia; se for escolhido sem estar pronto, o painel continua no wa.me. */
const Oficial = { nome: "whatsapp-oficial", pronto: false };

const CANAIS = { wame: WaMe, oficial: Oficial };

function escolher(nome = process.env.CANAL_MENSAGEM || "wame") {
  const c = CANAIS[nome];
  if (!c) { console.warn(`[canal] CANAL_MENSAGEM=${nome} não existe; usando wa.me.`); return WaMe; }
  if (c.pronto === false) { console.warn(`[canal] "${nome}" ainda não foi implementado; usando wa.me.`); return WaMe; }
  return c;
}

const CANAL_PADRAO = escolher();

module.exports = { CanalMensagem: CANAL_PADRAO, WaMe, CANAIS, escolher };
