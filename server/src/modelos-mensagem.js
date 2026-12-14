"use strict";
/**
 * Modelos das mensagens "Avisar pelo WhatsApp" da ficha da demanda.
 * Variáveis: {nome} {protocolo} {titulo} {etapa} {numero_indicacao} {link} {gabinete}
 * Os textos podem ser trocados em Dados do mandato (chave "modelos_mensagem").
 */
const config = require("./config");
const C = require("./configuracoes");
const { nomeEtapa } = require("./catalogo");

const PADRAO = {
  recebido: { nome: "Recebemos o pedido", texto: "Olá, {nome}! Aqui é do {gabinete}. Recebemos seu pedido *{protocolo}* ({titulo}) e já estamos cuidando dele. Acompanhe em {link}" },
  em_analise: { nome: "Em análise", texto: "Olá, {nome}! Seu pedido *{protocolo}* ({titulo}) está em análise pela equipe do {gabinete}. Acompanhe em {link}" },
  encaminhado: { nome: "Encaminhado ao órgão", texto: "Olá, {nome}! Seu pedido *{protocolo}* foi encaminhado ao órgão responsável. Vamos acompanhar até a resposta. Acompanhe em {link}" },
  aguardando: { nome: "Aguardando resposta", texto: "Olá, {nome}! Seu pedido *{protocolo}* segue aguardando resposta do órgão responsável. Assim que tivermos novidade, avisamos. Acompanhe em {link}" },
  resolvido: { nome: "Resolvido", texto: "Olá, {nome}! Boa notícia: seu pedido *{protocolo}* ({titulo}) foi resolvido. Obrigado por ajudar a cuidar da cidade! {gabinete}" },
  nao_atendido: { nome: "Não atendido", texto: "Olá, {nome}! Sobre seu pedido *{protocolo}*: infelizmente não foi possível atendê-lo neste momento. Se quiser, fale com a gente para entender os próximos passos. {gabinete}" },
  livre: { nome: "Mensagem livre", texto: "Olá, {nome}! Aqui é do {gabinete}, sobre o seu pedido *{protocolo}*." },
};

function modelos() {
  const salvos = C.ler("modelos_mensagem", {}) || {};
  return Object.fromEntries(Object.entries(PADRAO).map(([k, v]) => [k, { nome: v.nome, texto: typeof salvos[k] === "string" && salvos[k].trim() ? salvos[k] : v.texto }]));
}

function montar(chave, d) {
  const m = modelos()[chave] || modelos().livre;
  const vars = {
    nome: String(d.nome || "").split(" ")[0], protocolo: d.protocolo, titulo: d.titulo || "", etapa: nomeEtapa(d.etapa),
    numero_indicacao: d.numero_indicacao || "", link: `${config.urlPublica}/acompanhar.html?p=${d.protocolo}`,
    gabinete: `gabinete do ${config.vereador.cargo} ${config.vereador.nome}`,
  };
  return m.texto.replace(/\{(\w+)\}/g, (x, k) => (k in vars ? vars[k] : x));
}

module.exports = { PADRAO, modelos, montar };
