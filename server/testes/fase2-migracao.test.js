"use strict";
/** Migração 004 sobre um banco antigo: munícipes criados sem duplicar, etapas vindas do status antigo, nada perdido. */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { ambienteTemporario } = require("./ambiente");
const pasta = ambienteTemporario();
const { aplicarEsquemaBase } = require("../src/esquema-base");

const antigo = new DatabaseSync(path.join(pasta, "demandas.db"));
aplicarEsquemaBase(antigo);
const cols = antigo.prepare("PRAGMA table_info(demandas)").all().filter((c) => c.notnull && c.dflt_value === null && !c.pk).map((c) => c.name);
const inserir = (v) => {
  const nomes = [...new Set([...cols, ...Object.keys(v)])];
  antigo.prepare(`INSERT INTO demandas (${nomes.join(",")}) VALUES (${nomes.map(() => "?").join(",")})`)
    .run(...nomes.map((n) => v[n] ?? (n.endsWith("_em") ? "2026-11-01T10:00:00.000Z" : "x")));
};
const STATUS = ["recebida", "em_analise", "protocolada", "em_execucao", "atendida", "nao_atendida", "arquivada"];
STATUS.forEach((status, i) => inserir({ protocolo: `LL-2026-00000${i + 1}`, nome: i < 3 ? "Maria Souza" : `Pessoa ${i}`,
  whatsapp: i < 3 ? "5519988887777" : `551998888000${i}`, ...(i === 0 ? { email: "maria@exemplo.com" } : {}), status, categoria: "iluminacao",
  bairro: "Centro", logradouro: `Rua ${i}`, criado_em: `2026-11-0${i + 1}T10:00:00.000Z` }));
antigo.close();

const { db } = require("../src/db");
const { ETAPA_DO_STATUS, ETAPAS } = require("../src/catalogo");

test("nenhuma demanda se perde e cada uma ganha a etapa equivalente ao status antigo", () => {
  const linhas = db.prepare("SELECT protocolo, status, etapa FROM demandas ORDER BY protocolo").all();
  assert.equal(linhas.length, STATUS.length);
  for (const l of linhas) assert.equal(l.etapa, ETAPA_DO_STATUS[l.status], l.protocolo);
  assert.equal(linhas.find((l) => l.status === "arquivada").etapa, "nao_atendido");
});

test("o status antigo fica igual (links e relatórios antigos continuam valendo)", () => {
  assert.deepEqual(db.prepare("SELECT status FROM demandas ORDER BY protocolo").all().map((x) => x.status), STATUS);
});

test("um munícipe por telefone: as 3 demandas da Maria apontam para o mesmo cadastro", () => {
  assert.equal(db.prepare("SELECT COUNT(*) n FROM municipes").get().n, 5);
  const ids = db.prepare("SELECT DISTINCT municipe_id FROM demandas WHERE whatsapp = '5519988887777'").all();
  assert.equal(ids.length, 1);
  const m = db.prepare("SELECT * FROM municipes WHERE id = ?").get(ids[0].municipe_id);
  assert.equal(m.nome, "Maria Souza"); assert.equal(m.email, "maria@exemplo.com"); assert.equal(m.demo, 0);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM demandas WHERE municipe_id IS NULL").get().n, 0);
});

test("demandas antigas ganham título, tipo e órgão; resolvidas ganham data de conclusão", () => {
  for (const d of db.prepare("SELECT * FROM demandas").all()) {
    assert.ok(d.titulo && d.titulo.includes("Rua"), d.protocolo);
    assert.ok(d.tipo_id, d.protocolo);
    if (!ETAPAS[d.etapa].aberta && d.etapa === "resolvido") assert.ok(d.resolvido_em, d.protocolo);
  }
});
