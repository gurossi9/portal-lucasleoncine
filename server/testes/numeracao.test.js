"use strict";
/** Numeração de protocolos/documentos: sem buracos nem repetição, mesmo com dois processos ao mesmo tempo. */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { ambienteTemporario } = require("./ambiente");
ambienteTemporario();
const { proximoNumero } = require("../src/numeracao");
const { proximoProtocolo } = require("../src/demandas");

test("numeração por tipo e por ano começa em 1 e é independente", () => {
  assert.equal(proximoNumero("teste-a", 2026), 1);
  assert.equal(proximoNumero("teste-a", 2026), 2);
  assert.equal(proximoNumero("teste-a", 2027), 1);
  assert.equal(proximoNumero("teste-b", 2026), 1);
});

test("protocolo mantém o formato LL-AAAA-NNNNNN", () => {
  assert.match(proximoProtocolo(), /^LL-\d{4}-\d{6}$/);
});

test("dois processos pedindo números ao mesmo tempo nunca repetem", async () => {
  const filho = `const { proximoNumero } = require(${JSON.stringify(path.join(__dirname, "..", "src", "numeracao"))});
    const r = []; for (let i = 0; i < 150; i++) r.push(proximoNumero("concorrencia", 2030)); console.log(JSON.stringify(r));`;
  const rodar = () => new Promise((ok, falha) => {
    const p = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", "-e", filho], { env: process.env });
    let out = "", err = ""; p.stdout.on("data", (c) => (out += c)); p.stderr.on("data", (c) => (err += c));
    p.on("close", (c) => (c === 0 ? ok(JSON.parse(out)) : falha(new Error(err))));
  });
  const [a, b] = await Promise.all([rodar(), rodar()]);
  const todos = [...a, ...b].sort((x, y) => x - y);
  assert.equal(new Set(todos).size, 300, "nenhum número repetido");
  assert.deepEqual(todos, Array.from({ length: 300 }, (_, i) => i + 1), "sequência sem buracos");
});
