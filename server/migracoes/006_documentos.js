"use strict";
/**
 * Fase 4: documentos legislativos (Indicação, Requerimento, Moção, Projeto de Lei e Ofício).
 * Tabelas novas; a Indicação gerada pela demanda (colunas documento_docx/pdf de demandas) continua igual.
 *
 * Numeração por tipo e ano (tabela numeracoes, tipo "doc_<tipo>"), com ajuste manual;
 * o mesmo número não se repete no mesmo tipo e ano (índice único parcial).
 */
exports.up = (db) => {
  db.exec(`
CREATE TABLE documentos (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  tipo             TEXT NOT NULL CHECK (tipo IN ('indicacao','requerimento','mocao','projeto_lei','oficio')),
  numero           INTEGER,
  ano              INTEGER NOT NULL,
  assunto          TEXT NOT NULL,
  pedido           TEXT,                 -- a frase que o usuário escreveu para a IA
  destinatario     TEXT,                 -- ofício: órgão / autoridade
  ementa           TEXT,
  vocativo         TEXT,
  considerandos    TEXT,                 -- um por linha
  dispositivo      TEXT,                 -- parte dispositiva (artigos, "Requeiro…", "Indico…")
  justificativa    TEXT,
  fecho            TEXT,
  local_data       TEXT,                 -- "Plenário Dr. Antônio A. Lobo, em 14 de dezembro de 2026."
  status           TEXT NOT NULL DEFAULT 'rascunho' CHECK (status IN ('rascunho','revisao','pronto','protocolado')),
  origem           TEXT NOT NULL DEFAULT 'manual',    -- manual | ia | modelo (rascunho automático sem IA)
  ia_info          TEXT,                 -- JSON: provedor, modelo, em, erro
  revisado_por     INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  revisado_em      TEXT,
  protocolado_em   TEXT,
  numero_camara    TEXT,                 -- número/protocolo dado pela Câmara, se diferente
  arquivo_docx     TEXT,
  arquivo_pdf      TEXT,
  gerado_em        TEXT,
  planner_pagina_id INTEGER,             -- reservado para o Planner (fase 8)
  autor_id         INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  demo             INTEGER NOT NULL DEFAULT 0,
  criado_em        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  atualizado_em    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE UNIQUE INDEX ux_doc_numero ON documentos(tipo, ano, numero) WHERE numero IS NOT NULL;
CREATE INDEX ix_doc_status ON documentos(status, atualizado_em);

CREATE TABLE documento_demandas (
  documento_id  INTEGER NOT NULL REFERENCES documentos(id) ON DELETE CASCADE,
  demanda_id    INTEGER NOT NULL REFERENCES demandas(id) ON DELETE CASCADE,
  PRIMARY KEY (documento_id, demanda_id)
);
CREATE INDEX ix_docdem_demanda ON documento_demandas(demanda_id);
`);
};
