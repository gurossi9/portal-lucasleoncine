"use strict";
/**
 * Fase 7: mapa do mandato e lideranças.
 *  - liderancas: lideranças locais (podem ser também munícipes), com regiões (bairros) de atuação;
 *    quem cada uma trouxe ao gabinete = municipes.indicado_por_lideranca_id (coluna criada na migração 004);
 *  - bairros: nome + polígono GeoJSON (importado de arquivo oficial) + posição aproximada;
 *  - geocodificacao: cache das consultas de endereço (para não repetir pedidos ao serviço de mapas);
 *  - geo_origem em demandas e munícipes: de onde veio o ponto (formulario, manual, geocodificado, demonstracao).
 * Nada existente é alterado ou apagado.
 */
exports.up = (db) => {
  db.exec(`
CREATE TABLE liderancas (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  nome           TEXT NOT NULL,
  municipe_id    INTEGER REFERENCES municipes(id) ON DELETE SET NULL,
  telefone       TEXT,
  email          TEXT,
  endereco       TEXT,
  bairro         TEXT,
  regioes        TEXT NOT NULL DEFAULT '[]',   -- JSON: bairros onde atua
  latitude       REAL,
  longitude      REAL,
  geo_origem     TEXT,
  observacoes    TEXT,
  ativo          INTEGER NOT NULL DEFAULT 1,
  demo           INTEGER NOT NULL DEFAULT 0,
  criado_por     INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  criado_em      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  atualizado_em  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX ix_lid_nome ON liderancas(nome COLLATE NOCASE);
CREATE INDEX ix_mun_lideranca ON municipes(indicado_por_lideranca_id);

CREATE TABLE bairros (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  nome           TEXT NOT NULL UNIQUE COLLATE NOCASE,
  poligono       TEXT,            -- geometria GeoJSON (Polygon/MultiPolygon)
  latitude       REAL,            -- centro aproximado
  longitude      REAL,
  posicao_origem TEXT,            -- poligono | geocodificado | pontos | manual
  atualizado_em  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE geocodificacao (
  consulta    TEXT PRIMARY KEY,
  latitude    REAL,
  longitude   REAL,
  encontrado  INTEGER NOT NULL DEFAULT 0,
  tentado_em  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

ALTER TABLE demandas ADD COLUMN geo_origem TEXT;
ALTER TABLE municipes ADD COLUMN geo_origem TEXT;
UPDATE demandas SET geo_origem = 'formulario' WHERE latitude IS NOT NULL;
UPDATE municipes SET geo_origem = 'manual' WHERE latitude IS NOT NULL;
`);
};
