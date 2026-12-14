"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const T = require("../src/totp");

test("TOTP: vetores da RFC 6238 (SHA-1, 6 últimos dígitos)", () => {
  const segredo = T.base32(Buffer.from("12345678901234567890"));
  for (const [t, esperado] of [[59, "287082"], [1111111109, "081804"], [1111111111, "050471"], [1234567890, "005924"], [2000000000, "279037"]])
    assert.equal(T.codigoTotp(segredo, Math.floor(t / 30)), esperado);
});

test("TOTP: aceita 1 passo de diferença no relógio e recusa código reutilizado", () => {
  const s = T.novoSegredoTotp(), agora = 1_800_000_000_000, p = T.passoAtual(agora);
  assert.equal(T.conferirTotp(s, T.codigoTotp(s, p), null, agora), p);
  assert.equal(T.conferirTotp(s, T.codigoTotp(s, p - 1), null, agora), p - 1);
  assert.equal(T.conferirTotp(s, T.codigoTotp(s, p - 3), null, agora), null);
  assert.equal(T.conferirTotp(s, T.codigoTotp(s, p), p, agora), null, "mesmo passo não vale duas vezes");
  assert.equal(T.conferirTotp(s, "12345", null, agora), null);
});
