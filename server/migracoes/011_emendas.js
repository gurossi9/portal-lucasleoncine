"use strict";
/**
 * Fase 10: Emendas parlamentares (e Prestação de contas, que só lê dados já existentes).
 *  - emendas: número/ano, objeto, órgão, bairro/local, área, valores (em centavos), status, ponto no mapa;
 *  - emendas_historico: cada mudança de status ou de valor (linha do tempo da emenda).
 * A página pública da prestação de contas é ligada em configuracoes.prestacao_publica (sem tabela nova).
 * Nada existente muda.
 */
exports.up = (db) => {
  db.exec(`
CREATE TABLE emendas (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  numero           TEXT,                         -- como o Executivo/Câmara numera (pode ter letras)
  ano              INTEGER NOT NULL,
  objeto           TEXT NOT NULL,
  orgao_id         INTEGER REFERENCES orgaos(id) ON DELETE SET NULL,
  beneficiario     TEXT,                         -- entidade/equipamento que recebe (escola, UBS, associação…)
  area             TEXT NOT NULL DEFAULT 'outros',
  bairro           TEXT,
  endereco         TEXT,
  latitude         REAL,
  longitude        REAL,
  geo_origem       TEXT,                         -- manual | geocodificado | demonstracao
  valor_indicado   INTEGER NOT NULL DEFAULT 0,   -- centavos
  valor_empenhado  INTEGER NOT NULL DEFAULT 0,
  valor_pago       INTEGER NOT NULL DEFAULT 0,
  status           TEXT NOT NULL DEFAULT 'indicada' CHECK (status IN ('indicada','aprovada','empenhada','paga','entregue')),
  status_em        TEXT,
  entregue_em      TEXT,
  observacoes      TEXT,
  demo             INTEGER NOT NULL DEFAULT 0,
  criado_por       INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  criado_em        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  atualizado_em    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX ix_emendas_ano ON emendas(ano, status);
CREATE UNIQUE INDEX ux_emendas_numero ON emendas(ano, numero) WHERE numero IS NOT NULL AND numero <> '';

CREATE TABLE emendas_historico (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  emenda_id   INTEGER NOT NULL REFERENCES emendas(id) ON DELETE CASCADE,
  status      TEXT NOT NULL,
  nota        TEXT,
  usuario_id  INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  em          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX ix_emendas_hist ON emendas_historico(emenda_id, em);
`);
};
