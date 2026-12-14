"use strict";
/**
 * Fase 13: Suporte dentro do painel (dúvida, problema ou sugestão da equipe → gravado no banco e, se configurado, por e-mail).
 * Eleições continua só como estrutura desligada (MODULO_ELEICOES), sem tabela. Nada existente muda.
 */
exports.up = (db) => {
  db.exec(`
CREATE TABLE suporte_chamados (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id      INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  tipo            TEXT NOT NULL DEFAULT 'duvida' CHECK (tipo IN ('duvida','problema','sugestao')),
  assunto         TEXT NOT NULL,
  mensagem        TEXT NOT NULL,
  pagina          TEXT,                       -- tela de onde veio (ex.: #/demandas), sem dados pessoais
  navegador       TEXT,
  status          TEXT NOT NULL DEFAULT 'aberto' CHECK (status IN ('aberto','em_andamento','respondido','fechado')),
  resposta        TEXT,
  respondido_por  INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  respondido_em   TEXT,
  email_enviado   INTEGER NOT NULL DEFAULT 0,
  criado_em       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  atualizado_em   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX ix_suporte_usuario ON suporte_chamados(usuario_id);
CREATE INDEX ix_suporte_status ON suporte_chamados(status);
`);
};
