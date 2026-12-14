"use strict";
/** Fase 6: tela de início (indicadores, prioridades, feed por permissão) e resumo do dia com IA/sem IA. */
const test = require("node:test");
const assert = require("node:assert/strict");
const { ambienteTemporario } = require("./ambiente");

ambienteTemporario({ IA_PROVEDOR: "simulado" });
const { db } = require("../src/db");
const IA = require("../src/ia/provedor");
const C = require("../src/configuracoes");
const I = require("../src/inicio");

const dia = (n) => new Date(Date.now() + n * 864e5).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
const hoje = dia(0);
const titular = { id: 1, nome: "Lucas Leoncine", login: "lucas", perfil: "titular" };
const recepcao = { id: 2, nome: "Rita", login: "rita", perfil: "recepcao" };

let seq = 0;
function demanda(campos) {
  const c = { nome: "Maria Sigilosa", whatsapp: "5519988887777", bairro: "Centro", logradouro: "Rua Secreta, 99", categoria: "iluminacao",
    descricao: "Relato pessoal que não pode sair", etapa: "em_analise", prioridade: "media", prazo: null, titulo: "Poste apagado", ...campos };
  const protocolo = `LL-2026-${String(900 + ++seq).padStart(6, "0")}`;
  db.prepare(`INSERT INTO demandas (protocolo, nome, whatsapp, bairro, logradouro, categoria, descricao, consentimento_em, etapa, prioridade, prazo, titulo, resolvido_em, atualizado_em)
    VALUES (:protocolo,:nome,:whatsapp,:bairro,:logradouro,:categoria,:descricao, datetime('now'), :etapa, :prioridade, :prazo, :titulo, :resolvido_em, :atualizado_em)`)
    .run({ protocolo, resolvido_em: null, atualizado_em: new Date().toISOString(), ...c });
  return protocolo;
}

let P;
test.before(() => {
  db.prepare("INSERT INTO usuarios (id, nome, login, senha_hash, perfil) VALUES (1,'Lucas Leoncine','lucas','x','titular'), (2,'Rita','rita','x','recepcao')").run();
  P = {
    atrasada: demanda({ prazo: dia(-3), titulo: "Buraco na avenida" }),
    maisAtrasada: demanda({ prazo: dia(-10), titulo: "Árvore caída" }),
    venceHoje: demanda({ prazo: hoje, titulo: "Lixo acumulado" }),
    urgente: demanda({ prioridade: "urgente", titulo: "Fio solto" }),
    parada: demanda({ etapa: "aguardando", atualizado_em: new Date(Date.now() - 20 * 864e5).toISOString(), titulo: "Calçada quebrada" }),
    normal: demanda({ prazo: dia(5) }),
  };
  demanda({ etapa: "resolvido", prazo: dia(1), resolvido_em: new Date().toISOString() });               // no prazo
  demanda({ etapa: "resolvido", prazo: dia(-2), resolvido_em: new Date().toISOString() });              // fora do prazo
  db.prepare("INSERT INTO municipes (nome, telefone) VALUES ('Fulano', '5519911112222'), ('Beltrana', '5519933334444')").run();
  db.prepare("INSERT INTO municipes (nome, anonimizado_em) VALUES ('Anônimo', datetime('now'))").run();
  db.prepare("INSERT INTO compromissos (titulo, inicio, tipo, origem) VALUES ('Reunião na Saúde', ?, 'vereador', 'painel'), ('Sessão', ?, 'vereador', 'painel')")
    .run(`${hoje}T23:59`, `${hoje}T00:01`);
  db.prepare("INSERT INTO compromissos (titulo, inicio, tipo, origem, cancelado_em) VALUES ('Cancelado', ?, 'vereador', 'painel', datetime('now'))").run(`${hoje}T10:00`);
  db.prepare("INSERT INTO documentos (tipo, assunto, status, numero, ano, protocolado_em) VALUES ('requerimento', 'Iluminação do Centro', 'protocolado', 7, 2026, datetime('now'))").run();
  C.gravar("gabinete", { partido: "PARTIDO", legislatura: "2025–2028" });
});

test("indicadores e contadores do dia", () => {
  const d = I.dados(titular);
  assert.equal(d.saudacao.vereador, "Lucas Leoncine");
  assert.equal(d.saudacao.partido, "PARTIDO");
  assert.equal(d.saudacao.legislatura, "2025–2028");
  assert.equal(d.saudacao.usuario, "Lucas");
  assert.equal(d.indicadores.abertas, 6);
  assert.equal(d.indicadores.novas_semana, 6);
  assert.equal(d.indicadores.resolvidas_mes, 2);
  assert.equal(d.indicadores.pct_no_prazo, 50);
  assert.equal(d.indicadores.municipes, 2, "anonimizados não contam");
  assert.equal(d.indicadores.compromissos_hoje, 2, "cancelado não conta");
  assert.equal(d.indicadores.proximo_compromisso?.hora, "23:59");
  assert.deepEqual(d.contadores, { atrasadas: 2, aguardando: 1, vencem_hoje: 1, compromissos_hoje: 2 });
  assert.equal(d.na_camara.fonte, "documentos", "sem dados da Câmara importados, mostra as proposições do gabinete");
  assert.match(d.na_camara.itens[0].rotulo, /^Requerimento nº 7\/2026/);
});

