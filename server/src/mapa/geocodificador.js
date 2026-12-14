"use strict";
/**
 * Geocodificação de endereços (Nominatim/OpenStreetMap por padrão; MAPA_GEOCODER_URL troca o serviço).
 *
 * Regras:
 *  - vai para o serviço SÓ o endereço (rua, número, bairro, cidade). Nunca nome, telefone ou relato;
 *  - cada consulta fica em cache (tabela geocodificacao), achada ou não — não repetimos o mesmo pedido;
 *    endereço não encontrado pode ser tentado de novo depois de 30 dias;
 *  - no máximo 1 pedido por segundo (política de uso do Nominatim), em lotes pequenos, em segundo plano;
 *  - resultado fora da caixa de Americana é descartado;
 *  - só preenche ponto vazio: ponto marcado pelo cidadão ou pela equipe nunca é sobrescrito.
 * Desligue com MAPA_GEOCODIFICAR=0.
 */
const { db } = require("../db");
const config = require("../config");

const CAIXA = { latMin: -22.86, latMax: -22.62, lonMin: -47.45, lonMax: -47.17 };
const dentro = (lat, lon) => lat >= CAIXA.latMin && lat <= CAIXA.latMax && lon >= CAIXA.lonMin && lon <= CAIXA.lonMax;
const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));
const cidade = () => `${config.vereador.cidade}, ${config.vereador.uf}, Brasil`;

const consultaDe = (endereco, bairro) => [endereco, bairro].map((s) => String(s || "").replace(/\s+/g, " ").trim()).filter(Boolean).join(", ");

let ultimoPedido = 0;
/** Consulta o serviço (respeitando 1 pedido/s). Devolve {latitude, longitude} ou null. Erro de rede lança. */
async function consultarServico(consulta) {
  const pausa = config.mapa.intervaloMs - (Date.now() - ultimoPedido);
  if (pausa > 0) await espera(pausa);
  ultimoPedido = Date.now();
  const q = new URLSearchParams({ q: `${consulta}, ${cidade()}`, format: "jsonv2", limit: "1", countrycodes: "br",
    viewbox: `${CAIXA.lonMin},${CAIXA.latMax},${CAIXA.lonMax},${CAIXA.latMin}`, bounded: "1" });
  const r = await fetch(`${config.mapa.geocoder}?${q}`, {
    headers: { "User-Agent": `PortalDemandas-GabineteLucasLeoncine/1.0 (${config.mapa.contato})`, "Accept-Language": "pt-BR" },
    signal: AbortSignal.timeout(12000),
  });
  if (!r.ok) throw new Error(`geocodificador ${r.status}`);
  const lista = await r.json();
  const p = Array.isArray(lista) ? lista[0] : null;
  if (!p) return null;
  const latitude = Number(p.lat), longitude = Number(p.lon);
  return Number.isFinite(latitude) && Number.isFinite(longitude) && dentro(latitude, longitude) ? { latitude, longitude } : null;
}

/** Com cache. `undefined` = ainda não dá para saber (erro de rede); `null` = não encontrado. */
async function geocodificar(consulta) {
  const c = String(consulta || "").slice(0, 300);
  if (c.length < 4) return null;
  const cache = db.prepare("SELECT * FROM geocodificacao WHERE consulta = ?").get(c);
  if (cache && (cache.encontrado || Date.parse(cache.tentado_em) > Date.now() - 30 * 864e5))
    return cache.encontrado ? { latitude: cache.latitude, longitude: cache.longitude } : null;
  const r = await consultarServico(c);
  db.prepare(`INSERT INTO geocodificacao (consulta, latitude, longitude, encontrado) VALUES (?,?,?,?)
              ON CONFLICT(consulta) DO UPDATE SET latitude = excluded.latitude, longitude = excluded.longitude,
              encontrado = excluded.encontrado, tentado_em = strftime('%Y-%m-%dT%H:%M:%fZ','now')`)
    .run(c, r?.latitude ?? null, r?.longitude ?? null, r ? 1 : 0);
  return r;
}

