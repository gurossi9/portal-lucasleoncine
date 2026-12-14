"use strict";
/** Fase 3: pedidos públicos de agenda (numeração AG própria, sem duplicar, consulta sem dados internos) e assunto do formulário. */
const test = require("node:test");
const assert = require("node:assert/strict");
const { ambienteTemporario } = require("./ambiente");
ambienteTemporario();
const { servidor } = require("../src/index");
const { db } = require("../src/db");
const A = require("../src/auth");
const P = require("../src/pedidos-agenda");

let base;
test.before(async () => { await new Promise((ok) => servidor.listen(0, "127.0.0.1", ok)); base = `http://127.0.0.1:${servidor.address().port}`; });
test.after(() => servidor.close());
const uid = Number(db.prepare("INSERT INTO usuarios (nome, login, senha_hash, perfil) VALUES ('Ana', 'ana', ?, 'chefe')").run(A.hashSenha("senha-muito-boa-123")).lastInsertRowid);
const usuario = { id: uid, nome: "Ana", login: "ana" };
const enviar = (corpo) => fetch(base + "/api/pedidos-agenda", { method: "POST", headers: { "Content-Type": "application/json", Origin: base }, body: JSON.stringify(corpo) });
const pedido = { nome: "Rita de Cássia", telefone: "(19) 98877-1122", tipo: "visita", assunto: "Visita à praça do bairro", bairro: "Centro", consentimento: true };

test("pedido público recebe protocolo AG-AAAA-NNNNNN, separado dos protocolos de demanda", async () => {
  const r = await enviar(pedido);
  assert.equal(r.status, 201);
  const { protocolo } = await r.json();
  assert.match(protocolo, /^AG-\d{4}-000001$/);
  const p = db.prepare("SELECT * FROM pedidos_agenda WHERE protocolo = ?").get(protocolo);
  assert.equal(p.telefone, "5519988771122"); assert.ok(p.municipe_id, "ligado a um munícipe");
  assert.equal(db.prepare("SELECT COUNT(*) n FROM numeracoes WHERE tipo = 'protocolo'").get().n, 0, "não consome número de demanda");
  assert.ok(db.prepare("SELECT COUNT(*) n FROM avisos WHERE usuario_id = ? AND chave LIKE 'pedido_agenda:%'").get(uid).n >= 1, "equipe avisada");
});

test("o mesmo pedido enviado 2× seguidas não duplica", async () => {
  const r = await enviar(pedido);
  assert.equal(r.status, 200); assert.equal((await r.json()).duplicado, true);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM pedidos_agenda").get().n, 1);
});

test("pedido sem aceite de privacidade, sem bairro na visita ou com data passada é recusado", async () => {
  assert.equal((await enviar({ ...pedido, assunto: "Outro assunto qualquer", consentimento: false })).status, 422);
  for (const extra of [{ bairro: "" }, { data_preferida: "2020-01-01" }, { tipo: "festa" }, { nome: "Rita" }])
    assert.throws(() => P.criarPublico({ ...pedido, assunto: "Outro assunto qualquer", ...extra }), (e) => e.status === 422, JSON.stringify(extra));
});

test("consulta pública do pedido: exige os 4 dígitos e não mostra observação interna", async () => {
  const p = db.prepare("SELECT * FROM pedidos_agenda LIMIT 1").get();
  P.editar(p.id, { situacao: "agendado", data_agendada: "2030-05-10T15:00", observacao: "segredo interno", resposta: "Combinado." }, usuario);
  assert.equal((await fetch(`${base}/api/protocolo/${p.protocolo}?final=0000`)).status, 404);
  const r = await (await fetch(`${base}/api/protocolo/${p.protocolo}?final=1122`)).json();
  assert.equal(r.status, "Agendado"); assert.match(r.resultado, /10\/05/);
  assert.ok(!JSON.stringify(r).includes("segredo") && !JSON.stringify(r).includes("5519988771122"));
});

test("agendar exige data e hora", () => {
  const p = db.prepare("SELECT id FROM pedidos_agenda LIMIT 1").get();
  assert.throws(() => P.editar(p.id, { situacao: "agendado", data_agendada: "" }, usuario), (e) => e.status === 422);
});

test("formulário: assunto escolhido vale só se for da mesma categoria", async () => {
  db.prepare("INSERT INTO tipos_demanda (nome, categoria) VALUES ('Lâmpada queimada', 'iluminacao')").run();
  const lampada = db.prepare("SELECT id FROM tipos_demanda WHERE nome = 'Lâmpada queimada'").get().id;
  const saude = db.prepare("SELECT id FROM tipos_demanda WHERE categoria = 'saude'").get().id;
  const assuntos = (await (await fetch(base + "/api/assuntos")).json()).assuntos;
  assert.ok(assuntos.some((a) => a.id === lampada && a.categoria === "iluminacao"));
  const D = require("../src/demandas");
  const fd = (tipo, rua) => { const f = new FormData(); Object.entries({ nome: "José da Silva", whatsapp: "5519999990000", bairro: "Centro", logradouro: rua,
    categoria: "iluminacao", descricao: "Poste apagado há dias na rua.", consentimento_lgpd: "1", tipo_id: String(tipo) }).forEach(([k, v]) => f.append(k, v)); return f; };
  const a = await D.criarDemanda(fd(lampada, "Rua A, 1")), b = await D.criarDemanda(fd(saude, "Rua B, 2"));
  assert.equal(D.buscarPorId(a.id).tipo_id, lampada);
  assert.notEqual(D.buscarPorId(b.id).tipo_id, saude, "tipo de outra categoria é ignorado");
  assert.equal(D.buscarPorId(b.id).categoria, "iluminacao");
});
