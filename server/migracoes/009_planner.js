"use strict";
/**
 * Fase 8: Planner (páginas em blocos).
 *  - planner_paginas: conteúdo em blocos JSON, modelo de origem, versão (para não sobrescrever a edição de outra pessoa);
 *  - planner_vinculos: o que a página cita (munícipe por @menção, demanda, documento) — recalculado a cada gravação;
 *  - planner_datas: datas escritas no texto, que aparecem na agenda (tipo "Planner").
 * documentos.planner_pagina_id já existe (migração 006). Nada existente muda.
 */
exports.up = (db) => {
  db.exec(`
CREATE TABLE planner_paginas (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  titulo         TEXT NOT NULL,
  modelo         TEXT,                      -- ata | pauta | visita | pedidos | NULL (em branco)
  blocos         TEXT NOT NULL DEFAULT '[]',
  versao         INTEGER NOT NULL DEFAULT 1,
  arquivada_em   TEXT,
  demo           INTEGER NOT NULL DEFAULT 0,
  criado_por     INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  atualizado_por INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  criado_em      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  atualizado_em  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX ix_planner_atualizado ON planner_paginas(atualizado_em);

CREATE TABLE planner_vinculos (
  pagina_id  INTEGER NOT NULL REFERENCES planner_paginas(id) ON DELETE CASCADE,
  tipo       TEXT NOT NULL CHECK (tipo IN ('municipe','demanda','documento')),
  ref_id     INTEGER NOT NULL,
  bloco_id   TEXT,
  criado_em  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (pagina_id, tipo, ref_id)
);
CREATE INDEX ix_planner_vinc_ref ON planner_vinculos(tipo, ref_id);

CREATE TABLE planner_datas (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  pagina_id  INTEGER NOT NULL REFERENCES planner_paginas(id) ON DELETE CASCADE,
  bloco_id   TEXT,
  data       TEXT NOT NULL,     -- AAAA-MM-DD
  hora       TEXT,              -- HH:MM
  texto      TEXT
);
CREATE INDEX ix_planner_datas ON planner_datas(data);
`);
};
