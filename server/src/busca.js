"use strict";
/**
 * Busca global do topo do painel. Cada grupo só aparece para quem pode "ver" o módulo.
 * Fase 1: demandas. Munícipes (fase 2) e documentos (fase 4) entram aqui quando chegarem.
 */
const { db } = require("./db");
const { pode } = require("./permissoes");
const { CATEGORIAS, STATUS } = require("./catalogo");

const BUSCADORES = [
  {
    modulo: "demandas", titulo: "Demandas",
    buscar(q) {
      const t = `%${q}%`;
      const digitos = q.replace(/\D/g, "");
      const porFone = digitos.length >= 4 ? `%${digitos}%` : "\u0000";
      return db.prepare(`SELECT id, protocolo, nome, bairro, logradouro, categoria, status, criado_em FROM demandas
        WHERE protocolo LIKE ? OR nome LIKE ? OR logradouro LIKE ? OR bairro LIKE ? OR descricao LIKE ? OR whatsapp LIKE ?
           OR numero_indicacao LIKE ?
        ORDER BY (protocolo = ?) DESC, id DESC LIMIT 8`).all(t, t, t, t, t, porFone, t, q.toUpperCase())
        .map((d) => ({
          titulo: `${d.protocolo} · ${CATEGORIAS[d.categoria]?.nome || d.categoria}`,
          subtitulo: `${d.nome} — ${d.logradouro}, ${d.bairro}`,
          selo: STATUS[d.status]?.nome || d.status,
          link: `#/demandas/${d.protocolo}`,
        }));
    },
  },
];

function buscar(usuario, termo) {
  const q = String(termo || "").trim().slice(0, 80);
  if (q.length < 2) return { grupos: [] };
  return { grupos: BUSCADORES.filter((b) => pode(usuario, b.modulo, "ver"))
    .map((b) => ({ modulo: b.modulo, titulo: b.titulo, itens: b.buscar(q) })).filter((g) => g.itens.length) };
}

module.exports = { buscar };
