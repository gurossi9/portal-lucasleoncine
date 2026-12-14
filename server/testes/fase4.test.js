"use strict";
/** Fase 4: documentos (numeração por tipo/ano, revisão humana obrigatória, IA abstraída e sem dados pessoais, Word). */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { ambienteTemporario } = require("./ambiente");
const pasta = ambienteTemporario({ IA_PROVEDOR: "simulado", INDICACAO_GERAR_PDF: "0" });
const { db } = require("../src/db");
const A = require("../src/auth");
const Doc = require("../src/documentos/documentos");
const { buscar } = require("../src/busca");

const uid = Number(db.prepare("INSERT INTO usuarios (nome, login, senha_hash, perfil) VALUES ('Bia', 'bia', ?, 'chefe')").run(A.hashSenha("senha-muito-boa-123")).lastInsertRowid);
const eu = { id: uid, nome: "Bia", login: "bia", perfil: "chefe" };
const insDem = db.prepare(`INSERT INTO demandas (protocolo, nome, whatsapp, email, bairro, logradouro, categoria, descricao, consentimento_em, criado_em)
  VALUES (?,?,?,?,?,?,?,?,datetime('now'),?)`);
const agora = new Date().toISOString();
const d1 = Number(insDem.run("LL-2026-000001", "Josefina Albuquerque", "5519991234567", "josefina@exemplo.com", "Centro", "Rua Fernando de Camargo, 100", "iluminacao", "Poste apagado há semanas", agora).lastInsertRowid);
insDem.run("LL-2026-000002", "Mário Souza", "5519990000001", null, "Centro", "Rua Dom Pedro II, 50", "iluminacao", "Lâmpada queimada", agora);
insDem.run("LL-2026-000003", "Mário Souza", "5519990000001", null, "Jardim Ipiranga", "Rua Bahia, 9", "iluminacao", "Rua escura", new Date(Date.now() - 90 * 864e5).toISOString());

const respostaIA = (j) => { process.env.IA_SIMULADO_RESPOSTA = typeof j === "string" ? j : JSON.stringify(j); };
const pronto = (id) => { Doc.editar(id, { status: "revisao" }, eu); return Doc.editar(id, { status: "pronto", revisado: true }, eu).depois; };

test("migração 006 cria documentos e vínculo com demandas", () => {
  const tabelas = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((t) => t.name);
  assert.ok(tabelas.includes("documentos") && tabelas.includes("documento_demandas"));
});

