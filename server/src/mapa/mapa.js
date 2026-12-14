"use strict";
/**
 * Fase 7: dados do mapa do mandato.
 *   garantirBairros()        lista de bairros = a do formulário (public/config.js) + os que aparecem nos cadastros;
 *   dados(usuario, filtros)  camadas (demandas, munícipes, lideranças, emendas), bairros com resumo e "sem demanda recente";
 *   bairrosGeojson()         polígonos importados;
 *   importarBairros(geojson) importa o arquivo oficial de bairros (GeoJSON em graus, WGS84).
 * Cada camada só vai para quem tem permissão no módulo correspondente.
 */
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { db } = require("../db");
const config = require("../config");
const C = require("../configuracoes");
const { pode } = require("../permissoes");
const { CATEGORIAS, ETAPAS, nomeEtapa } = require("../catalogo");
const G = require("./geocodificador");
const EM = require("../emendas");

const erro = (status, msg, extra) => Object.assign(new Error(msg), { status }, extra);
const chave = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const ABERTAS = Object.keys(ETAPAS).filter((e) => ETAPAS[e].aberta);

/** Nomes de bairros do formulário público (a mesma lista que o cidadão vê). */
function bairrosDoFormulario() {
  try {
    const arquivo = path.join(config.pastas.publico, "config.js");
    const ctx = { window: {} };
    vm.runInNewContext(fs.readFileSync(arquivo, "utf8"), ctx, { timeout: 500 });
    return (ctx.window.PORTAL_CONFIG?.bairros || []).filter((b) => typeof b === "string");
  } catch { return []; }
}

function garantirBairros() {
  const existentes = new Set(db.prepare("SELECT nome FROM bairros").all().map((b) => chave(b.nome)));
  const novos = [...bairrosDoFormulario(),
    ...db.prepare("SELECT DISTINCT bairro b FROM demandas UNION SELECT DISTINCT bairro FROM municipes WHERE anonimizado_em IS NULL UNION SELECT DISTINCT bairro FROM liderancas").all().map((x) => x.b)]
    .map((b) => String(b || "").trim()).filter((b) => b.length >= 2 && b.length <= 80 && !/^outro$/i.test(b));
  const ins = db.prepare("INSERT OR IGNORE INTO bairros (nome) VALUES (?)");
  for (const b of novos) if (!existentes.has(chave(b))) { ins.run(b); existentes.add(chave(b)); }
}

const configMapa = () => ({ dias_sem_demanda: 90, ...C.ler("mapa", {}) });

function filtrosDemandas(q) {
  const where = ["1=1"], args = [];
  const data = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v || "");
  if (data(q.de)) { where.push("d.criado_em >= ?"); args.push(new Date(q.de + "T00:00:00-03:00").toISOString()); }
  if (data(q.ate)) { where.push("d.criado_em < ?"); args.push(new Date(Date.parse(q.ate + "T00:00:00-03:00") + 864e5).toISOString()); }
  if (/^\d+$/.test(q.tipo_id || "")) { where.push("d.tipo_id = ?"); args.push(Number(q.tipo_id)); }
  const etapas = String(q.etapa || "").split(",").filter((e) => ETAPAS[e] || e === "abertas");
  if (etapas.includes("abertas")) where.push(`d.etapa IN (${ABERTAS.map((e) => `'${e}'`).join(",")})`);
  else if (etapas.length) { where.push(`d.etapa IN (${etapas.map(() => "?").join(",")})`); args.push(...etapas); }
  return { sql: where.join(" AND "), args };
}

