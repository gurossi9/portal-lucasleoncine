"use strict";
/** Fase 10: emendas (valores, regras, histórico, totais, mapa) e prestação de contas (períodos, indicadores, página pública sem dado pessoal). */
const test = require("node:test");
const assert = require("node:assert/strict");
const { ambienteTemporario } = require("./ambiente");
ambienteTemporario({ MANDATO_INICIO: "2025-01-01", CAMARA_FONTE: "manual", MAPA_GEOCODIFICAR: "0" });
const { servidor } = require("../src/index");
const { db } = require("../src/db");
const A = require("../src/auth");
const E = require("../src/emendas");
const P = require("../src/prestacao");
const M = require("../src/mapa/mapa");
const U = require("../src/usuarios");

let base, cookie;
const titular = { id: 1, nome: "Lucas", perfil: "titular" };
const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
const ano = Number(hoje.slice(0, 4));
const diasAtras = (d) => new Date(Date.now() - d * 864e5).toISOString();

let seq = 0;
function demanda({ bairro = "Centro", criada = 10, resolvida = null, demo = 0, municipe = null, whatsapp = "5519977776666" } = {}) {
  const protocolo = `LL-${ano}-${String(900 + ++seq).padStart(6, "0")}`;
  db.prepare(`INSERT INTO demandas (protocolo, nome, whatsapp, bairro, logradouro, categoria, descricao, consentimento_em, etapa, criado_em, resolvido_em, demo, municipe_id, titulo, latitude, longitude)
    VALUES (?, 'Maria Sigilosa', ?, ?, 'Rua Secreta, 123', 'iluminacao', 'relato pessoal', datetime('now'), ?, ?, ?, ?, ?, 'Título com nome da Maria Sigilosa', -22.74, -47.33)`)
    .run(protocolo, whatsapp, bairro, resolvida != null ? "resolvido" : "em_analise", diasAtras(criada), resolvida != null ? diasAtras(resolvida) : null, demo, municipe);
}

test.before(async () => {
  db.prepare("INSERT INTO usuarios (id, nome, login, senha_hash, perfil, deve_trocar_senha, totp_ativo) VALUES (1,'Lucas','lucas',?,'titular',0,1)").run(A.hashSenha("senha-muito-boa-123"));
  cookie = "sessao=" + A.criarSessao(1, {}).token;
  await new Promise((ok) => servidor.listen(0, "127.0.0.1", ok));
  base = `http://127.0.0.1:${servidor.address().port}`;
});
test.after(() => servidor.close());

test("valores em reais → centavos (formatos brasileiros e números)", () => {
  assert.equal(E.centavos("R$ 150.000,50"), 15000050);
  assert.equal(E.centavos("150000,5"), 15000050);
  assert.equal(E.centavos("1.250"), 125000);
  assert.equal(E.centavos("1250.75"), 125075);
  assert.equal(E.centavos(99.99), 9999);
  assert.equal(E.centavos(""), 0);
  assert.throws(() => E.centavos("abc"), /inválido/);
  assert.throws(() => E.centavos(-5), /inválido/);
});

