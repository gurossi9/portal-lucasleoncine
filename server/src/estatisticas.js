"use strict";
/** Consultas de agrupamento que alimentam o painel e os relatórios. */
const { db } = require("./db");
const { CATEGORIAS, STATUS } = require("./catalogo");

/** Monta WHERE a partir dos filtros da URL (sempre com parâmetros, nunca concatenando valores). */
function filtros(q) {
  const where = [], args = [];
  // datas chegam como AAAA-MM-DD no fuso de Brasília
  if (/^\d{4}-\d{2}-\d{2}$/.test(q.de || ""))  { where.push("criado_em >= ?"); args.push(new Date(q.de + "T00:00:00-03:00").toISOString()); }
  if (/^\d{4}-\d{2}-\d{2}$/.test(q.ate || "")) { where.push("criado_em <  ?"); args.push(new Date(new Date(q.ate + "T00:00:00-03:00").getTime() + 864e5).toISOString()); }
  for (const campo of ["bairro", "categoria", "status", "etapa", "prioridade", "origem"]) {
    const v = (q[campo] || "").split(",").map((s) => s.trim()).filter(Boolean);
    if (v.length) { where.push(`${campo} IN (${v.map(() => "?").join(",")})`); args.push(...v); }
  }
  for (const campo of ["tipo_id", "orgao_id", "municipe_id"]) {
    if (q[campo]) { where.push(`${campo} = ?`); args.push(Number(q[campo])); }
  }
  if (q.responsavel_id === "nenhum") where.push("responsavel_id IS NULL");
  else if (q.responsavel_id) { where.push("responsavel_id = ?"); args.push(Number(q.responsavel_id)); }
  if (q.situacao === "abertas") where.push(`etapa IN ${ABERTOS}`);
  if (q.situacao === "atrasadas") { where.push(`etapa IN ${ABERTOS} AND prazo IS NOT NULL AND prazo < ?`); args.push(hojeBR()); }
  if (q.situacao === "urgentes") where.push(`etapa IN ${ABERTOS} AND prioridade = 'urgente'`);
  if (q.situacao === "vencem_hoje") { where.push(`etapa IN ${ABERTOS} AND prazo = ?`); args.push(hojeBR()); }
  if (q.situacao === "aguardando") where.push("etapa = 'aguardando'");
  if (q.busca) {
    const b = String(q.busca).slice(0, 80);
    const t = `%${b}%`;
    const dig = b.replace(/\D/g, "");
    where.push(`(protocolo LIKE ? OR nome LIKE ? OR logradouro LIKE ? OR descricao LIKE ? OR numero_indicacao LIKE ? OR titulo LIKE ? OR bairro LIKE ?${dig.length >= 4 ? " OR whatsapp LIKE ?" : ""})`);
    args.push(t, t, t, t, t, t, t, ...(dig.length >= 4 ? [`%${dig}%`] : []));
  }
  return { sql: where.length ? "WHERE " + where.join(" AND ") : "", args };
}

const hojeBR = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
const { ETAPAS_ABERTAS, ETAPAS, PRIORIDADES, nomeEtapa } = require("./catalogo");
const ABERTOS = `(${ETAPAS_ABERTAS.map((e) => `'${e}'`).join(",")})`;

