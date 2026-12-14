"use strict";
/**
 * Migrações numeradas do banco (server/migracoes/NNN_nome.js).
 * Cada arquivo exporta { up(db) }. Cada migração roda uma única vez, numa transação,
 * e fica registrada em schema_migracoes. Nunca edite uma migração já publicada:
 * crie outra com o próximo número.
 */
const fs = require("node:fs");
const path = require("node:path");

const PASTA = path.join(__dirname, "..", "migracoes");

function listar() {
  return fs.readdirSync(PASTA).filter((f) => /^\d{3}_[\w-]+\.js$/.test(f)).sort()
    .map((arquivo) => ({ versao: Number(arquivo.slice(0, 3)), nome: arquivo.slice(4, -3), arquivo }));
}

/** Aplica as migrações pendentes. Retorna a lista das que foram aplicadas agora. */
function aplicarMigracoes(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migracoes (
    versao     INTEGER PRIMARY KEY,
    nome       TEXT NOT NULL,
    aplicada_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')))`);
  const feitas = new Set(db.prepare("SELECT versao FROM schema_migracoes").all().map((x) => x.versao));
  const aplicadas = [];
  for (const m of listar()) {
    if (feitas.has(m.versao)) continue;
    const { up } = require(path.join(PASTA, m.arquivo));
    db.exec("BEGIN IMMEDIATE");
    try {
      // outra instância pode ter aplicado enquanto esperávamos o lock
      if (!db.prepare("SELECT 1 FROM schema_migracoes WHERE versao = ?").get(m.versao)) {
        up(db);
        db.prepare("INSERT INTO schema_migracoes (versao, nome) VALUES (?, ?)").run(m.versao, m.nome);
        aplicadas.push(m.arquivo);
      }
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      err.message = `Migração ${m.arquivo} falhou: ${err.message}`;
      throw err;
    }
  }
  if (aplicadas.length) console.log(`[banco] migrações aplicadas: ${aplicadas.join(", ")}`);
  return aplicadas;
}

module.exports = { aplicarMigracoes, listar };
