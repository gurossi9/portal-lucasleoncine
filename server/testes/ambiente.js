"use strict";
/** Prepara um banco temporário ANTES de carregar o código do portal. Cada arquivo de teste roda em processo próprio. */
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

function ambienteTemporario(extra = {}) {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), "portal-unit-"));
  Object.assign(process.env, {
    ARQUIVO_ENV: "/nao-existe", PASTA_DADOS: pasta, ARQUIVO_BANCO: path.join(pasta, "demandas.db"),
    URL_PUBLICA: "http://127.0.0.1", SEGREDO_APP: "segredo-de-teste-unitario", DADOS_DEMONSTRACAO: "0", PAINEL_SENHA: "",
  }, extra);
  process.on("exit", () => fs.rmSync(pasta, { recursive: true, force: true }));
  return pasta;
}

module.exports = { ambienteTemporario };
