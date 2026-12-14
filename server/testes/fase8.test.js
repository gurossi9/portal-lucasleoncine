"use strict";
/** Fase 8: Planner — blocos, citações/vínculos, datas → agenda, versão (409), checklist → demanda, LGPD, Word/PDF. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { ambienteTemporario } = require("./ambiente");

let db, P, C, Mun;
const titular = { id: 1, nome: "Lucas", login: "lucas", perfil: "titular" };
const assessor = { id: 3, nome: "Caio", login: "caio", perfil: "assessor" };

let seq = 0;
function demanda() {
  const protocolo = `LL-2026-${String(800 + ++seq).padStart(6, "0")}`;
  const id = db.prepare(`INSERT INTO demandas (protocolo, nome, whatsapp, bairro, logradouro, categoria, descricao, consentimento_em, etapa)
    VALUES (?, 'Fulano', '5519977776666', 'Centro', '', 'iluminacao', 'relato', datetime('now'), 'em_analise')`).run(protocolo).lastInsertRowid;
  return { id: Number(id), protocolo };
}
function municipe(nome) {
  return Number(db.prepare("INSERT INTO municipes (nome, telefone, bairro, origem) VALUES (?, '5519988887777', 'Centro', 'painel')").run(nome).lastInsertRowid);
}

test.before(() => {
  ambienteTemporario();
  ({ db } = require("../src/db"));
  P = require("../src/planner/planner");
  C = require("../src/compromissos");
  Mun = require("../src/municipes");
  db.prepare("INSERT INTO usuarios (id, nome, login, senha_hash, perfil) VALUES (1,'Lucas','lucas','x','titular'), (3,'Caio','caio','x','assessor')").run();
});

test("blocos: tipo desconhecido vira parágrafo, ids únicos, tabela retangular, limites", () => {
  const b = P.normalizarBlocos([
    { id: "abcd", tipo: "script", texto: "<b>oi</b>" },
    { id: "abcd", tipo: "checklist", texto: "x", feito: 1 },
    { tipo: "tabela", linhas: [["a", "b", "c"], ["d"]] },
    { tipo: "divisor", texto: "some" },
  ]);
  assert.equal(b[0].tipo, "paragrafo");
  assert.equal(b[0].texto, "<b>oi</b>", "texto é guardado como texto (o front escapa)");
  assert.notEqual(b[1].id, "abcd", "id repetido ganha outro");
  assert.equal(b[1].feito, true);
  assert.deepEqual(b[2].linhas, [["a", "b", "c"], ["d", "", ""]]);
  assert.equal(b[3].texto, undefined);
  assert.throws(() => P.normalizarBlocos(Array(401).fill({ tipo: "paragrafo" })), /grande demais/);
  assert.throws(() => P.normalizarBlocos("x"), /inválido/);
});

test("datas no texto: com e sem hora; datas impossíveis e modelos (__/__/____) não entram", () => {
  const d = P.datas(P.normalizarBlocos([
    { tipo: "paragrafo", texto: "Visita em 15/12/2026 às 14h e retorno 20/12/26 9h30." },
    { tipo: "lista", texto: "Reunião 03/01/2027, 10:15 com @[Maria](municipe:1)" },
    { tipo: "paragrafo", texto: "Inválida 31/02/2026 e modelo __/__/____ às __h__" },
    { tipo: "tabela", linhas: [["Prazo"], ["05/01/2027"]] },
  ]));
  assert.deepEqual(d.map((x) => [x.data, x.hora]), [["2026-12-15", "14:00"], ["2026-12-20", "09:30"], ["2027-01-03", "10:15"], ["2027-01-05", null]]);
  assert.match(d[2].texto, /com Maria$/, "texto da agenda sai sem as marcações");
});

test("criar a partir de modelo, citar munícipe/demanda/documento: vínculos, nota no histórico, datas na agenda", () => {
  const mods = Object.keys(P.MODELOS);
  assert.deepEqual(mods.sort(), ["ata", "pauta", "pedidos", "visita"]);
  for (const m of mods) {
    const pg = P.criar({ modelo: m }, titular);
    assert.ok(JSON.parse(pg.blocos).length > 2, `modelo ${m} tem conteúdo`);
    assert.equal(db.prepare("SELECT COUNT(*) n FROM planner_datas WHERE pagina_id = ?").get(pg.id).n, 0, `modelo ${m} não cria data na agenda`);
  }
  const mid = municipe("Joaquina Citada");
  const dem = demanda();
  const doc = Number(db.prepare("INSERT INTO documentos (tipo, ano, assunto) VALUES ('indicacao', 2026, 'Poda')").run().lastInsertRowid);
  const pg = P.criar({ titulo: "Reunião", blocos: [
    { tipo: "paragrafo", texto: `Falamos com @[Joaquina Citada](municipe:${mid}) sobre @[${dem.protocolo}](demanda:${dem.id}) e @[Indicação](documento:${doc}).` },
    { tipo: "paragrafo", texto: "Volta em 22/12/2026 às 15h. Cita inexistente @[X](municipe:99999)" },
  ] }, titular);
  const v = P.paraApi(P.buscar(pg.id)).vinculos;
  assert.deepEqual(v.map((x) => x.tipo).sort(), ["demanda", "documento", "municipe"], "inexistente não vira vínculo");
  assert.equal(v.find((x) => x.tipo === "municipe").nome, "Joaquina Citada");
  assert.deepEqual(P.citadoEm("municipe", mid).map((x) => x.id), [pg.id], "aparece na ficha do munícipe");
  const notas = () => db.prepare("SELECT nota FROM historico WHERE demanda_id = ? AND tipo = 'nota'").all(dem.id).map((h) => h.nota);
  assert.deepEqual(notas(), ["Citada no Planner: Reunião"]);
  // salvar de novo não repete a nota
  P.editar(pg.id, { blocos: JSON.parse(P.buscar(pg.id).blocos) }, titular);
  assert.equal(notas().length, 1);

  const ev = C.eventos({ de: "2026-12-01", ate: "2026-12-31", planner: true });
  const item = ev.itens.find((e) => e.categoria === "planner");
  assert.ok(item, "data do planner vai para a agenda");
  assert.equal(item.pagina_id, pg.id);
  assert.match(item.inicio, /^2026-12-22T15:00/);
  assert.ok(!C.eventos({ de: "2026-12-01", ate: "2026-12-31", planner: false }).itens.some((e) => e.categoria === "planner"), "sem permissão do planner, não aparece");
  // página arquivada sai da agenda e das fichas
  P.editar(pg.id, { arquivada: true }, titular);
  assert.ok(!C.eventos({ de: "2026-12-01", ate: "2026-12-31", planner: true }).itens.some((e) => e.pagina_id === pg.id));
  assert.equal(P.citadoEm("municipe", mid).length, 0);
  assert.throws(() => P.editar(pg.id, { titulo: "x" }, titular), (e) => e.status === 409, "arquivada é só leitura");
  P.editar(pg.id, { arquivada: false }, titular);
  // tirar a citação do texto desfaz o vínculo
  P.editar(pg.id, { blocos: [{ tipo: "paragrafo", texto: "sem citações" }] }, titular);
  assert.equal(P.paraApi(P.buscar(pg.id)).vinculos.length, 0);
});

test("versão: edição simultânea dá 409 com o nome de quem salvou; sem versão, salva", () => {
  const pg = P.criar({ titulo: "Pauta" }, titular);
  const r1 = P.editar(pg.id, { titulo: "Pauta 1", versao: pg.versao }, assessor);
  assert.equal(r1.depois.versao, pg.versao + 1);
  assert.throws(() => P.editar(pg.id, { titulo: "Pauta 2", versao: pg.versao }, titular), (e) => e.status === 409 && /Caio salvou/.test(e.message));
  assert.equal(P.buscar(pg.id).titulo, "Pauta 1");
});

test("item de checklist vira demanda: protocolo no bloco, vínculo e nota de origem", () => {
  const pg = P.criar({ titulo: "Pedidos da visita", blocos: [{ id: "item1234", tipo: "checklist", texto: "Trocar lâmpada da Rua A" }, { id: "para5678", tipo: "paragrafo", texto: "x" }] }, titular);
  const dem = demanda();
  const r = P.ligarDemanda(pg.id, "item1234", dem.id, titular);
  const b = JSON.parse(r.blocos).find((x) => x.id === "item1234");
  assert.deepEqual(b.demanda, { id: dem.id, protocolo: dem.protocolo });
  assert.ok(P.paraApi(r).vinculos.some((v) => v.tipo === "demanda" && v.ref_id === dem.id));
  const notas = db.prepare("SELECT nota FROM historico WHERE demanda_id = ?").all(dem.id).map((h) => h.nota);
  assert.ok(notas.some((n) => /Criada a partir do Planner: Pedidos da visita/.test(n)), notas.join(" | "));
  assert.throws(() => P.ligarDemanda(pg.id, "para5678", dem.id, titular), (e) => e.status === 404, "só checklist");
  // o front reenviando o bloco com a demanda (versão salva) não perde o vínculo
  P.editar(pg.id, { blocos: JSON.parse(P.buscar(pg.id).blocos) }, titular);
  assert.equal(JSON.parse(P.buscar(pg.id).blocos)[0].demanda.protocolo, dem.protocolo);
});

test("LGPD: anonimizar munícipe tira o nome das páginas do Planner e o vínculo", () => {
  const mid = municipe("Zuleica Sigilosa");
  const pg = P.criar({ titulo: "Ata", blocos: [{ tipo: "paragrafo", texto: `Presente: @[Zuleica Sigilosa](municipe:${mid}).` }, { tipo: "tabela", linhas: [["Quem"], [`@[Zuleica Sigilosa](municipe:${mid})`]] }] }, titular);
  Mun.anonimizar(mid);
  const blocos = P.buscar(pg.id).blocos;
  assert.ok(!blocos.includes("Zuleica"), blocos);
  assert.match(blocos, /\[munícipe anonimizado\]/);
  assert.equal(P.citadoEm("municipe", mid).length, 0);
  assert.ok(P.buscar(pg.id).versao > pg.versao, "quem estiver editando recebe conflito em vez de regravar o nome");
});

test("busca, lista e exclusão; Word gerado a partir dos blocos", async (t) => {
  const pg = P.criar({ titulo: "Plano de visita ao Jardim Ipiranga", blocos: [
    { tipo: "titulo1", texto: "Roteiro" }, { tipo: "numerada", texto: "Praça" }, { tipo: "checklist", texto: "Fotografar", feito: true },
    { tipo: "tabela", linhas: [["Local", "Pedido"], ["Praça", "Iluminação"]] }, { tipo: "citacao", texto: "Levar ofício" }, { tipo: "divisor" },
  ] }, titular);
  assert.ok(P.listar({ busca: "ipiranga" }).some((x) => x.id === pg.id));
  assert.ok(P.listar({ busca: "fotografar" }).some((x) => x.id === pg.id), "busca no texto");
  assert.equal(P.listar({ busca: "ipiranga" })[0].checklist.feitos, 1);

  let python = true;
  try { require("node:child_process").execFileSync(require("../src/config").documento.python, ["-c", "import docx"], { stdio: "ignore" }); } catch { python = false; }
  if (!python) t.diagnostic("python-docx indisponível: geração do Word não testada");
  else {
    const r = await P.gerarArquivo(pg.id, titular);
    assert.ok(fs.existsSync(r.docx));
    const xml = require("node:child_process").execFileSync("unzip", ["-p", r.docx, "word/document.xml"]).toString();
    for (const t of ["Plano de visita ao Jardim Ipiranga", "Roteiro", "Fotografar", "Iluminação", "Levar ofício"]) assert.ok(xml.includes(t), `Word tem "${t}"`);
  }
  P.excluir(pg.id);
  assert.equal(P.buscar(pg.id), undefined);
});
