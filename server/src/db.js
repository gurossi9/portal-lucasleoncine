"use strict";
/**
 * Banco de dados SQLite embutido no Node (node:sqlite, Node >= 22.5).
 * Ao abrir: esquema original (esquema-base.js) + migrações numeradas (server/migracoes/).
 */
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const config = require("./config");
const { aplicarEsquemaBase } = require("./esquema-base");
const { aplicarMigracoes } = require("./migracoes");

const db = new DatabaseSync(process.env.ARQUIVO_BANCO || path.join(config.pastas.dados, "demandas.db"));
db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
aplicarEsquemaBase(db);
aplicarMigracoes(db);

/** Executa fn dentro de uma transação (rollback em caso de erro). */
function transacao(fn) {
  db.exec("BEGIN IMMEDIATE");
  try { const r = fn(); db.exec("COMMIT"); return r; }
  catch (err) { db.exec("ROLLBACK"); throw err; }
}

module.exports = { db, transacao };