test("emenda: validação, número único por ano, histórico de status e data de entrega", () => {
  assert.throws(() => E.criar({ ano, objeto: "abc" }, titular), /objeto/);
  assert.throws(() => E.criar({ ano, objeto: "Reforma da praça", valor_indicado: 100, valor_empenhado: 200 }, titular), /empenhado/);
  assert.throws(() => E.criar({ ano, objeto: "Reforma da praça", status: "inventado" }, titular), /Status/);
  const e = E.criar({ ano, numero: "12", objeto: "Reforma da praça central", valor_indicado: "100.000,00", bairro: "Centro" }, titular);
  assert.equal(e.status, "indicada");
  assert.throws(() => E.criar({ ano, numero: "12", objeto: "Outra emenda qualquer" }, titular), (x) => x.status === 409);
  E.criar({ ano: ano - 1, numero: "12", objeto: "Mesmo número, outro ano" }, titular); // ok

  assert.throws(() => E.editar(e.id, { valor_pago: 150000 }, titular), /pago/);
  const { depois } = E.editar(e.id, { status: "entregue", valor_empenhado: 100000, valor_pago: 100000, entregue_em: "2026-02-30x" }, titular);
  assert.equal(depois.status, "entregue");
  assert.match(depois.entregue_em, /^\d{4}-\d{2}-\d{2}$/, "data inválida vira hoje");
  const api = E.paraApi(depois, { completo: true });
  assert.equal(api.valor_pago, 100000);
  assert.equal(api.pct_pago, 100);
  assert.deepEqual(api.historico.map((h) => h.status), ["entregue", "indicada"]);
  // voltar de entregue limpa a data de entrega
  assert.equal(E.editar(e.id, { status: "paga" }, titular).depois.entregue_em, null);
  E.editar(e.id, { status: "entregue", entregue_em: `${ano}-01-15` }, titular);
  assert.equal(E.buscar(e.id).entregue_em, `${ano}-01-15`);
});

test("totais dos cards e filtros", () => {
  db.exec("DELETE FROM emendas");
  E.criar({ ano, objeto: "Equipamentos para a UBS", area: "saude", valor_indicado: 200000, valor_empenhado: 200000, valor_pago: 50000, status: "paga", bairro: "São Vito" }, titular);
  E.criar({ ano, objeto: "Quadra da escola", area: "educacao", valor_indicado: 100000, valor_empenhado: 100000, valor_pago: 100000, status: "entregue", bairro: "centro" }, titular);
  E.criar({ ano, objeto: "Praça do bairro", valor_indicado: 100000, bairro: "Centro" }, titular);
  E.criar({ ano: ano - 1, objeto: "Emenda antiga", valor_indicado: 50000, bairro: "Jardim Ipiranga" }, titular);
  const t = E.totais({ ano: String(ano) });
  assert.deepEqual(t, { quantidade: 3, destinado: 400000, empenhado: 300000, pago: 150000, pct_pago: 37.5, entregues: 1, bairros: 2 });
  assert.equal(E.listar({ status: "entregue" }).itens.length, 1);
  assert.equal(E.listar({ area: "saude" }).itens[0].objeto, "Equipamentos para a UBS");
  assert.equal(E.listar({ busca: "quadra" }).itens.length, 1);
  assert.deepEqual(E.listar().anos, [ano, ano - 1]);
  assert.match(E.csv({}), /Número;Ano;Objeto/);
});

test("mapa: camada de emendas e emendas por bairro só para quem pode ver emendas", () => {
  db.prepare("UPDATE emendas SET latitude = -22.74, longitude = -47.33, geo_origem = 'manual' WHERE objeto = 'Quadra da escola'").run();
  const d = M.dados(U.buscar(1) || { id: 1, perfil: "titular" });
  assert.equal(d.camadas.emendas, true);
  assert.equal(d.emendas.length, 1);
  assert.equal(d.emendas[0].status, "entregue");
  assert.equal(d.emendas_sem_ponto, 3);
  const centro = d.bairros.find((b) => b.nome.toLowerCase() === "centro");
  assert.equal(centro.emendas, 2);
  assert.equal(centro.emendas_valor, 200000);
  const recepcao = M.dados({ id: 99, perfil: "recepcao" });
  assert.equal(recepcao.camadas.emendas, false);
  assert.equal(recepcao.emendas.length, 0);
});

test("períodos: 30d, 90d, ano, mandato e datas livres (com validação)", () => {
  assert.equal(P.periodo({ periodo: "30d" }).ate, hoje);
  assert.equal(P.periodo({ periodo: "ano" }).de, `${ano}-01-01`);
  assert.equal(P.periodo({ periodo: "mandato" }).de, "2025-01-01");
  assert.equal(P.periodo({ periodo: "qualquer" }).tipo, "ano");
  const l = P.periodo({ periodo: "livre", de: "2026-02-01", ate: "2026-03-31" });
  assert.equal(l.ini, "2026-02-01T03:00:00.000Z");
  assert.equal(l.fim, "2026-04-01T03:00:00.000Z");
  assert.throws(() => P.periodo({ periodo: "livre", de: "2026-05-01", ate: "2026-03-01" }), /depois/);
  assert.throws(() => P.periodo({ periodo: "livre", de: "2026-05-01" }), /datas/);
  assert.deepEqual(P.meses("2025-11-10", "2026-02-01"), ["2025-11", "2025-12", "2026-01", "2026-02"]);
});

