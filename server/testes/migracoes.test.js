"use strict";
/** Migrações sobre um banco antigo (como o que está em produção): nada se perde e rodar de novo não muda nada. */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { ambienteTemporario } = require("./ambiente");
const pasta = ambienteTemporario();
const { aplicarEsquemaBase } = require("../src/esquema-base");

// Banco "de produção" criado só com o esquema antigo e dados reais + 1 fictício
const arquivo = path.join(pasta, "demandas.db");
const antigo = new DatabaseSync(arquivo);
aplicarEsquemaBase(antigo);
const cols = antigo.prepare("PRAGMA table_info(demandas)").all().filter((c) => c.notnull && c.dflt_value === null && !c.pk).map((c) => c.name);
const inserir = (protocolo, whatsapp) => {
  const v = { protocolo, whatsapp, nome: "Fulano", status: "recebida" };
  const nomes = [...new Set([...cols, ...Object.keys(v)])];
  antigo.prepare(`INSERT INTO demandas (${nomes.join(",")}) VALUES (${nomes.map(() => "?").join(",")})`)
    .run(...nomes.map((n) => v[n] ?? (n.endsWith("_em") ? "2026-11-01T10:00:00.000Z" : "x")));
};
inserir("LL-2026-000001", "5519998887766");
inserir("LL-2026-000002", "5519900000010"); // número usado pelas demandas fictícias
antigo.prepare("INSERT INTO protocolo_seq (ano, ultimo) VALUES (2026, 42)").run();
antigo.close();

const { db } = require("../src/db");
const { listar, aplicarMigracoes } = require("../src/migracoes");

test("todas as migrações foram aplicadas e registradas", () => {
  const feitas = db.prepare("SELECT versao FROM schema_migracoes ORDER BY versao").all().map((x) => x.versao);
  assert.deepEqual(feitas, listar().map((m) => m.versao));
});

test("demandas antigas continuam lá, com a marca de demonstração certa", () => {
  const linhas = db.prepare("SELECT protocolo, demo FROM demandas ORDER BY protocolo").all().map((x) => ({ ...x }));
  assert.deepEqual(linhas, [{ protocolo: "LL-2026-000001", demo: 0 }, { protocolo: "LL-2026-000002", demo: 1 }]);
});

test("a sequência de protocolos continua de onde parou (sem repetir número já enviado)", () => {
  assert.equal(db.prepare("SELECT ultimo FROM numeracoes WHERE tipo='protocolo' AND ano=2026").get().ultimo, 42);
  assert.equal(db.prepare("SELECT ultimo FROM protocolo_seq WHERE ano=2026").get().ultimo, 42, "tabela antiga preservada");
  const { proximoNumero } = require("../src/numeracao");
  assert.equal(proximoNumero("protocolo", 2026), 43);
});

test("rodar as migrações de novo não muda nada", () => {
  assert.deepEqual(aplicarMigracoes(db), []);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM demandas").get().n, 2);
});

test("as tabelas novas existem com as permissões padrão", () => {
  for (const t of ["usuarios", "sessoes", "permissoes_perfil", "auditoria", "numeracoes"])
    assert.ok(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(t), t);
  assert.ok(db.prepare("SELECT COUNT(*) n FROM permissoes_perfil WHERE perfil='recepcao'").get().n > 0);
});
