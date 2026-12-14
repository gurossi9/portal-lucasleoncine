"use strict";
/**
 * Marca o que é dado de demonstração, para nunca se misturar com dado real.
 * As demandas fictícias usam WhatsApp 19 9 0000-00NN (ver src/demonstracao.js).
 */
exports.up = (db) => {
  db.exec("ALTER TABLE demandas ADD COLUMN demo INTEGER NOT NULL DEFAULT 0");
  db.exec("UPDATE demandas SET demo = 1 WHERE whatsapp LIKE '5519900000%'");
};