test("indicadores: resolvidas (com %), registradas, munícipes, bairros, tempo médio, compromissos; demo fica de fora", () => {
  demanda({ criada: 20, resolvida: 10, bairro: "Centro", whatsapp: "5519900000001" });   // 10 dias para resolver
  demanda({ criada: 15, resolvida: 5, bairro: "Centro", whatsapp: "5519900000001" });    // mesma pessoa
  demanda({ criada: 5, bairro: "São Vito", whatsapp: "5519900000002" });
  demanda({ criada: 3, bairro: "Jardim Ipiranga", whatsapp: "5519900000003" });
  demanda({ criada: 200, resolvida: 8, bairro: "Cariobinha", whatsapp: "5519900000004" }); // registrada fora, resolvida dentro
  demanda({ criada: 2, bairro: "Centro", demo: 1, whatsapp: "5519900000009" });          // demonstração: não conta
  const local = (d) => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }).format(new Date(Date.now() - d * 864e5)).replace(" ", "T");
  db.prepare("INSERT INTO compromissos (titulo, inicio, tipo) VALUES ('Visita', ?, 'vereador'), ('Reunião', ?, 'equipe'), ('Futuro', ?, 'equipe')").run(local(3), local(4), local(-3));
  db.prepare("INSERT INTO compromissos (titulo, inicio, cancelado_em) VALUES ('Cancelado', ?, datetime('now'))").run(local(2));

  const r = P.relatorio({ periodo: "30d" });
  const i = r.indicadores;
  assert.equal(i.registradas, 4);
  assert.equal(i.resolvidas, 3, "resolvidas no período, mesmo as registradas antes");
  assert.equal(i.pct_resolvidas, 50, "2 das 4 registradas no período já resolvidas");
  assert.equal(i.municipes_atendidos, 3);
  assert.equal(i.bairros_alcancados, 3);
  assert.equal(i.tempo_medio_dias, Math.round(((10 + 10 + 192) / 3) * 10) / 10);
  assert.equal(i.compromissos, 2, "passados e não cancelados");
  assert.equal(i.compromissos_vereador, 1);
  assert.equal(i.emendas, 3, "emendas do ano do período");
  const soma = r.mensal.reduce((s, m) => ({ reg: s.reg + m.registradas, res: s.res + m.resolvidas }), { reg: 0, res: 0 });
  assert.deepEqual(soma, { reg: 4, res: 3 });
  assert.equal(r.bairros.find((b) => b.nome === "Centro").demandas, 2);
  assert.equal(P.relatorio({ periodo: "ano" }).indicadores.registradas >= 4, true);
});

test("proposições: situação oficial da Câmara; homenagens fora dos destaques públicos", () => {
  const ins = db.prepare(`INSERT INTO proposicoes_camara (chave, tipo, numero, ano, data, ementa, situacao, situacao_texto, fonte)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'x', 'csv')`);
  ins.run("a", "Projeto de Lei", "7", ano, hoje, "Institui a semana da coleta seletiva", "aprovado");
  ins.run("b", "Moção", "3", ano, hoje, "Moção de aplauso a Fulano de Tal", "aprovado");
  ins.run("c", "Indicação", "99", ano, hoje, "Tapa-buraco na rua", "encaminhado");
  const painel = P.relatorio({ periodo: "30d" });
  assert.equal(painel.indicadores.proposicoes, 3);
  assert.equal(painel.indicadores.proposicoes_aprovadas, 2);
  assert.equal(painel.proposicoes.destaques.length, 2);
  const pub = P.relatorio({ periodo: "30d" }, { publico: true });
  assert.deepEqual(pub.proposicoes.destaques.map((p) => p.rotulo), [`Projeto de Lei nº 7/${ano}`]);
});

