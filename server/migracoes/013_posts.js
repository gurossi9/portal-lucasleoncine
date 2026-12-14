"use strict";
/**
 * Fase 12: Posts e stories.
 *  - posts: cada arte (modelo, formato, campos e posição dos elementos em JSON, legenda e hashtags);
 *  - posts_imagens: fotos enviadas para uma arte (as fotos de demandas são só referenciadas, não copiadas).
 * A arte em si (PNG/JPG/MP4) é desenhada no navegador e baixada; o servidor guarda só o "projeto" para reabrir.
 * Nada existente muda.
 */
exports.up = (db) => {
  db.exec(`
CREATE TABLE posts (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  titulo         TEXT NOT NULL,
  modelo         TEXT NOT NULL,                  -- acao | agenda | projeto | recado | numero | evento | aniversario | antes_depois
  formato        TEXT NOT NULL DEFAULT 'feed' CHECK (formato IN ('feed','story','carrossel')),
  dados          TEXT NOT NULL DEFAULT '{}',     -- campos de texto, slides do carrossel, posição/escala dos elementos, imagens
  legenda        TEXT,
  hashtags       TEXT,
  status         TEXT NOT NULL DEFAULT 'rascunho' CHECK (status IN ('rascunho','pronto','publicado')),
  publicado_em   TEXT,
  demanda_id     INTEGER REFERENCES demandas(id) ON DELETE SET NULL,
  municipe_id    INTEGER REFERENCES municipes(id) ON DELETE SET NULL,  -- arte de aniversário
  versao         INTEGER NOT NULL DEFAULT 1,
  demo           INTEGER NOT NULL DEFAULT 0,
  criado_por     INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  atualizado_por INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  criado_em      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  atualizado_em  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX ix_posts_atual ON posts(atualizado_em);
CREATE INDEX ix_posts_demanda ON posts(demanda_id);

CREATE TABLE posts_imagens (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id     INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  arquivo     TEXT NOT NULL,
  criado_por  INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  criado_em   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX ix_posts_img ON posts_imagens(post_id);
`);
};
