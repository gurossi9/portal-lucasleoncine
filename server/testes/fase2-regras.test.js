"use strict";
/** Regras da fase 2: etapa ↔ status, importação sem duplicados, telefone, munícipe duplicado e anonimização (LGPD). */
const test = require("node:test");
const assert = require("node:assert/strict");
const { ambienteTemporario } = require("./ambiente");
ambienteTemporario();
const { db } = require("../src/db");
const A = require("../src/auth");
const D = require("../src/demandas");
const M = require("../src/municipes");
const I = require("../src/importacao");
const { normalizarTelefone, ehCelular } = require("../src/telefone");
const { ETAPAS } = require("../src/catalogo");

const uid = Number(db.prepare("INSERT INTO usuarios (nome, login, senha_hash, perfil) VALUES ('Ana', 'ana', ?, 'chefe')").run(A.hashSenha("senha-muito-boa-123")).lastInsertRowid);
const usuario = { id: uid, nome: "Ana", login: "ana", perfil: "chefe" };
const tipo = db.prepare("SELECT id FROM tipos_demanda ORDER BY id LIMIT 1").get().id;

test("telefone: aceita os formatos comuns e completa DDD 19", () => {
  assert.equal(normalizarTelefone("(19) 99888-7766"), "5519998887766");
  assert.equal(normalizarTelefone("99888-7766"), "5519998887766");
  assert.equal(normalizarTelefone("+55 19 3461-0000"), "551934610000");
  assert.ok(ehCelular("5519998887766")); assert.ok(!ehCelular("551934610000"));
});

test("nova demanda do painel: protocolo no formato antigo, munícipe novo vinculado", () => {
  const d = D.criarDemandaPainel({ titulo: "Buraco na Rua A", tipo_id: tipo, descricao: "Buraco grande", bairro: "Centro", logradouro: "Rua A, 10",
    municipe_novo: { nome: "João Teste", telefone: "(19) 99777-6655" } }, usuario);
  assert.match(d.protocolo, /^LL-\d{4}-\d{6}$/);
  assert.equal(d.etapa, "recebido"); assert.equal(d.status, "recebida");
  assert.equal(M.buscar(d.municipe_id).telefone, "5519997776655");
});

test("mudar a etapa mantém o status antigo sincronizado (acompanhamento e relatórios)", () => {
  const d = D.criarDemandaPainel({ titulo: "Poste apagado", tipo_id: tipo, descricao: "Sem luz", bairro: "Centro", logradouro: "Rua B" }, usuario);
  for (const etapa of Object.keys(ETAPAS)) {
    const { depois } = D.editarDemanda(d.id, { etapa }, usuario);
    assert.equal(depois.etapa, etapa); assert.equal(depois.status, ETAPAS[etapa].status);
    assert.equal(!!depois.resolvido_em, !ETAPAS[etapa].aberta, etapa); // data de conclusão: some ao reabrir
  }
  // compatibilidade: o PATCH antigo com { status } ainda funciona e acerta a etapa
  const r = D.mudarStatus(d.id, { status: "protocolada", numero_indicacao: "12/2026" }, usuario);
  assert.equal(r.etapa, "encaminhado"); assert.equal(r.numero_indicacao, "12/2026");
  assert.ok(db.prepare("SELECT COUNT(*) n FROM historico WHERE demanda_id = ? AND tipo = 'etapa'").get(d.id).n >= 6);
});

test("munícipe com telefone repetido é recusado (409), a não ser que a pessoa confirme", () => {
  assert.throws(() => M.criar({ nome: "Outro Nome", telefone: "19 99777-6655" }, usuario), (e) => e.status === 409 && e.existente?.nome === "João Teste");
  assert.ok(M.criar({ nome: "Outro Nome", telefone: "19 99777-6655" }, usuario, { forcar: true }).id);
});

test("importar a mesma planilha duas vezes não cria ninguém em dobro", () => {
  const csv = Buffer.from("Nome;Celular;Bairro;Nascimento\nCarla Dias;(19) 98111-2233;Centro;05/03/1980\nCarla Dias;19981112233;Centro;05/03/1980\nBeto Lima;;Jardim;1975-01-02\n;999;x;\n");
  const antes = db.prepare("SELECT COUNT(*) n FROM municipes").get().n;
  const a = I.analisar(csv, "lista.csv");
  assert.equal(a.sugestao.nome, 0); assert.equal(a.sugestao.telefone, 1); assert.equal(a.sugestao.nascimento, 3);
  const r1 = I.confirmar(a.token, a.sugestao, { duplicados: "mesclar" }, usuario);
  assert.deepEqual([r1.criados, r1.repetidos, r1.invalidos], [2, 1, 1]);
  const b = I.analisar(csv, "lista.csv");
  const p = I.previa(b.token, b.sugestao);
  assert.equal(p.novos, 0); assert.equal(p.duplicados, 2);
  const r2 = I.confirmar(b.token, b.sugestao, { duplicados: "mesclar" }, usuario);
  assert.equal(r2.criados, 0); assert.equal(r2.mesclados, 2);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM municipes").get().n, antes + 2);
  assert.throws(() => I.confirmar(b.token, b.sugestao, {}, usuario), (e) => e.status === 410, "token usado não vale de novo");
});

test("anonimizar apaga os dados pessoais e mantém a demanda para a estatística", () => {
  const m = db.prepare("SELECT id FROM municipes WHERE nome = 'João Teste'").get();
  M.anonimizar(m.id);
  const depois = M.buscar(m.id);
  assert.equal(depois.telefone, null); assert.equal(depois.nome, "Munícipe anonimizado"); assert.ok(depois.anonimizado_em);
  const d = db.prepare("SELECT nome, whatsapp FROM demandas WHERE municipe_id = ?").get(m.id);
  assert.deepEqual({ ...d }, { nome: "Munícipe anonimizado", whatsapp: "" });
});