function resumo(q) {
  const f = filtros(q);
  const kpi = db.prepare(`SELECT COUNT(*) AS total,
      SUM(etapa IN ${ABERTOS}) AS em_aberto,
      SUM(etapa = 'resolvido') AS atendidas,
      SUM(status = 'protocolada' OR numero_indicacao IS NOT NULL) AS indicacoes,
      COUNT(DISTINCT bairro) AS bairros,
      SUM(criado_em >= strftime('%Y-%m-%dT%H:%M:%fZ','now','-7 days')) AS ultimos_7_dias
    FROM demandas ${f.sql}`).get(...f.args);

  const porBairro = db.prepare(`SELECT bairro, COUNT(*) AS total, SUM(etapa = 'resolvido') AS atendidas,
      SUM(etapa IN ${ABERTOS}) AS em_aberto, MAX(bairro_fora_lista) AS fora_lista
    FROM demandas ${f.sql} GROUP BY bairro ORDER BY total DESC, bairro`).all(...f.args);

  const porCategoria = db.prepare(`SELECT categoria, COUNT(*) AS total, SUM(etapa = 'resolvido') AS atendidas
    FROM demandas ${f.sql} GROUP BY categoria ORDER BY total DESC`).all(...f.args)
    .map((r) => ({ ...r, nome: CATEGORIAS[r.categoria]?.nome || r.categoria }));

  const porStatus = db.prepare(`SELECT status, COUNT(*) AS total FROM demandas ${f.sql} GROUP BY status`).all(...f.args)
    .map((r) => ({ ...r, nome: STATUS[r.status]?.nome || r.status }));

  // série mensal no fuso de Brasília (-3h)
  const porMes = db.prepare(`SELECT strftime('%Y-%m', criado_em, '-3 hours') AS mes, COUNT(*) AS total
    FROM demandas ${f.sql} GROUP BY mes ORDER BY mes DESC LIMIT 12`).all(...f.args).reverse();

  // matriz bairro × categoria (top 15 bairros)
  const matriz = db.prepare(`SELECT bairro, categoria, COUNT(*) AS total FROM demandas ${f.sql}
    GROUP BY bairro, categoria`).all(...f.args);

  const tempoAtendimento = db.prepare(`SELECT ROUND(AVG(julianday(resolvido_em) - julianday(criado_em)), 1) AS dias
    FROM demandas ${f.sql ? f.sql + " AND" : "WHERE"} etapa = 'resolvido' AND resolvido_em IS NOT NULL`).get(...f.args);

  return { kpi: { ...kpi, tempo_medio_atendimento_dias: tempoAtendimento?.dias ?? null }, por_bairro: porBairro,
           por_categoria: porCategoria, por_status: porStatus, por_mes: porMes, matriz };
}

const SELECT_COM_NOMES = `SELECT d.*, t.nome tipo_nome, o.nome orgao_nome, r.nome responsavel_nome FROM demandas d
  LEFT JOIN tipos_demanda t ON t.id = d.tipo_id LEFT JOIN orgaos o ON o.id = d.orgao_id LEFT JOIN usuarios r ON r.id = d.responsavel_id`;
const PESO_PRIORIDADE = `CASE d.prioridade ${Object.entries(PRIORIDADES).map(([k, v]) => `WHEN '${k}' THEN ${v.peso}`).join(" ")} ELSE 9 END`;
const comPrefixo = (f) => f.sql.replace(/\b(criado_em|bairro|categoria|status|etapa|prioridade|origem|tipo_id|orgao_id|municipe_id|responsavel_id|prazo|protocolo|nome|logradouro|descricao|numero_indicacao|titulo|whatsapp)\b/g, "d.$1");

function listar(q) {
  const f = filtros(q);
  const limite = Math.min(Math.max(parseInt(q.limite) || 50, 1), 500);
  const pagina = Math.max(parseInt(q.pagina) || 1, 1);
  const dir = q.dir === "asc" ? "ASC" : q.dir === "desc" ? "DESC" : null;
  const ORDENS = {
    recentes: "d.criado_em DESC", antigas: "d.criado_em ASC", bairro: "d.bairro, d.criado_em DESC",
    protocolo: `d.protocolo ${dir || "DESC"}`, data: `d.criado_em ${dir || "DESC"}`, prazo: `d.prazo IS NULL, d.prazo ${dir || "ASC"}`,
    prioridade: `${PESO_PRIORIDADE} ${dir || "ASC"}, d.criado_em`, etapa: `d.etapa ${dir || "ASC"}`, responsavel: `r.nome IS NULL, r.nome ${dir || "ASC"}`,
  };
  const ordem = ORDENS[q.ordem] || "d.criado_em DESC";
  const total = db.prepare(`SELECT COUNT(*) AS n FROM demandas ${f.sql}`).get(...f.args).n;
  const linhas = db.prepare(`${SELECT_COM_NOMES} ${comPrefixo(f)} ORDER BY ${ordem} LIMIT ? OFFSET ?`).all(...f.args, limite, (pagina - 1) * limite);
  return { total, pagina, limite, linhas };
}