test("página pública: só depois de publicada, sem dado pessoal, bairro com < 3 demandas sem número", async () => {
  let r = await fetch(`${base}/api/prestacao?periodo=30d`);
  assert.equal(r.status, 404);
  // publicar exige sessão e permissão
  r = await fetch(`${base}/api/painel/prestacao/publicacao`, { method: "PUT", headers: { "Content-Type": "application/json", Origin: base }, body: '{"ativa":true}' });
  assert.equal(r.status, 401);
  r = await fetch(`${base}/api/painel/prestacao/publicacao`, { method: "PUT", headers: { Cookie: cookie, "Content-Type": "application/json", Origin: base }, body: '{"ativa":true}' });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).ativa, true);

  r = await fetch(`${base}/api/prestacao?periodo=30d`);
  assert.equal(r.status, 200);
  const texto = await r.text();
  for (const proibido of ["Maria Sigilosa", "Rua Secreta", "55199000000", "relato pessoal", "Título com nome", "Fulano de Tal", "protocolo", "LL-"])
    assert.ok(!texto.includes(proibido), `não pode aparecer: ${proibido}`);
  const d = JSON.parse(texto);
  assert.equal(d.indicadores.registradas, 4);
  assert.equal(d.periodos.livre, undefined);
  const sv = d.bairros.find((b) => b.nome === "São Vito");
  assert.equal(sv.demandas, null);
  assert.equal(sv.poucas, true);

  // contorno do município é público
  r = await fetch(`${base}/api/municipio.geojson`);
  assert.equal(r.status, 200);

  // painel: indicadores com o estado da publicação
  r = await fetch(`${base}/api/painel/prestacao?periodo=livre&de=2026-05-01&ate=2026-03-01`, { headers: { Cookie: cookie } });
  assert.equal(r.status, 422);
  r = await fetch(`${base}/api/painel/prestacao?periodo=mandato`, { headers: { Cookie: cookie } });
  const p = await r.json();
  assert.equal(p.publicacao.ativa, true);
  assert.match(p.publicacao.url, /\/prestacao\.html$/);

  // tirar do ar: a página pública some na hora (cache limpo)
  await fetch(`${base}/api/painel/prestacao/publicacao`, { method: "PUT", headers: { Cookie: cookie, "Content-Type": "application/json", Origin: base }, body: '{"ativa":false}' });
  r = await fetch(`${base}/api/prestacao?periodo=30d`);
  assert.equal(r.status, 404);
});

test("rotas de emendas: criar, editar com auditoria e excluir", async () => {
  const h = { Cookie: cookie, "Content-Type": "application/json", Origin: base };
  let r = await fetch(`${base}/api/painel/emendas`, { method: "POST", headers: h, body: JSON.stringify({ ano, numero: "77", objeto: "Iluminação da pista", valor_indicado: "50.000,00" }) });
  assert.equal(r.status, 201);
  const e = await r.json();
  assert.equal(e.valor_indicado, 50000);
  r = await fetch(`${base}/api/painel/emendas/${e.id}`, { method: "PATCH", headers: h, body: JSON.stringify({ status: "aprovada", nota: "Aprovada na LOA" }) });
  assert.equal((await r.json()).historico[0].nota, "Aprovada na LOA");
  assert.ok(db.prepare("SELECT 1 FROM auditoria WHERE acao = 'emendas.editar' AND registro_id = ?").get(String(e.id)));
  r = await fetch(`${base}/api/painel/emendas.csv`, { headers: { Cookie: cookie } });
  assert.match(await r.text(), /Iluminação da pista/);
  r = await fetch(`${base}/api/painel/emendas/${e.id}`, { method: "DELETE", headers: h });
  assert.equal(r.status, 200);
  assert.equal(E.buscar(e.id), undefined);
});
