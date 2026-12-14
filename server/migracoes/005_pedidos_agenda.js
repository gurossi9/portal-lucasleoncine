"use strict";
/**
 * Fase 3: pedidos públicos de agenda (reunião no gabinete, visita ao bairro, convite para evento).
 * Cada pedido recebe um protocolo próprio AG-AAAA-NNNNNN (numeração separada da das demandas).
 * Tabela nova; nada existente é alterado.
 */
exports.up = (db) => {
  db.exec(`
CREATE TABLE pedidos_agenda (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  protocolo         TEXT NOT NULL UNIQUE,
  nome              TEXT NOT NULL,
  telefone          TEXT NOT NULL,
  email             TEXT,
  municipe_id       INTEGER REFERENCES municipes(id),
  tipo              TEXT NOT NULL CHECK (tipo IN ('reuniao','visita','evento','outro')),
  assunto           TEXT NOT NULL,
  descricao         TEXT,
  bairro            TEXT,
  endereco          TEXT,
  data_preferida    TEXT,           -- AAAA-MM-DD
  periodo           TEXT NOT NULL DEFAULT 'qualquer' CHECK (periodo IN ('manha','tarde','noite','qualquer')),
  situacao          TEXT NOT NULL DEFAULT 'novo' CHECK (situacao IN ('novo','em_analise','agendado','recusado','cancelado')),
  data_agendada     TEXT,           -- AAAA-MM-DDTHH:MM (horário de Brasília)
  resposta          TEXT,           -- texto que pode ser enviado ao cidadão
  observacao        TEXT,           -- interna
  responsavel_id    INTEGER REFERENCES usuarios(id),
  compromisso_id    INTEGER,        -- ligado na fase 5 (Agenda)
  consentimento_em  TEXT NOT NULL,
  ip_hash           TEXT,
  demo              INTEGER NOT NULL DEFAULT 0,
  tratado_por       INTEGER REFERENCES usuarios(id),
  tratado_em        TEXT,
  criado_em         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  atualizado_em     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_pedidos_agenda_situacao ON pedidos_agenda (situacao, criado_em);
CREATE INDEX idx_pedidos_agenda_telefone ON pedidos_agenda (telefone);
`);
};