/** Já tentou e não achou (recentemente)? Então não está "pendente". */
function jaTentado(consulta) {
  const r = db.prepare("SELECT encontrado, tentado_em FROM geocodificacao WHERE consulta = ?").get(consulta);
  return !!r && (r.encontrado || Date.parse(r.tentado_em) > Date.now() - 30 * 864e5);
}

/** O que ainda precisa de ponto no mapa: [{ tabela, id, consulta }]. */
function pendentes(limite = 500) {
  const itens = [];
  for (const d of db.prepare(`SELECT id, logradouro, bairro FROM demandas WHERE latitude IS NULL AND trim(coalesce(logradouro,'')) <> ''
      ORDER BY id DESC LIMIT ?`).all(limite)) itens.push({ tabela: "demandas", id: d.id, consulta: consultaDe(d.logradouro, d.bairro) });
  for (const m of db.prepare(`SELECT id, endereco, bairro FROM municipes WHERE latitude IS NULL AND anonimizado_em IS NULL
      AND trim(coalesce(endereco,'')) <> '' ORDER BY id DESC LIMIT ?`).all(limite)) itens.push({ tabela: "municipes", id: m.id, consulta: consultaDe(m.endereco, m.bairro) });
  for (const l of db.prepare(`SELECT id, endereco, bairro FROM liderancas WHERE latitude IS NULL AND ativo = 1
      AND trim(coalesce(endereco,'')) <> '' ORDER BY id DESC LIMIT ?`).all(limite)) itens.push({ tabela: "liderancas", id: l.id, consulta: consultaDe(l.endereco, l.bairro) });
  for (const e of db.prepare(`SELECT id, endereco, bairro FROM emendas WHERE latitude IS NULL
      AND trim(coalesce(endereco,'')) <> '' ORDER BY id DESC LIMIT ?`).all(limite)) itens.push({ tabela: "emendas", id: e.id, consulta: consultaDe(e.endereco, e.bairro) });
  // bairros sem polígono e sem posição: procura pelo nome do bairro
  for (const b of db.prepare("SELECT id, nome FROM bairros WHERE latitude IS NULL AND poligono IS NULL ORDER BY nome LIMIT ?").all(limite))
    itens.push({ tabela: "bairros", id: b.id, consulta: consultaDe(`Bairro ${b.nome}`) });
  return itens.filter((i) => !jaTentado(i.consulta));
}

function aplicar(item, p) {
  if (item.tabela === "bairros") {
    db.prepare("UPDATE bairros SET latitude = ?, longitude = ?, posicao_origem = 'geocodificado', atualizado_em = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND latitude IS NULL")
      .run(p.latitude, p.longitude, item.id);
  } else {
    // só onde ainda não há ponto (nunca sobrescreve o que o cidadão ou a equipe marcou)
    db.prepare(`UPDATE ${item.tabela} SET latitude = ?, longitude = ?, geo_origem = 'geocodificado' WHERE id = ? AND latitude IS NULL`)
      .run(p.latitude, p.longitude, item.id);
  }
}

let rodando = null;
/** Processa até `limite` pendências. Para no primeiro erro de rede (tenta de novo na próxima rodada). */
function processar(limite = 25) {
  if (!config.mapa.geocodificar) return Promise.resolve({ feitos: 0, achados: 0, desligado: true });
  if (rodando) return rodando;
  rodando = (async () => {
    let feitos = 0, achados = 0, erro = null;
    for (const item of pendentes(limite).slice(0, limite)) {
      try {
        const p = await geocodificar(item.consulta);
        feitos++;
        if (p) { aplicar(item, p); achados++; }
      } catch (e) { erro = String(e.message || e).slice(0, 200); break; }
    }
    return { feitos, achados, erro };
  })().finally(() => { rodando = null; });
  return rodando;
}

let timer = null;
function iniciarGeocodificador() {
  if (!config.mapa.geocodificar || timer) return;
  timer = setInterval(() => processar(20).catch(() => {}), 10 * 60e3);
  timer.unref?.();
  setTimeout(() => processar(20).catch(() => {}), 30e3).unref?.();
}

module.exports = { geocodificar, pendentes, processar, iniciarGeocodificador, consultaDe, dentro, CAIXA };
