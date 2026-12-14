"use strict";
/**
 * Numeração única para protocolos e, nas próximas fases, documentos (Indicação, Ofício…).
 * Substitui protocolo_seq, copiando o último número de cada ano.
 */
exports.up = (db) => {
  db.exec(`CREATE TABLE numeracoes (
    tipo   TEXT NOT NULL,      -- protocolo | indicacao | oficio | requerimento | mocao | projeto_lei
    ano    INTEGER NOT NULL,
    ultimo INTEGER NOT NULL,
    PRIMARY KEY (tipo, ano))`);
  db.exec("INSERT INTO numeracoes (tipo, ano, ultimo) SELECT 'protocolo', ano, ultimo FROM protocolo_seq");
  // protocolo_seq fica como estava (não é mais usada; o esquema-base a recria vazia em bancos novos)
};
