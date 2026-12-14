"use strict";
/**
 * Fase 9: Na Câmara (dados oficiais importados da Câmara Municipal).
 *  - proposicoes_camara: proposições de autoria/coautoria do vereador (tipo, número, ano, ementa, situação);
 *  - proposicoes_camara_historico: cada mudança de situação (alimenta o feed do Painel e a Prestação de contas);
 *  - presencas_camara: presença do vereador em cada sessão;
 *  - camara_importacoes: registro de cada importação (automática, "Atualizar agora" ou CSV).
 * Nada existente muda.
 */
exports.up = (db) => {
  db.exec(`
CREATE TABLE proposicoes_camara (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  chave            TEXT NOT NULL UNIQUE,          -- tipo|numero|ano (sem acento, minúsculo)
  tipo             TEXT NOT NULL,                 -- como a Câmara escreve: "Indicação", "Projeto de Lei"…
  numero           INTEGER NOT NULL,
  ano              INTEGER NOT NULL,
  data             TEXT,                          -- AAAA-MM-DD
  ementa           TEXT,
  autoria          TEXT,
  autor_principal  INTEGER NOT NULL DEFAULT 1,    -- 0 = coautoria (o vereador não é o primeiro autor)
  situacao_texto   TEXT,                          -- texto oficial ("Aprovado em Segunda Discussão")
  situacao         TEXT NOT NULL DEFAULT 'tramitacao', -- protocolado|tramitacao|pauta|aprovado|rejeitado|arquivado|retirado|encaminhado
  situacao_desde   TEXT,
  protocolo        TEXT,
  fonte            TEXT NOT NULL,                 -- siscam | csv
  fonte_id         TEXT,                          -- id do documento no sistema da Câmara
  url              TEXT,
  documento_id     INTEGER REFERENCES documentos(id) ON DELETE SET NULL,
  demo             INTEGER NOT NULL DEFAULT 0,
  importado_em     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  atualizado_em    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX ix_prop_camara_ano ON proposicoes_camara(ano, data);
CREATE INDEX ix_prop_camara_situacao ON proposicoes_camara(situacao, situacao_desde);

CREATE TABLE proposicoes_camara_historico (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  proposicao_id   INTEGER NOT NULL REFERENCES proposicoes_camara(id) ON DELETE CASCADE,
  situacao_texto  TEXT,
  situacao        TEXT NOT NULL,
  anterior        TEXT,
  em              TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX ix_prop_camara_hist ON proposicoes_camara_historico(em);

CREATE TABLE presencas_camara (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  chave         TEXT NOT NULL UNIQUE,             -- id da sessão na fonte, ou data|nome
  sessao        TEXT NOT NULL,
  tipo          TEXT,                             -- Ordinária, Extraordinária, Solene…
  data          TEXT NOT NULL,                    -- AAAA-MM-DD
  hora          TEXT,
  presente      INTEGER,                          -- 1 presente, 0 ausente, NULL sem chamada publicada
  justificada   INTEGER NOT NULL DEFAULT 0,
  fonte         TEXT NOT NULL,
  url           TEXT,
  demo          INTEGER NOT NULL DEFAULT 0,
  importado_em  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX ix_presencas_data ON presencas_camara(data);

CREATE TABLE camara_importacoes (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  fonte         TEXT NOT NULL,
  origem        TEXT NOT NULL,                    -- automatica | manual | csv
  iniciado_em   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  concluido_em  TEXT,
  ok            INTEGER,
  resumo        TEXT,                             -- JSON
  erro          TEXT,
  usuario_id    INTEGER REFERENCES usuarios(id) ON DELETE SET NULL
);
`);
};
