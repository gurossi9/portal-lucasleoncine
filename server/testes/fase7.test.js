"use strict";
/** Fase 7: mapa (camadas, bairros sem demanda recente, contornos), geocodificação com serviço falso e lideranças. */
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { ambienteTemporario } = require("./ambiente");

// ---- serviço de geocodificação falso (formato Nominatim) ----
const geo = { pedidos: [], falhar: false };
const falso = http.createServer((req, res) => {
  const q = new URL(req.url, "http://x").searchParams.get("q") || "";
  geo.pedidos.push(q);
  if (geo.falhar) { res.writeHead(503); return res.end(); }
  const r = /Rua Existente/.test(q) ? [{ lat: "-22.7400", lon: "-47.3300" }]
    : /Rua Longe/.test(q) ? [{ lat: "-23.5500", lon: "-46.6300" }] // São Paulo: fora de Americana
    : /Bairro Centro/.test(q) ? [{ lat: "-22.7390", lon: "-47.3310" }] : [];
  res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify(r));
});

let db, G, M, L, Mun, D;
const titular = { id: 1, nome: "Lucas", login: "lucas", perfil: "titular" };
const recepcao = { id: 2, nome: "Rita", login: "rita", perfil: "recepcao" };
const assessor = { id: 3, nome: "Caio", login: "caio", perfil: "assessor" };

let seq = 0;
function demanda(c = {}) {
  const protocolo = `LL-2026-${String(700 + ++seq).padStart(6, "0")}`;
  const id = db.prepare(`INSERT INTO demandas (protocolo, nome, whatsapp, bairro, logradouro, categoria, descricao, consentimento_em, etapa, latitude, longitude, geo_origem, criado_em, municipe_id)
    VALUES (:protocolo, 'Zuleica Privada', '5519977776666', :bairro, :logradouro, 'iluminacao', 'relato', datetime('now'), :etapa, :latitude, :longitude, :geo_origem, :criado_em, :municipe_id)`)
    .run({ protocolo, bairro: "Centro", logradouro: "", etapa: "em_analise", latitude: null, longitude: null, geo_origem: null, criado_em: new Date().toISOString(), municipe_id: null, ...c }).lastInsertRowid;
  return { id: Number(id), protocolo };
}

test.before(async () => {
  await new Promise((ok) => falso.listen(0, "127.0.0.1", ok));
  ambienteTemporario({ MAPA_GEOCODER_URL: `http://127.0.0.1:${falso.address().port}/search`, MAPA_GEOCODER_INTERVALO_MS: "0" });
  ({ db } = require("../src/db"));
  G = require("../src/mapa/geocodificador");
  M = require("../src/mapa/mapa");
  L = require("../src/liderancas");
  Mun = require("../src/municipes");
  D = require("../src/demandas");
  db.prepare("INSERT INTO usuarios (id, nome, login, senha_hash, perfil) VALUES (1,'Lucas','lucas','x','titular'), (2,'Rita','rita','x','recepcao'), (3,'Caio','caio','x','assessor')").run();
});
test.after(() => falso.close());

test("bairros: lista do formulário pré-carregada, sem duplicar por acento/maiúscula", () => {
  M.garantirBairros();
  const n = db.prepare("SELECT COUNT(*) n FROM bairros").get().n;
  assert.ok(n >= 219, `esperava os 219 bairros do formulário, veio ${n}`);
  demanda({ bairro: "CENTRO" });
  M.garantirBairros();
  assert.equal(db.prepare("SELECT COUNT(*) n FROM bairros").get().n, n, "mesmo nome com outra grafia não duplica");
});

