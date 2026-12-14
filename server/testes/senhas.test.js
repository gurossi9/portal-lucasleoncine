"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { ambienteTemporario } = require("./ambiente");
ambienteTemporario();
const A = require("../src/auth");
const U = require("../src/usuarios");
const { db } = require("../src/db");

test("senha guardada com scrypt e sal: mesmo texto gera hashes diferentes", () => {
  const h1 = A.hashSenha("cafe-forte-de-manha"), h2 = A.hashSenha("cafe-forte-de-manha");
  assert.match(h1, /^scrypt\$/); assert.notEqual(h1, h2);
  assert.ok(A.conferirSenha("cafe-forte-de-manha", h1)); assert.ok(!A.conferirSenha("cafe-forte-de-manhA", h1));
});

test("senhas fracas são recusadas", () => {
  assert.ok(A.problemaSenha("curta", "maria"));
  assert.ok(A.problemaSenha("maria.silva-2026", "maria.silva"));
  assert.equal(A.problemaSenha("cafe-forte-de-manha", "maria"), null);
});

test("segredo do 2FA fica cifrado no banco", () => {
  const cifrado = A.cifrar("ABCDEFGH");
  assert.notEqual(cifrado, "ABCDEFGH"); assert.equal(A.decifrar(cifrado), "ABCDEFGH");
});

test("código de recuperação vale uma vez só", () => {
  const id = Number(db.prepare("INSERT INTO usuarios (nome, login, senha_hash, perfil) VALUES ('Fulano de Tal','fulano',?, 'assessor')").run(A.hashSenha("x-senha-boa-123")).lastInsertRowid);
  const { segredo } = U.iniciar2fa(id);
  const T = require("../src/totp");
  const codigos = U.ativar2fa(id, T.codigoTotp(segredo, T.passoAtual()));
  assert.equal(codigos.length, 8);
  assert.equal(U.conferirSegundoPasso(id, codigos[3].toLowerCase()), "recuperacao");
  assert.equal(U.conferirSegundoPasso(id, codigos[3]), null);
  assert.equal(U.conferirSegundoPasso(id, codigos[4]), "recuperacao");
});