function dados(usuario, q = {}) {
  garantirBairros();
  const cfg = configMapa();
  const dias = Math.min(Math.max(parseInt(q.dias) || cfg.dias_sem_demanda, 7), 3650);
  const f = filtrosDemandas(q);
  const veDemandas = pode(usuario, "demandas", "ver"), veMunicipes = pode(usuario, "municipes", "ver"), veLiderancas = pode(usuario, "liderancas", "ver");
  const veEmendas = pode(usuario, "emendas", "ver");

  const demandas = veDemandas ? db.prepare(`SELECT d.protocolo, d.titulo, d.categoria, d.etapa, d.prioridade, d.bairro, d.latitude, d.longitude,
        d.geo_origem, d.criado_em, t.nome tipo
      FROM demandas d LEFT JOIN tipos_demanda t ON t.id = d.tipo_id WHERE ${f.sql}`).all(...f.args) : [];

  const municipes = veMunicipes ? db.prepare(`SELECT id, nome, bairro, latitude, longitude, geo_origem FROM municipes
      WHERE anonimizado_em IS NULL AND latitude IS NOT NULL`).all() : [];
  const liderancas = veLiderancas ? db.prepare(`SELECT l.id, l.nome, l.bairro, l.regioes, l.latitude, l.longitude,
      (SELECT COUNT(*) FROM municipes m WHERE m.indicado_por_lideranca_id = l.id) trazidos FROM liderancas l WHERE l.ativo = 1`).all() : [];

  const emendas = veEmendas ? db.prepare(`SELECT id, numero, ano, objeto, area, bairro, status, valor_indicado, valor_pago, latitude, longitude, geo_origem
      FROM emendas ORDER BY ano DESC, id DESC`).all() : [];

  // ---- bairros: resumo, posição e "sem demanda recente" ----
  const limiteRecente = new Date(Date.now() - dias * 864e5).toISOString();
  const porBairro = new Map();
  const doBairro = (nome) => {
    const k = chave(nome);
    if (!porBairro.has(k)) porBairro.set(k, { total: 0, resolvidas: 0, abertas: 0, ultima: null, liderancas: 0, pontos: [] });
    return porBairro.get(k);
  };
  // "sem demanda recente" olha TODAS as demandas (o período escolhido só filtra os pontos e os totais)
  for (const r of db.prepare("SELECT bairro, MAX(criado_em) ultima FROM demandas GROUP BY bairro").all()) {
    const b = doBairro(r.bairro);
    if (!b.ultima || r.ultima > b.ultima) b.ultima = r.ultima;
  }
  for (const d of demandas) {
    const b = doBairro(d.bairro);
    b.total++;
    if (d.etapa === "resolvido") b.resolvidas++;
    if (ABERTAS.includes(d.etapa)) b.abertas++;
    if (d.latitude != null) b.pontos.push([d.latitude, d.longitude]);
  }
  for (const l of db.prepare("SELECT bairro, regioes FROM liderancas WHERE ativo = 1").all()) {
    const nomes = new Set([l.bairro, ...JSON.parse(l.regioes || "[]")].filter(Boolean).map(chave));
    for (const k of nomes) { if (!porBairro.has(k)) doBairro(k); porBairro.get(k).liderancas++; }
  }
  for (const e of emendas) {
    if (!String(e.bairro || "").trim()) continue;
    const b = doBairro(e.bairro);
    b.emendas = (b.emendas || 0) + 1; b.emendas_valor = (b.emendas_valor || 0) + e.valor_indicado;
  }
  if (!veDemandas) for (const b of porBairro.values()) Object.assign(b, { total: null, resolvidas: null, abertas: null, pontos: [] });

  const bairros = db.prepare("SELECT id, nome, latitude, longitude, posicao_origem, poligono IS NOT NULL tem_poligono FROM bairros ORDER BY nome COLLATE NOCASE").all()
    .map((b) => {
      const r = porBairro.get(chave(b.nome)) || (veDemandas ? { total: 0, resolvidas: 0, abertas: 0 } : { total: null, resolvidas: null, abertas: null });
      r.pontos ||= []; r.liderancas ||= 0;
      let lat = b.latitude, lng = b.longitude, origem = b.posicao_origem;
      if (lat == null && r.pontos.length) { // centro dos pontos das demandas do bairro
        lat = r.pontos.reduce((s, p) => s + p[0], 0) / r.pontos.length; lng = r.pontos.reduce((s, p) => s + p[1], 0) / r.pontos.length; origem = "pontos";
      }
      return { id: b.id, nome: b.nome, latitude: lat, longitude: lng, posicao_origem: origem, tem_poligono: !!b.tem_poligono,
        total: r.total, resolvidas: r.resolvidas, abertas: r.abertas, liderancas: veLiderancas ? r.liderancas : null,
        emendas: veEmendas ? r.emendas || 0 : null, emendas_valor: veEmendas ? (r.emendas_valor || 0) / 100 : null,
        ultima_demanda: veDemandas ? r.ultima : null, sem_demanda_recente: veDemandas ? !r.ultima || r.ultima < limiteRecente : null };
    });

  const ponto = (x) => x.latitude != null;
  return {
    dias_sem_demanda: dias,
    centro: [-22.7377, -47.3311],
    tiles: { url: config.mapa.painelTiles, credito: config.mapa.painelCredito },
    camadas: { demandas: veDemandas, municipes: veMunicipes, liderancas: veLiderancas, emendas: veEmendas },
    demandas: demandas.filter(ponto).map((d) => ({ protocolo: d.protocolo, titulo: d.titulo || CATEGORIAS[d.categoria]?.nome, tipo: d.tipo || CATEGORIAS[d.categoria]?.nome,
      etapa: d.etapa, etapa_nome: nomeEtapa(d.etapa), prioridade: d.prioridade, bairro: d.bairro, criado_em: d.criado_em,
      lat: d.latitude, lng: d.longitude, aproximado: d.geo_origem === "geocodificado" })),
    demandas_sem_ponto: demandas.filter((d) => !ponto(d)).length,
    municipes: municipes.map((m) => ({ id: m.id, nome: m.nome, bairro: m.bairro, lat: m.latitude, lng: m.longitude, aproximado: m.geo_origem === "geocodificado" })),
    liderancas: liderancas.filter(ponto).map((l) => ({ id: l.id, nome: l.nome, bairro: l.bairro, regioes: JSON.parse(l.regioes || "[]"), trazidos: l.trazidos, lat: l.latitude, lng: l.longitude })),
    emendas: emendas.filter(ponto).map((e) => ({ id: e.id, rotulo: e.numero ? `Emenda nº ${e.numero}/${e.ano}` : `Emenda de ${e.ano}`, objeto: e.objeto,
      area: e.area, area_nome: EM.AREAS[e.area] || e.area, bairro: e.bairro, status: e.status, status_nome: EM.STATUS[e.status]?.nome || e.status,
      valor: e.valor_indicado / 100, pago: e.valor_pago / 100, lat: e.latitude, lng: e.longitude, aproximado: e.geo_origem === "geocodificado" })),
    emendas_sem_ponto: emendas.filter((e) => !ponto(e)).length,
    bairros,
    geocodificacao: (() => { const p = G.pendentes(300); const b = p.filter((x) => x.tabela === "bairros").length;
      return { ligada: !!config.mapa.geocodificar, pendentes: p.length, enderecos: p.length - b, bairros: b }; })(),
  };
}