test("casos prioritários: atrasadas primeiro (mais antiga antes), com dias de atraso", () => {
  const c = I.prioritarios();
  assert.deepEqual(c.slice(0, 3).map((x) => x.protocolo), [P.maisAtrasada, P.atrasada, P.venceHoje]);
  assert.equal(c[0].dias_atraso, 10);
  assert.equal(c[0].motivo, "10 dias de atraso");
  assert.equal(c[2].motivo, "vence hoje");
  assert.ok(c.some((x) => x.protocolo === P.urgente && x.motivo === "urgente"));
  assert.ok(c.some((x) => x.protocolo === P.parada && /esperando resposta há 20 dias/.test(x.motivo)));
  assert.ok(!c.some((x) => x.protocolo === P.normal), "demanda no prazo e sem urgência fica de fora");
});

test("feed respeita permissões e não leva dados pessoais", () => {
  const t = I.dados(titular), r = I.dados(recepcao);
  assert.ok(t.feed.some((i) => i.tipo === "proposicao"));
  assert.ok(!r.feed.some((i) => i.tipo === "proposicao" || i.tipo === "documento"), "recepção não vê documentos");
  assert.equal(r.na_camara, null);
  assert.equal(r.indicadores.municipes, 2, "recepção pode ver munícipes");
  const semMunicipes = I.dados({ id: 9, nome: "X", perfil: "inexistente" });
  assert.equal(semMunicipes.indicadores.municipes, null);
  assert.equal(semMunicipes.feed.length, 0);
  const texto = JSON.stringify(t.feed);
  assert.ok(!/Maria Sigilosa|5519988887777|Rua Secreta|Relato pessoal/.test(texto));
});

test("resumo do dia pela IA: só dados agregados, protocolos inventados descartados, guardado por dia", async () => {
  const original = IA.gerarTexto;
  let enviado = null, chamadas = 0;
  IA.gerarTexto = async (a) => {
    enviado = a.texto; chamadas++;
    return { texto: "Aqui está: " + JSON.stringify({ titulo: "Dois atrasos pedem atenção", paragrafo: "Comece pelos atrasos.",
      comece: [{ protocolo: P.atrasada, texto: "Cobrar a SOSU (3 dias de atraso)" }, { protocolo: "LL-2026-999999", texto: "inventado" }] }) };
  };
  try {
    const r = await I.resumoDoDia();
    assert.equal(r.origem, "ia");
    assert.equal(r.titulo, "Dois atrasos pedem atenção");
    assert.equal(r.comece[0].protocolo, P.atrasada);
    assert.ok(!r.comece.some((i) => i.protocolo === "LL-2026-999999"));
    assert.ok(r.comece.some((i) => i.protocolo === P.maisAtrasada), "casos que a IA esqueceu entram no fim");
    assert.ok(!/Maria Sigilosa|5519988887777|Rua Secreta|Relato pessoal|Fulano/.test(enviado), "nada pessoal vai para a IA");
    assert.match(enviado, /Iluminação/, "o assunto vai como o tipo da demanda");
    assert.ok(!/Buraco na avenida|Reunião na Saúde/.test(enviado), "títulos (que podem ter endereço ou nome) não vão");
    const de_novo = await I.resumoDoDia();
    assert.equal(de_novo.gerado_em, r.gerado_em, "mesmo dia: usa o guardado");
    const forcado = await I.resumoDoDia({ forcar: true });
    assert.equal(forcado.gerado_em, r.gerado_em, "Atualizar tem intervalo mínimo");
    assert.equal(chamadas, 1);
    C.gravar("resumo_dia", { ...r, gerado_em: new Date(Date.now() - 120e3).toISOString() });
    await I.resumoDoDia({ forcar: true });
    assert.equal(chamadas, 2, "depois do intervalo, Atualizar gera de novo");
  } finally { IA.gerarTexto = original; }
});

test("sem IA (ou resposta ruim): resumo automático com os números", async () => {
  const original = IA.gerarTexto;
  IA.gerarTexto = async () => ({ texto: "não sei responder" });
  try {
    C.gravar("resumo_dia", null);
    const r = await I.resumoDoDia();
    assert.equal(r.origem, "automatico");
    assert.ok(r.erro);
    assert.match(r.titulo, /^2 demandas atrasadas, 1 vence hoje e 2 compromissos hoje$/);
    assert.match(r.paragrafo, /6 demandas em aberto/);
    assert.equal(r.comece[0].protocolo, P.maisAtrasada);
    assert.match(r.comece[0].texto, /10 dias de atraso/);
  } finally { IA.gerarTexto = original; }
});

test("filtro de situação das demandas (atalhos do Início e cartões da tela de Demandas)", () => {
  const E = require("../src/estatisticas");
  const qtd = (situacao) => E.listar({ situacao, limite: 100 }).total;
  assert.equal(qtd("atrasadas"), 2);
  assert.equal(qtd("vencem_hoje"), 1);
  assert.equal(qtd("aguardando"), 1);
  assert.equal(qtd("urgentes"), 1);
  assert.equal(qtd("abertas"), 6);
});
