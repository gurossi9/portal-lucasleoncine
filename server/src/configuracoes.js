"use strict";
/** Configurações do gabinete guardadas no banco (JSON por chave), com valor padrão no código. */
const { db } = require("./db");

function ler(chave, padrao = null) {
  const r = db.prepare("SELECT valor FROM configuracoes WHERE chave = ?").get(chave);
  if (!r) return padrao;
  try { return JSON.parse(r.valor); } catch { return padrao; }
}

function gravar(chave, valor, usuarioId = null) {
  db.prepare(`INSERT INTO configuracoes (chave, valor, atualizado_por) VALUES (?,?,?)
              ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor, atualizado_por = excluded.atualizado_por,
              atualizado_em = strftime('%Y-%m-%dT%H:%M:%fZ','now')`).run(chave, JSON.stringify(valor), usuarioId);
}

module.exports = { ler, gravar };
