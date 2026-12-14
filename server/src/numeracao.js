"use strict";
/**
 * Numeração sequencial por tipo e ano, sem buracos e sem repetir mesmo com envios simultâneos
 * (um único INSERT … ON CONFLICT … RETURNING é atômico no SQLite; chame dentro da transação
 * que grava o registro para o número não ser consumido se a gravação falhar).
 */
const { db } = require("./db");

const anoBrasilia = (data = new Date()) =>
  Number(new Intl.DateTimeFormat("en", { year: "numeric", timeZone: "America/Sao_Paulo" }).format(data));

function proximoNumero(tipo, ano = anoBrasilia()) {
  return db.prepare(`INSERT INTO numeracoes (tipo, ano, ultimo) VALUES (?, ?, 1)
                     ON CONFLICT(tipo, ano) DO UPDATE SET ultimo = ultimo + 1 RETURNING ultimo`).get(tipo, ano).ultimo;
}

module.exports = { proximoNumero, anoBrasilia };