function bairrosGeojson() {
  return {
    type: "FeatureCollection",
    features: db.prepare("SELECT id, nome, poligono FROM bairros WHERE poligono IS NOT NULL").all()
      .map((b) => ({ type: "Feature", properties: { id: b.id, nome: b.nome }, geometry: JSON.parse(b.poligono) })),
  };
}

let municipioCache = null;
function municipioGeojson() {
  if (!municipioCache) municipioCache = JSON.parse(fs.readFileSync(path.join(__dirname, "../../dados-base/americana-ibge.geojson"), "utf8"));
  return municipioCache;
}

/** Centro aproximado (média dos vértices do maior anel). */
function centroDe(geom) {
  const aneis = geom.type === "Polygon" ? [geom.coordinates[0]] : geom.coordinates.map((p) => p[0]);
  const anel = aneis.sort((a, b) => b.length - a.length)[0];
  const n = anel.length - (anel.length > 1 && anel[0][0] === anel.at(-1)[0] && anel[0][1] === anel.at(-1)[1] ? 1 : 0);
  let x = 0, y = 0;
  for (let i = 0; i < n; i++) { x += anel[i][0]; y += anel[i][1]; }
  return { latitude: y / n, longitude: x / n };
}

const PROPRIEDADES_NOME = ["nome", "NOME", "Nome", "bairro", "BAIRRO", "Bairro", "name", "NAME", "nm_bairro", "NM_BAIRRO", "NOME_BAIRR", "loteamento", "LOTEAMENTO"];

/** Importa polígonos de bairros. Casa pelo nome (sem acento/maiúsculas); nomes novos viram bairros novos. */
function importarBairros(geojson, { criarNovos = true } = {}) {
  const feats = geojson?.type === "FeatureCollection" ? geojson.features : geojson?.type === "Feature" ? [geojson] : null;
  if (!Array.isArray(feats) || !feats.length) throw erro(422, "Arquivo inválido: envie um GeoJSON (FeatureCollection) com os polígonos dos bairros.");
  garantirBairros();
  const porChave = new Map(db.prepare("SELECT id, nome FROM bairros").all().map((b) => [chave(b.nome), b]));
  const res = { atualizados: 0, novos: 0, ignorados: [] };
  const upd = db.prepare(`UPDATE bairros SET poligono = ?, latitude = ?, longitude = ?, posicao_origem = 'poligono',
                          atualizado_em = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`);
  const ins = db.prepare("INSERT INTO bairros (nome, poligono, latitude, longitude, posicao_origem) VALUES (?,?,?,?, 'poligono')");
  for (const f of feats) {
    const props = f?.properties || {};
    const nome = String(PROPRIEDADES_NOME.map((k) => props[k]).find((v) => v != null && String(v).trim()) || "").trim().slice(0, 80);
    const g = f?.geometry;
    if (!nome) { res.ignorados.push("(sem nome)"); continue; }
    if (!g || !["Polygon", "MultiPolygon"].includes(g.type)) { res.ignorados.push(`${nome} (não é polígono)`); continue; }
    const c = centroDe(g);
    if (!G.dentro(c.latitude, c.longitude)) {
      throw erro(422, `O bairro "${nome}" ficou fora de Americana. O arquivo precisa estar em latitude/longitude (WGS84, EPSG:4326); converta antes de importar (ex.: no QGIS, "Exportar → GeoJSON" com SRC EPSG:4326).`);
    }
    const geom = JSON.stringify({ type: g.type, coordinates: g.coordinates });
    const existente = porChave.get(chave(nome));
    if (existente) { upd.run(geom, c.latitude, c.longitude, existente.id); res.atualizados++; }
    else if (criarNovos) { const id = ins.run(nome, geom, c.latitude, c.longitude).lastInsertRowid; porChave.set(chave(nome), { id, nome }); res.novos++; }
    else res.ignorados.push(nome);
  }
  return res;
}

function apagarPoligonos() {
  return db.prepare("UPDATE bairros SET poligono = NULL, latitude = NULL, longitude = NULL, posicao_origem = NULL WHERE poligono IS NOT NULL").run().changes;
}

module.exports = { garantirBairros, bairrosDoFormulario, dados, bairrosGeojson, municipioGeojson, importarBairros, apagarPoligonos, configMapa, chave, centroDe };
