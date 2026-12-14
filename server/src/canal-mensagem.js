"use strict";
/**
 * CanalMensagem: como uma mensagem chega ao cidadão.
 * Hoje: link wa.me (a pessoa da equipe clica e envia pelo WhatsApp do gabinete).
 * Futuro: API oficial do WhatsApp Business. Basta criar outro canal com o mesmo formato
 * ({ nome, preparar(telefone, texto) }) e trocar CANAL_PADRAO. Quem chama não muda.
 */
const { ehCelular } = require("./telefone");

const WaMe = {
  nome: "wa.me",
  /** Retorna o que o painel precisa para concluir o envio. */
  preparar(telefone, texto) {
    if (!ehCelular(telefone)) throw Object.assign(new Error("Este munícipe não tem celular com WhatsApp cadastrado."), { status: 422 });
    return { tipo: "link", url: `https://wa.me/${telefone}?text=${encodeURIComponent(texto)}` };
  },
};

const CANAL_PADRAO = WaMe;

module.exports = { CanalMensagem: CANAL_PADRAO, WaMe };
