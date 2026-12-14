"use strict";
/**
 * Fase 5: agenda do vereador e da equipe (compromissos) e ligação com o Google Agenda.
 * Datas e horas em horário de Brasília, texto "AAAA-MM-DDTHH:MM" (dia inteiro: "AAAA-MM-DD").
 * Cancelar um compromisso não apaga a linha (cancelado_em), para a exclusão chegar ao Google Agenda.
 * Tokens do Google ficam cifrados (AES-GCM com SEGREDO_APP), uma conexão por pessoa da equipe.
 */
exports.up = (db) => {
  db.exec(`
CREATE TABLE compromissos (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  titulo             TEXT NOT NULL,
  descricao          TEXT,
  local              TEXT,
  inicio             TEXT NOT NULL,
  fim                TEXT,
  dia_inteiro        INTEGER NOT NULL DEFAULT 0,
  tipo               TEXT NOT NULL DEFAULT 'equipe' CHECK (tipo IN ('vereador','equipe')),
  responsavel_id     INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  demanda_id         INTEGER REFERENCES demandas(id) ON DELETE SET NULL,
  pedido_agenda_id   INTEGER REFERENCES pedidos_agenda(id) ON DELETE SET NULL,
  municipe_id        INTEGER REFERENCES municipes(id) ON DELETE SET NULL,
  origem             TEXT NOT NULL DEFAULT 'painel',   -- painel | pedido | demanda | google
  google_usuario_id  INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  google_evento_id   TEXT,
  google_sinc_em     TEXT,                              -- última vez que esta linha ficou igual ao Google
  cancelado_em       TEXT,
  demo               INTEGER NOT NULL DEFAULT 0,
  criado_por         INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  criado_em          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  atualizado_em      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX ix_comp_inicio ON compromissos(inicio);
CREATE INDEX ix_comp_resp ON compromissos(responsavel_id, inicio);
CREATE UNIQUE INDEX ux_comp_google ON compromissos(google_usuario_id, google_evento_id) WHERE google_evento_id IS NOT NULL;

CREATE TABLE google_conexoes (
  usuario_id      INTEGER PRIMARY KEY REFERENCES usuarios(id) ON DELETE CASCADE,
  conta           TEXT,                 -- e-mail/nome da agenda principal
  refresh_cifrado TEXT NOT NULL,
  acesso_cifrado  TEXT,
  acesso_expira   TEXT,
  sincronizado_em TEXT,
  erro            TEXT,
  criado_em       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
`);
};