test("geocodificação: só o endereço vai ao serviço, cache, não sobrescreve ponto marcado, descarta fora da cidade", async () => {
  const a = demanda({ logradouro: "Rua Existente, 10", bairro: "Centro" });
  const manual = demanda({ logradouro: "Rua Existente, 10", latitude: -22.75, longitude: -47.34, geo_origem: "manual" });
  const longe = demanda({ logradouro: "Rua Longe, 5" });
  const r = await G.processar(400);
  assert.ok(r.feitos >= 2 && !r.erro, JSON.stringify(r));
  const pa = db.prepare("SELECT latitude, longitude, geo_origem FROM demandas WHERE id = ?").get(a.id);
  assert.equal(pa.geo_origem, "geocodificado"); assert.equal(pa.latitude, -22.74);
  assert.equal(db.prepare("SELECT latitude FROM demandas WHERE id = ?").get(manual.id).latitude, -22.75, "ponto manual não muda");
  assert.equal(db.prepare("SELECT latitude FROM demandas WHERE id = ?").get(longe.id).latitude, null, "resultado fora de Americana é descartado");
  const vazou = geo.pedidos.filter((q) => /Zuleica|5519977776666|\brelato\b/.test(q));
  assert.deepEqual(vazou, [], "nome/telefone/relato nunca vão ao serviço");
  assert.ok(geo.pedidos.some((q) => /Rua Existente, 10, Centro, Americana, SP/.test(q)));
  // cache: a mesma consulta não vai de novo
  const antes = geo.pedidos.length;
  demanda({ logradouro: "Rua Existente, 10", bairro: "Centro" });
  await G.processar(400);
  assert.equal(geo.pedidos.filter((q) => /Rua Existente/.test(q)).length, geo.pedidos.slice(0, antes).filter((q) => /Rua Existente/.test(q)).length);
  assert.equal(G.pendentes().filter((p) => p.consulta.startsWith("Rua Longe")).length, 0, "não achado não fica pendente (tenta de novo em 30 dias)");
});

test("geocodificação: erro do serviço para a rodada e não grava cache", async () => {
  demanda({ logradouro: "Rua Nova Sem Cache, 1" });
  geo.falhar = true;
  const r = await G.processar(5);
  geo.falhar = false;
  assert.ok(r.erro);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM geocodificacao WHERE consulta LIKE 'Rua Nova Sem Cache%'").get().n, 0);
  assert.ok(G.pendentes().some((p) => p.consulta.startsWith("Rua Nova Sem Cache")));
});

test("demanda: endereço mudou e o ponto era aproximado → ponto sai para localizar de novo; ponto manual marca origem", () => {
  const a = demanda({ logradouro: "Rua Existente, 10", latitude: -22.74, longitude: -47.33, geo_origem: "geocodificado" });
  D.editarDemanda(a.id, { logradouro: "Rua Outra, 99" }, titular);
  assert.deepEqual({ ...db.prepare("SELECT latitude, geo_origem FROM demandas WHERE id = ?").get(a.id) }, { latitude: null, geo_origem: null });
  D.editarDemanda(a.id, { latitude: -22.741, longitude: -47.331 }, titular);
  assert.equal(db.prepare("SELECT geo_origem FROM demandas WHERE id = ?").get(a.id).geo_origem, "manual");
});

test("mapa: camadas por permissão e bairros sem demanda recente", () => {
  db.prepare("DELETE FROM demandas").run();
  demanda({ bairro: "Centro", latitude: -22.74, longitude: -47.33, etapa: "resolvido" });
  demanda({ bairro: "Centro", latitude: -22.741, longitude: -47.331 });
  demanda({ bairro: "São Vito", criado_em: new Date(Date.now() - 200 * 864e5).toISOString(), latitude: -22.72, longitude: -47.30 });
  db.prepare("INSERT INTO municipes (nome, bairro, latitude, longitude) VALUES ('Pessoa no mapa', 'Centro', -22.74, -47.33)").run();
  const t = M.dados(titular, {});
  const centro = t.bairros.find((b) => b.nome === "Centro"), vito = t.bairros.find((b) => b.nome === "São Vito");
  assert.equal(centro.total, 2); assert.equal(centro.resolvidas, 1); assert.equal(centro.sem_demanda_recente, false);
  assert.equal(vito.sem_demanda_recente, true, "última demanda há 200 dias (> 90)");
  assert.equal(M.dados(titular, { dias: 365 }).bairros.find((b) => b.nome === "São Vito").sem_demanda_recente, false);
  assert.ok(t.bairros.find((b) => b.nome === "Jardim Ipiranga")?.sem_demanda_recente, "bairro sem nenhuma demanda também aparece");
  assert.equal(centro.posicao_origem, "geocodificado", "Centro foi localizado pelo nome do bairro");
  assert.equal(vito.posicao_origem, "pontos", "sem contorno nem localização: centro dos pontos");
  assert.equal(M.dados(titular, { etapa: "abertas" }).demandas.length, 2);
  assert.equal(t.municipes.length, 1);
  const r = M.dados(recepcao, {});
  assert.equal(r.camadas.liderancas, false); assert.deepEqual(r.liderancas, []);
  const sem = M.dados({ id: 9, perfil: "nenhum" }, {});
  assert.deepEqual(sem.demandas, []); assert.equal(sem.bairros[0].total, null); assert.deepEqual(sem.municipes, []);
});

