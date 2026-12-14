"use strict";
/**
 * Fase 11: Assistente com IA.
 *  conversas_assistente   uma conversa por pessoa da equipe (cada um só vê as suas);
 *  mensagens_assistente   mensagens (usuario | assistente | ferramenta), com o resultado das consultas ao banco;
 *  acoes_assistente       ações propostas (lançar demandas em lote, mudar etapa…): só acontecem depois de "Confirmar"
 *                         e podem ser desfeitas; `resultado` guarda o que foi criado/alterado para desfazer.
 */
exports.up = (db) => {
  db.exec(`
CREATE TABLE conversas_assistente (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id    INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  titulo        TEXT NOT NULL DEFAULT 'Nova conversa',
  criado_em     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  atualizado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX ix_conv_assist_usuario ON conversas_assistente(usuario_id, atualizado_em);

CREATE TABLE mensagens_assistente (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  conversa_id  INTEGER NOT NULL REFERENCES conversas_assistente(id) ON DELETE CASCADE,
  papel        TEXT NOT NULL CHECK (papel IN ('usuario','assistente','ferramenta')),
  conteudo     TEXT NOT NULL,              -- JSON: {texto, chamadas?, id?, nome?, resultado?, cartao?}
  criado_em    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX ix_msg_assist_conversa ON mensagens_assistente(conversa_id, id);

CREATE TABLE acoes_assistente (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  conversa_id   INTEGER REFERENCES conversas_assistente(id) ON DELETE SET NULL,
  usuario_id    INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  tipo          TEXT NOT NULL,             -- criar_demandas | mudar_etapa
  resumo        TEXT NOT NULL,
  dados         TEXT NOT NULL,             -- JSON da proposta
  status        TEXT NOT NULL DEFAULT 'proposta' CHECK (status IN ('proposta','executada','desfeita','descartada')),
  resultado     TEXT,                      -- JSON do que foi feito (para desfazer)
  criado_em     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  executada_em  TEXT,
  desfeita_em   TEXT
);
CREATE INDEX ix_acoes_assist_usuario ON acoes_assistente(usuario_id, criado_em);
`);
};
