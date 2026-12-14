"use strict";
/**
 * Modo demonstração (DADOS_DEMONSTRACAO=1): demandas e usuários fictícios para apresentar o sistema.
 * Trava de segurança: se o banco já tiver qualquer demanda real (demo = 0), o modo é IGNORADO,
 * para dado fictício nunca se misturar com dado de munícipe de verdade.
 * Para passar ao uso real: DADOS_DEMONSTRACAO=0 e `npm run limpar-demonstracao`.
 */
const config = require("./config");
const { db } = require("./db");

let ativo = null;

function modoDemonstracao() {
  if (ativo !== null) return ativo;
  ativo = false;
  if (!config.dadosDemonstracao) return ativo;
  const reais = db.prepare("SELECT COUNT(*) n FROM demandas WHERE demo = 0").get().n;
  if (reais > 0) {
    console.error(`[demonstração] DADOS_DEMONSTRACAO=1 IGNORADO: o banco já tem ${reais} demanda(s) real(is). ` +
      "Desligue a variável (DADOS_DEMONSTRACAO=0) para não misturar dados fictícios com dados reais.");
    return ativo;
  }
  return (ativo = true);
}

module.exports = { modoDemonstracao };