test("contornos: importa GeoJSON casando nomes sem acento; recusa coordenadas projetadas", () => {
  const quad = (x, y) => ({ type: "Polygon", coordinates: [[[x, y], [x + 0.01, y], [x + 0.01, y + 0.01], [x, y + 0.01], [x, y]]] });
  const r = M.importarBairros({ type: "FeatureCollection", features: [
    { type: "Feature", properties: { NOME: "SAO VITO" }, geometry: quad(-47.31, -22.73) },
    { type: "Feature", properties: { bairro: "Bairro Inventado do Teste" }, geometry: quad(-47.35, -22.75) },
    { type: "Feature", properties: { nome: "Ponto" }, geometry: { type: "Point", coordinates: [-47.3, -22.7] } },
  ] });
  assert.deepEqual([r.atualizados, r.novos, r.ignorados.length], [1, 1, 1]);
  const b = db.prepare("SELECT * FROM bairros WHERE nome = 'São Vito'").get();
  assert.ok(b.poligono); assert.equal(b.posicao_origem, "poligono"); assert.ok(Math.abs(b.latitude - -22.725) < 0.001);
  assert.equal(M.bairrosGeojson().features.length, 2);
  assert.throws(() => M.importarBairros({ type: "FeatureCollection", features: [{ type: "Feature", properties: { nome: "Centro" }, geometry: quad(268000, 7483000) }] }),
    (e) => e.status === 422 && /WGS84/.test(e.message));
  assert.equal(M.apagarPoligonos(), 2);
});

test("lideranças: a partir do munícipe, quem trouxe, contagens, exclusão e LGPD", () => {
  const m = Mun.criar({ nome: "Cida Moradora", telefone: "19988881111", endereco: "Rua A, 1", bairro: "São Vito" }, titular);
  const l = L.criar({ municipe_id: m.id, regioes: "São Vito, Jardim São Paulo" }, titular);
  assert.equal(l.nome, "Cida Moradora", "nome vem do munícipe");
  assert.equal(l.telefone, m.telefone);
  assert.deepEqual(JSON.parse(l.regioes), ["São Vito", "Jardim São Paulo"]);
  assert.throws(() => L.criar({ municipe_id: m.id }, titular), (e) => e.status === 409);

  const trazido = Mun.criar({ nome: "Pedro Vizinho", telefone: "19988882222", bairro: "São Vito", indicado_por_lideranca_id: l.id }, titular);
  const outro = Mun.criar({ nome: "Ana Amiga", telefone: "19988883333" }, titular);
  L.vincularMunicipe(outro.id, l.id);
  demanda({ municipe_id: trazido.id });
  demanda({ municipe_id: trazido.id, etapa: "resolvido" });
  let f = L.ficha(l.id);
  assert.equal(f.total_trazidos, 2); assert.equal(f.demandas, 2); assert.equal(f.demandas_abertas, 1);
  assert.equal(Mun.ficha(trazido.id).indicado_por.nome, "Cida Moradora");
  assert.equal(Mun.ficha(m.id).lideranca_id, l.id);
  assert.equal(L.listar({ bairro: "Jardim São Paulo" }).length, 1, "filtra pelas regiões de atuação");
  assert.throws(() => Mun.editar(outro.id, { indicado_por_lideranca_id: 99999 }, titular), (e) => e.status === 422);

  // no mapa, a liderança conta no bairro onde atua
  assert.ok(M.dados(assessor, {}).bairros.find((b) => b.nome === "Jardim São Paulo").liderancas >= 1);

  // LGPD: apagar os dados do munícipe apaga também os dados copiados para a liderança
  Mun.anonimizar(m.id);
  const anon = L.buscar(l.id);
  assert.equal(anon.nome, "Liderança anonimizada"); assert.equal(anon.telefone, null); assert.equal(anon.ativo, 0);

  const l2 = L.criar({ nome: "Pastor Elias", endereco: "Rua Existente, 10", bairro: "Centro" }, titular);
  L.vincularMunicipe(outro.id, l2.id);
  L.excluir(l2.id);
  assert.equal(Mun.buscar(outro.id).indicado_por_lideranca_id, null, "excluir a liderança só desfaz o vínculo");
});
