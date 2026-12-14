"use strict";
/** Login individual, sessões, matriz de permissões e auditoria. */
const { PERMISSOES_PADRAO } = require("../src/permissoes-padrao");

exports.up = (db) => {
  db.exec(`
CREATE TABLE usuarios (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  nome                TEXT NOT NULL,
  login               TEXT NOT NULL UNIQUE COLLATE NOCASE,
  email               TEXT,
  senha_hash          TEXT NOT NULL,
  perfil              TEXT NOT NULL CHECK (perfil IN ('titular','chefe','assessor','recepcao')),
  ativo               INTEGER NOT NULL DEFAULT 1,
  deve_trocar_senha   INTEGER NOT NULL DEFAULT 0,
  totp_segredo        TEXT,          -- cifrado (AES-256-GCM)
  totp_pendente       TEXT,          -- cifrado; segredo gerado e ainda não confirmado
  totp_ativo          INTEGER NOT NULL DEFAULT 0,
  totp_ultimo_passo   INTEGER,       -- último código aceito (impede reusar o mesmo código)
  codigos_recuperacao TEXT,          -- JSON com os hashes dos códigos ainda não usados
  ultimo_acesso       TEXT,
  demo                INTEGER NOT NULL DEFAULT 0,
  criado_em           TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  atualizado_em       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE sessoes (
  id          TEXT PRIMARY KEY,      -- SHA-256 do token do cookie (o token em si não é guardado)
  usuario_id  INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  criada_em   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ultimo_uso  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  expira_em   TEXT NOT NULL,
  ip_hash     TEXT,
  navegador   TEXT
);
CREATE INDEX ix_sessoes_usuario ON sessoes(usuario_id);

CREATE TABLE permissoes_perfil (
  perfil TEXT NOT NULL,
  modulo TEXT NOT NULL,
  acao   TEXT NOT NULL,
  PRIMARY KEY (perfil, modulo, acao)
);

CREATE TABLE auditoria (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  criado_em     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  usuario_id    INTEGER,
  usuario_login TEXT,
  acao          TEXT NOT NULL,       -- ex.: login, login_falhou, demanda.status, usuario.criar, exportar
  tabela        TEXT,
  registro_id   TEXT,
  antes         TEXT,                -- JSON
  depois        TEXT,                -- JSON
  detalhe       TEXT,
  ip_hash       TEXT
);
CREATE INDEX ix_auditoria_data ON auditoria(criado_em);
CREATE INDEX ix_auditoria_registro ON auditoria(tabela, registro_id);
`);
  const ins = db.prepare("INSERT INTO permissoes_perfil (perfil, modulo, acao) VALUES (?, ?, ?)");
  for (const [perfil, modulos] of Object.entries(PERMISSOES_PADRAO))
    for (const [modulo, acoes] of Object.entries(modulos)) for (const acao of acoes) ins.run(perfil, modulo, acao);
};
