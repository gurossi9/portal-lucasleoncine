"use strict";
/** Permissões no servidor: toda rota do painel recusa quem não tem a permissão declarada. */
const test = require("node:test");
const assert = require("node:assert/strict");
const { ambienteTemporario } = require("./ambiente");
ambienteTemporario();
const { servidor, ROTAS_PAINEL } = require("../src/index");
const { db } = require("../src/db");
const A = require("../src/auth");
const U = require("../src/usuarios");
const P = require("../src/permissoes");
const { PERFIS, MODULOS } = require("../src/permissoes-padrao");

let base;
const cookies = {}, usuarios = {};
test.before(async () => {
  await new Promise((ok) => servidor.listen(0, "127.0.0.1", ok));
  base = `http://127.0.0.1:${servidor.address().port}`;
  for (const perfil of Object.keys(PERFIS)) {
    const id = Number(db.prepare(`INSERT INTO usuarios (nome, login, senha_hash, perfil, deve_trocar_senha, totp_ativo) VALUES (?,?,?,?,0,?)`)
      .run("Pessoa " + perfil, "u-" + perfil, A.hashSenha("senha-muito-boa-123"), perfil, perfil === "titular" ? 1 : 0).lastInsertRowid);
    usuarios[perfil] = U.buscar(id);
    cookies[perfil] = "sessao=" + A.criarSessao(id, {}).token;
  }
});
test.after(() => servidor.close());

const chamar = (r, perfil) => fetch(base + r.caminho.replace(/:\w+/g, "1"), {
  method: r.metodo, headers: { Cookie: cookies[perfil], "Content-Type": "application/json" }, body: r.metodo === "GET" ? undefined : "{}" });

test("toda rota do painel declara módulo e ação válidos", () => {
  assert.ok(ROTAS_PAINEL.length >= 20);
  for (const r of ROTAS_PAINEL) if (r.perm !== "logado") assert.ok(MODULOS[r.perm[0]], `${r.metodo} ${r.caminho}: módulo ${r.perm[0]}`);
});

test("cada perfil é barrado (403) nas rotas para as quais não tem permissão", async () => {
  let verificadas = 0;
  for (const perfil of ["chefe", "assessor", "recepcao"]) {
    for (const r of ROTAS_PAINEL) {
      if (r.perm === "logado" || P.pode(usuarios[perfil], r.perm[0], r.perm[1])) continue;
      const res = await chamar(r, perfil);
      assert.equal(res.status, 403, `${perfil} → ${r.metodo} ${r.caminho} deveria ser 403, veio ${res.status}`);
      verificadas++;
    }
  }
  assert.ok(verificadas > 10, `verificadas ${verificadas}`);
});

test("sem sessão, toda rota do painel responde 401", async () => {
  for (const r of ROTAS_PAINEL) {
    const res = await fetch(base + r.caminho.replace(/:\w+/g, "1"), { method: r.metodo, headers: { "Content-Type": "application/json" }, body: r.metodo === "GET" ? undefined : "{}" });
    assert.equal(res.status, 401, `${r.metodo} ${r.caminho}`);
  }
});

test("recepção não vê a matriz de permissões nem a auditoria; titular vê", async () => {
  assert.equal((await fetch(base + "/api/painel/auditoria", { headers: { Cookie: cookies.recepcao } })).status, 403);
  assert.equal((await fetch(base + "/api/painel/auditoria", { headers: { Cookie: cookies.titular } })).status, 200);
});

test("só o Titular altera a matriz; o Titular não pode ser limitado", async () => {
  const put = (perfil, alvo) => fetch(`${base}/api/painel/permissoes/${alvo}`, { method: "PUT", headers: { Cookie: cookies[perfil], "Content-Type": "application/json" }, body: JSON.stringify({ modulos: { demandas: ["ver"] } }) });
  assert.equal((await put("chefe", "recepcao")).status, 403);
  assert.equal((await put("titular", "titular")).status, 422);
  assert.equal((await put("titular", "recepcao")).status, 200);
  assert.equal(P.pode(usuarios.recepcao, "municipes", "ver"), false, "mudança vale na hora");
  assert.equal(P.pode(usuarios.recepcao, "demandas", "ver"), true);
});

test("Chefe não mexe no Titular; o sistema nunca fica sem Titular ativo", () => {
  assert.throws(() => U.editar(usuarios.titular.id, { nome: "Outro nome" }, usuarios.chefe), { status: 403 });
  assert.throws(() => U.editar(usuarios.titular.id, { ativo: false }, usuarios.chefe), { status: 403 });
  assert.throws(() => U.criar({ nome: "Novo Titular", login: "novo-tit", perfil: "titular" }, usuarios.chefe), { status: 403 });
  assert.throws(() => U.editar(usuarios.titular.id, { ativo: false }, usuarios.titular), { status: 422 }, "ninguém se desativa");
  const outro = U.criar({ nome: "Segundo Titular", login: "tit2", perfil: "titular" }, usuarios.titular).usuario;
  U.editar(outro.id, { perfil: "assessor" }, usuarios.titular);
  assert.equal(U.buscar(outro.id).perfil, "assessor");
});

test("desativar alguém derruba as sessões na hora", async () => {
  const novo = U.criar({ nome: "Temporário Teste", login: "temp", perfil: "assessor" }, usuarios.titular).usuario;
  db.prepare("UPDATE usuarios SET deve_trocar_senha = 0 WHERE id = ?").run(novo.id);
  const c = "sessao=" + A.criarSessao(novo.id, {}).token;
  assert.equal((await fetch(base + "/api/painel/demandas", { headers: { Cookie: c } })).status, 200);
  U.editar(novo.id, { ativo: false }, usuarios.titular);
  assert.equal((await fetch(base + "/api/painel/demandas", { headers: { Cookie: c } })).status, 401);
});