test("dados do gabinete entram agregados no pedido à IA, sem nome, telefone ou e-mail", () => {
  const ctx = Doc.contextoDemandas([d1]);
  assert.match(ctx.fatos.join(" "), /2 demandas de "Iluminação.*últimos 60 dias/i, "conta só os últimos 60 dias");
  const { sistema, texto } = Doc.montarPedidoIA("indicacao", "Troca de lâmpadas no Centro", ctx, "");
  const tudo = sistema + texto;
  for (const proibido of ["Josefina", "Albuquerque", "91234567", "josefina@exemplo.com"]) assert.ok(!tudo.includes(proibido), proibido);
  assert.match(texto, /LL-2026-000001/);
});

test("texto da IA vira rascunho; IA que cita munícipe ou foge do formato cai no rascunho automático", async () => {
  respostaIA({ assunto: "Iluminação no Centro", ementa: "Indica a troca das lâmpadas da Rua Fernando de Camargo.",
    considerandos: ["CONSIDERANDO as 2 reclamações registradas;"], dispositivo: "INDICO ao Senhor Prefeito…", justificativa: "" });
  const a = await Doc.criar({ tipo: "indicacao", pedido: "Troca das lâmpadas no Centro", demandas: ["LL-2026-000001"] }, eu);
  assert.equal(a.origem, "ia"); assert.equal(a.status, "rascunho"); assert.equal(a.numero, null);
  assert.equal(a.demandas[0].protocolo, "LL-2026-000001");

  respostaIA({ ementa: "Indica atender a Sra. Josefina Albuquerque.", dispositivo: "INDICO…" });
  const b = await Doc.criar({ tipo: "indicacao", pedido: "Troca das lâmpadas", demandas: [d1] }, eu);
  assert.equal(b.origem, "modelo"); assert.match(b.ia_info.erro, /dados pessoais/);
  assert.ok(!JSON.stringify(b).includes("Josefina"));

  respostaIA({ ementa: "Solicita a troca", dispositivo: "x" });
  const c = await Doc.criar({ tipo: "requerimento", pedido: "Informações sobre iluminação" }, eu);
  assert.equal(c.origem, "modelo"); assert.match(c.ia_info.erro, /Requer/);
  respostaIA("não é JSON");
  assert.equal((await Doc.criar({ tipo: "mocao", pedido: "Aplauso aos agentes de saúde" }, eu)).origem, "modelo");
});

test("só vira pronto depois da revisão humana confirmada; mudar o texto exige nova revisão", async () => {
  const d = await Doc.criar({ tipo: "oficio", pedido: "Vistoria da iluminação da praça" }, eu);
  assert.throws(() => Doc.editar(d.id, { status: "pronto", revisado: true }, eu), (e) => e.status === 409, "rascunho não pula a revisão");
  Doc.editar(d.id, { status: "revisao" }, eu);
  assert.throws(() => Doc.editar(d.id, { status: "pronto" }, eu), (e) => e.status === 422, "sem confirmar a revisão");
  const p = Doc.editar(d.id, { status: "pronto", revisado: true }, eu).depois;
  assert.equal(p.status, "pronto"); assert.equal(p.revisado_por, uid); assert.ok(p.revisado_em); assert.equal(p.numero, 1);
  const m = Doc.editar(d.id, { dispositivo: "Texto corrigido." }, eu).depois;
  assert.equal(m.status, "revisao"); assert.equal(m.revisado_por, null);
});

test("protocolado exige pronto e trava o texto; não pode ser excluído", async () => {
  const d = await Doc.criar({ tipo: "projeto_lei", pedido: "Programa municipal de iluminação solar em praças" }, eu);
  assert.throws(() => Doc.editar(d.id, { status: "protocolado" }, eu), (e) => e.status === 409);
  pronto(d.id);
  const p = Doc.editar(d.id, { status: "protocolado", protocolado_em: "2026-12-10" }, eu).depois;
  assert.equal(p.status, "protocolado"); assert.equal(p.protocolado_em, "2026-12-10");
  assert.throws(() => Doc.editar(d.id, { ementa: "Outra" }, eu), (e) => e.status === 409);
  assert.throws(() => Doc.excluir(d.id), (e) => e.status === 409);
  assert.equal(Doc.editar(d.id, { status: "pronto" }, eu).depois.protocolado_em, null, "protocolo pode ser desfeito");
});

test("numeração automática por tipo e ano, com ajuste manual sem repetir", async () => {
  const novo = (tipo) => Doc.criar({ tipo, pedido: "Pedido de teste da numeração", gerar: false }, eu);
  const r1 = pronto((await novo("requerimento")).id);
  const r2 = pronto((await novo("requerimento")).id);
  assert.deepEqual([r1.numero, r2.numero], [1, 2]);
  const i1 = pronto((await novo("indicacao")).id);
  assert.equal(i1.numero, 1, "cada tipo tem sua sequência");
  const r3 = await novo("requerimento");
  assert.equal(Doc.editar(r3.id, { numero: 10 }, eu).depois.numero, 10, "ajuste manual");
  assert.throws(() => Doc.editar((r2.id), { numero: 10 }, eu), (e) => e.status === 409, "número repetido no mesmo tipo e ano");
  assert.equal(pronto((await novo("requerimento")).id).numero, 11, "automático continua depois do número manual");
  assert.equal(Doc.editar(r1.id, { numero: 10, ano: 2025 }, eu).depois.rotulo, "Requerimento nº 10/2025", "outro ano pode repetir o número");
});

test("rascunho automático segue a estrutura regimental de cada tipo", () => {
  const ctx = Doc.contextoDemandas([d1]);
  assert.match(Doc.rascunhoModelo("indicacao", "Troca de lâmpadas", ctx).ementa, /^Indica /);
  assert.match(Doc.rascunhoModelo("requerimento", "Dados da iluminação", ctx).dispositivo, /^REQUEIRO/);
  assert.match(Doc.rascunhoModelo("projeto_lei", "Iluminação solar", ctx).dispositivo, /Art\. 1º[\s\S]*entra em vigor/);
  assert.match(Doc.rascunhoModelo("mocao", "aplauso aos voluntários", ctx).ementa, /^Moção de aplauso/);
  assert.match(Doc.rascunhoModelo("indicacao", "Troca", ctx).considerandos, /registrou 2 demandas/);
});

test("gera o Word pelo pipeline Python e a busca global encontra o documento", async () => {
  respostaIA("{}");
  const d = await Doc.criar({ tipo: "oficio", pedido: "Poda das árvores da Rua Bahia", destinatario: "Secretaria de Meio Ambiente" }, eu);
  const g = await Doc.gerarArquivos(d.id);
  assert.ok(g.arquivo_docx.endsWith(".docx"));
  assert.ok(fs.statSync(path.join(pasta, g.arquivo_docx)).size > 10000);
  const r = buscar({ id: uid, perfil: "chefe" }, "Poda das árvores");
  assert.ok(r.grupos.find((x) => x.modulo === "documentos")?.itens.some((i) => i.link === `#/documentos/${d.id}`));
});
