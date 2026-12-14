"use strict";
/**
 * Busca global do topo do painel. Cada grupo só aparece para quem pode "ver" o módulo.
 * Demandas, munícipes e documentos legislativos.
 */
const { db } = require("./db");
const { pode } = require("./permissoes");
const { CATEGORIAS, nomeEtapa } = require("./catalogo");
const { formatarTelefone } = require("./telefone");

const BUSCADORES = [
  {
    modulo: "demandas", titulo: "Demandas",
    buscar(q) {
      const t = `%${q}%`;
      const digitos = q.replace(/\D/g, "");
      const porFone = digitos.length >= 4 ? `%${digitos}%` : "\u0000";
      return db.prepare(`SELECT id, protocolo, nome, bairro, logradouro, categoria, etapa, titulo, criado_em FROM demandas
        WHERE protocolo LIKE ? OR nome LIKE ? OR logradouro LIKE ? OR bairro LIKE ? OR descricao LIKE ? OR whatsapp LIKE ?
           OR numero_indicacao LIKE ? OR titulo LIKE ?
        ORDER BY (protocolo = ?) DESC, id DESC LIMIT 8`).all(t, t, t, t, t, porFone, t, t, q.toUpperCase())
        .map((d) => ({
          titulo: `${d.protocolo} · ${d.titulo || CATEGORIAS[d.categoria]?.nome || d.categoria}`,
          subtitulo: `${d.nome} — ${d.logradouro}, ${d.bairro}`,
          selo: nomeEtapa(d.etapa),
          link: `#/demandas/${d.protocolo}`,
        }));
    },
  },
  {
    modulo: "municipes", titulo: "Munícipes",
    buscar(q) {
      const t = `%${q}%`;
      const digitos = q.replace(/\D/g, "");
      const porFone = digitos.length >= 4 ? `%${digitos}%` : "\u0000";
      return db.prepare(`SELECT m.id, m.nome, m.telefone, m.bairro, (SELECT COUNT(*) FROM demandas d WHERE d.municipe_id = m.id) n FROM municipes m
        WHERE m.anonimizado_em IS NULL AND (m.nome LIKE ? OR m.telefone LIKE ? OR m.email LIKE ? OR m.bairro LIKE ?)
        ORDER BY m.nome LIMIT 6`).all(t, porFone, t, t)
        .map((m) => ({ titulo: m.nome, subtitulo: [formatarTelefone(m.telefone), m.bairro].filter(Boolean).join(" · "),
          selo: m.n ? `${m.n} demanda${m.n > 1 ? "s" : ""}` : null, link: `#/municipes/${m.id}` }));
    },
  },
  {
    modulo: "documentos", titulo: "Documentos",
    buscar(q) {
      const Doc = require("./documentos/documentos");
      const t = `%${q}%`;
      const n = q.match(/^(\d{1,5})(?:\/(\d{4}))?$/);
      return db.prepare(`SELECT id, tipo, numero, ano, assunto, ementa, status FROM documentos
        WHERE assunto LIKE ? OR ementa LIKE ? OR destinatario LIKE ? OR (numero = ? AND (? IS NULL OR ano = ?))
        ORDER BY atualizado_em DESC LIMIT 6`).all(t, t, t, n ? Number(n[1]) : -1, n?.[2] ? Number(n[2]) : null, n?.[2] ? Number(n[2]) : null)
        .map((d) => ({ titulo: `${Doc.rotulo(d)} · ${d.assunto}`, subtitulo: d.ementa || "", selo: Doc.STATUS[d.status].nome,
          link: `#/documentos/${d.id}` }));
    },
  },
  {
    modulo: "agenda", titulo: "Agenda",
    buscar(q) {
      const t = `%${q}%`;
      const { dataHumana } = require("./compromissos");
      return db.prepare(`SELECT id, titulo, local, inicio, dia_inteiro FROM compromissos WHERE cancelado_em IS NULL
        AND (titulo LIKE ? OR local LIKE ? OR descricao LIKE ?) ORDER BY ABS(julianday(substr(inicio,1,10)) - julianday('now')) LIMIT 5`).all(t, t, t)
        .map((c) => ({ titulo: c.titulo, subtitulo: [dataHumana(c), c.local].filter(Boolean).join(" · "), selo: "Compromisso", link: `#/agenda/compromisso/${c.id}` }));
    },
  },  {
    modulo: "planner", titulo: "Planner",
    buscar(q) {
      const t = `%${q}%`;
      const { textoPuro } = require("./planner/planner");
      return db.prepare(`SELECT id, titulo, blocos, atualizado_em FROM planner_paginas WHERE arquivada_em IS NULL AND (titulo LIKE ? OR blocos LIKE ?)
        ORDER BY atualizado_em DESC LIMIT 5`).all(t, t).map((p) => {
          const achado = JSON.parse(p.blocos).map((b) => textoPuro(b.texto || (b.linhas || []).flat().join(" "))).find((x) => x.toLowerCase().includes(q.toLowerCase()));
          return { titulo: p.titulo, subtitulo: (achado || "").slice(0, 120), selo: "Página", link: `#/planner/${p.id}` };
        });
    },
  },
  {
    modulo: "liderancas", titulo: "Lideranças",
    buscar(q) {
      const t = `%${q}%`;
      return db.prepare(`SELECT id, nome, bairro, regioes, ativo FROM liderancas WHERE nome LIKE ? OR bairro LIKE ? OR regioes LIKE ?
        ORDER BY ativo DESC, nome LIMIT 5`).all(t, t, t)
        .map((l) => ({ titulo: l.nome, subtitulo: [l.bairro, ...JSON.parse(l.regioes || "[]").filter((r) => r !== l.bairro)].filter(Boolean).join(", "),
          selo: l.ativo ? "Liderança" : "Liderança inativa", link: `#/mapa/liderancas/${l.id}` }));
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