/** Quadro: todas as abertas + as encerradas dos últimos 30 dias, urgentes no topo de cada coluna. */
function quadro(q) {
  const f = filtros({ ...q, situacao: undefined });
  const extra = `(d.etapa IN ${ABERTOS} OR d.resolvido_em >= strftime('%Y-%m-%dT%H:%M:%fZ','now','-30 days'))`;
  const where = f.sql ? `${comPrefixo(f)} AND ${extra}` : `WHERE ${extra}`;
  const linhas = db.prepare(`${SELECT_COM_NOMES} ${where} ORDER BY ${PESO_PRIORIDADE}, d.prazo IS NULL, d.prazo, d.criado_em LIMIT 1000`).all(...f.args);
  return linhas;
}

/** Cards do topo da tela de demandas. */
function contadores() {
  const hoje = hojeBR();
  const inicioMes = new Date(hoje.slice(0, 8) + "01T00:00:00-03:00").toISOString();
  return db.prepare(`SELECT SUM(etapa IN ${ABERTOS}) em_aberto, SUM(etapa IN ${ABERTOS} AND prioridade = 'urgente') urgentes,
      SUM(etapa IN ${ABERTOS} AND prazo IS NOT NULL AND prazo < ?) atrasadas,
      SUM(etapa = 'resolvido' AND resolvido_em >= ?) resolvidas_mes,
      SUM(etapa = 'resolvido' AND resolvido_em >= ? AND (prazo IS NULL OR substr(resolvido_em, 1, 10) <= prazo)) resolvidas_mes_no_prazo,
      SUM(criado_em >= strftime('%Y-%m-%dT%H:%M:%fZ','now','-7 days')) novas_semana
    FROM demandas`).get(hoje, inicioMes, inicioMes);
}

/** Relatório CSV (separador ; e BOM para abrir direto no Excel em português). */
function csv(q) {
  const f = filtros(q);
  const linhas = db.prepare(`${SELECT_COM_NOMES} ${comPrefixo(f)} ORDER BY d.criado_em DESC`).all(...f.args);
  const col = ["Protocolo", "Data", "Status", "Nº Indicação", "Bairro", "Endereço/Referência", "Categoria", "Descrição", "Nome", "WhatsApp", "E-mail", "Latitude", "Longitude",
    "Etapa", "Título", "Tipo", "Órgão", "Prioridade", "Responsável", "Prazo", "Origem"];
  const esc = (v) => { const s = v == null ? "" : String(v); return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const dataBR = (iso) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });
  const corpo = linhas.map((d) => [d.protocolo, dataBR(d.criado_em), STATUS[d.status]?.nome || d.status, d.numero_indicacao, d.bairro, d.logradouro,
    CATEGORIAS[d.categoria]?.nome || d.categoria, d.descricao, d.nome, d.whatsapp, d.email, d.latitude, d.longitude,
    ETAPAS[d.etapa]?.nome || d.etapa, d.titulo, d.tipo_nome, d.orgao_nome, PRIORIDADES[d.prioridade]?.nome, d.responsavel_nome, d.prazo ? d.prazo.split("-").reverse().join("/") : "", d.origem].map(esc).join(";"));
  return "﻿" + [col.join(";"), ...corpo].join("\r\n");
}

function historico(demandaId) {
  return db.prepare("SELECT criado_em, status, nota, usuario, tipo FROM historico WHERE demanda_id = ? ORDER BY id").all(demandaId)
    .map((h) => ({ ...h, status_nome: nomeEtapa(h.status) }));
}

function tarefas(demandaId) {
  return db.prepare("SELECT tipo, status, tentativas, ultimo_erro, concluido_em FROM tarefas WHERE demanda_id = ? ORDER BY id").all(demandaId);
}

module.exports = { resumo, listar, quadro, contadores, csv, historico, tarefas, filtros, hojeBR };
