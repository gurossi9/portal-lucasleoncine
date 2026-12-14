"use strict";
/**
 * Fase 11: ações propostas pelo Assistente. Nada acontece sem "Confirmar"; tudo que foi confirmado pode ser desfeito.
 *   criar_demandas  lança demandas em lote (pedidos ditados, abaixo-assinado lido de PDF/planilha);
 *                   desfazer apaga as demandas que ainda não foram mexidas (e os munícipes criados só para elas);
 *   mudar_etapa     muda a etapa de uma demanda; desfazer volta para a etapa anterior (se ninguém mexeu depois).
 * Só quem propôs vê e confirma a própria ação; a permissão do módulo é conferida de novo ao confirmar e ao desfazer.
 */
const fs = require("node:fs");
const { db } = require("../db");
const { pode } = require("../permissoes");
const { ETAPAS } = require("../catalogo");

const erro = (status, msg) => Object.assign(new Error(msg), { status });
const limpar = (v, max) => String(v ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").replace(/\s+/g, " ").trim().slice(0, max);
const MAX_ITENS = 500;
const PERMISSAO = { criar_demandas: ["demandas", "criar"], mudar_etapa: ["demandas", "editar"] };

/** Tipo de demanda para um assunto livre ("saúde", "iluminação"…); sem correspondência, o tipo "Outros" (ou o primeiro ativo). */
function tipoPara(assunto) {
  const F = require("./ferramentas");
  if (assunto) {
    const r = F.resolverAssunto(assunto);
    if (r?.tipos?.length) return db.prepare("SELECT id, nome FROM tipos_demanda WHERE id = ?").get(r.tipos[0]);
    if (r?.categorias?.length) {
      const t = db.prepare("SELECT id, nome FROM tipos_demanda WHERE categoria = ? AND ativo = 1 ORDER BY ordem, id LIMIT 1").get(r.categorias[0]);
      if (t) return t;
    }
  }
  return db.prepare("SELECT id, nome FROM tipos_demanda WHERE ativo = 1 ORDER BY (categoria = 'outros') DESC, ordem, id LIMIT 1").get() || null;
}

function normalizarItens(dados) {
  const comum = limpar(dados.assunto, 80);
  const itens = (Array.isArray(dados.itens) ? dados.itens : []).slice(0, MAX_ITENS).map((i, n) => {
    const it = { n: n + 1, nome: limpar(i.nome, 120), telefone: limpar(i.telefone, 40), bairro: limpar(i.bairro, 80), endereco: limpar(i.endereco, 200),
      descricao: limpar(i.descricao, 3000), assunto: limpar(i.assunto, 80) || comum };
    const t = tipoPara(it.assunto);
    it.tipo_id = t?.id ?? null; it.tipo = t?.nome ?? null;
    it.avisos = [!it.descricao || it.descricao.length < 5 ? "sem descrição" : null, !it.bairro ? "sem bairro" : null, !it.nome ? "sem nome" : null].filter(Boolean);
    return it;
  }).filter((i) => i.descricao || i.nome);
  if (!itens.length) throw erro(422, "Nenhum pedido encontrado para lançar.");
  return itens;
}

/** Cria a proposta (status "proposta"). Chamado pelas ferramentas propor_* e pela leitura de arquivo. */
function propor(tipo, dados, ctx) {
  if (!PERMISSAO[tipo]) return { erro: "Ação desconhecida." };
  if (!pode(ctx.usuario, ...PERMISSAO[tipo])) return { erro: "Seu perfil não pode fazer esta ação." };
  let resumo, guardar;
  if (tipo === "mudar_etapa") {
    const d = db.prepare("SELECT id, protocolo, etapa FROM demandas WHERE protocolo = ?").get(String(dados.protocolo || "").toUpperCase().trim());
    if (!d) return { erro: `Demanda ${dados.protocolo} não encontrada.` };
    if (!ETAPAS[dados.etapa]) return { erro: "Etapa inválida." };
    if (d.etapa === dados.etapa) return { erro: `A demanda já está em ${ETAPAS[d.etapa].nome}.` };
    guardar = { protocolo: d.protocolo, demanda_id: d.id, de: d.etapa, etapa: dados.etapa, nota: limpar(dados.nota, 500) || null };
    resumo = `Mudar ${d.protocolo} de ${ETAPAS[d.etapa].nome} para ${ETAPAS[dados.etapa].nome}`;
  } else {
    let itens;
    try { itens = normalizarItens(dados); } catch (e) { return { erro: e.message }; }
    guardar = { origem: dados.origem || "assistente", arquivo: dados.arquivo || null, assunto: limpar(dados.assunto, 80) || null,
      bairro_sugerido: limpar(dados.bairro_sugerido, 80) || null, itens };
    resumo = `Lançar ${itens.length} demanda${itens.length > 1 ? "s" : ""}${dados.arquivo ? ` do arquivo ${dados.arquivo}` : ""}`;
  }
  const id = Number(db.prepare("INSERT INTO acoes_assistente (conversa_id, usuario_id, tipo, resumo, dados) VALUES (?,?,?,?,?)")
    .run(ctx.conversaId ?? null, ctx.usuario.id, tipo, resumo, JSON.stringify(guardar)).lastInsertRowid);
  // para a IA vai só o resumo (a lista com nomes fica no servidor e na tela de quem propôs)
  return { proposta_id: id, resumo, situacao: "Aguardando o usuário clicar em Confirmar. Nada foi gravado ainda.", cartao: { tipo: "acao", id } };
}

function buscarDoUsuario(id, usuario) {
  const a = db.prepare("SELECT * FROM acoes_assistente WHERE id = ?").get(Number(id));
  if (!a || a.usuario_id !== usuario.id) throw erro(404, "Ação não encontrada.");
  return a;
}

function paraApi(a) {
  if (!a) return null;
  const dados = JSON.parse(a.dados), resultado = a.resultado ? JSON.parse(a.resultado) : null;
  return { id: a.id, tipo: a.tipo, resumo: a.resumo, status: a.status, dados, resultado, criado_em: a.criado_em, executada_em: a.executada_em,
    desfeita_em: a.desfeita_em, pode_desfazer: a.status === "executada" };
}

/* ----------------------------- Confirmar ----------------------------- */
function confirmar(id, usuario, opcoes = {}) {
  const a = buscarDoUsuario(id, usuario);
  if (a.status !== "proposta") throw erro(409, a.status === "executada" ? "Esta ação já foi confirmada." : "Esta ação não está mais disponível.");
  if (!pode(usuario, ...PERMISSAO[a.tipo])) throw erro(403, "Seu perfil não pode fazer esta ação.");
  // marca antes de executar: dois cliques seguidos não lançam em dobro
  if (db.prepare("UPDATE acoes_assistente SET status = 'executada', executada_em = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND status = 'proposta'").run(a.id).changes !== 1)
    throw erro(409, "Esta ação já foi confirmada.");
  const dados = JSON.parse(a.dados);
  let resultado;
  try {
    resultado = a.tipo === "mudar_etapa" ? executarEtapa(a, dados, usuario) : executarCriacao(a, dados, usuario, opcoes);
  } catch (e) {
    db.prepare("UPDATE acoes_assistente SET status = 'proposta', executada_em = NULL WHERE id = ?").run(a.id);
    throw e;
  }
  db.prepare("UPDATE acoes_assistente SET resultado = ? WHERE id = ?").run(JSON.stringify(resultado), a.id);
  return paraApi(buscarDoUsuario(a.id, usuario));
}

function executarEtapa(a, d, usuario) {
  const D = require("../demandas");
  const atual = D.buscarPorId(d.demanda_id);
  if (!atual) throw erro(404, "A demanda não existe mais.");
  const nota = [d.nota, `(pelo Assistente, ação #${a.id})`].filter(Boolean).join(" ");
  D.editarDemanda(atual.id, { etapa: d.etapa, nota }, usuario);
  return { demanda_id: atual.id, protocolo: atual.protocolo, etapa_anterior: atual.etapa, etapa: d.etapa };
}

function executarCriacao(a, d, usuario, { selecionados, tipo_id, bairro } = {}) {
  const D = require("../demandas"), M = require("../municipes");
  const escolher = Array.isArray(selecionados) ? new Set(selecionados.map(Number)) : null;
  const tipoComum = tipo_id ? db.prepare("SELECT id, nome FROM tipos_demanda WHERE id = ?").get(Number(tipo_id)) : null;
  if (tipo_id && !tipoComum) throw erro(422, "Tipo de demanda inválido.");
  const criadas = [], municipesNovos = [], falhas = [];
  for (const it of d.itens) {
    if (escolher && !escolher.has(it.n)) continue;
    const tipoId = tipoComum?.id || it.tipo_id;
    const b = it.bairro || limpar(bairro, 80) || d.bairro_sugerido || "";
    const titulo = limpar(`${tipoComum?.nome || it.tipo || "Pedido"}${b ? ` — ${b}` : ""}`, 140);
    const c = { titulo: titulo.length >= 4 ? titulo : "Pedido registrado pelo assistente", descricao: it.descricao.length >= 5 ? it.descricao : `Pedido de ${it.nome || "munícipe"}${d.arquivo ? ` (arquivo ${d.arquivo})` : ""}.`,
      tipo_id: tipoId, bairro: b, logradouro: it.endereco, origem: d.arquivo ? "importacao" : "presencial" };
    let novo = false;
    if (it.nome && it.nome.length >= 3) {
      let mun = { nome: it.nome, telefone: it.telefone, bairro: b, endereco: it.endereco };
      try { M.validar(mun); } catch { mun = { nome: it.nome, bairro: b, endereco: it.endereco }; } // telefone ilegível: cadastra sem ele
      try { const v = M.validar(mun); novo = !M.duplicadoDe(v); c.municipe_novo = mun; } catch { /* sem munícipe */ }
    }
    try {
      const dem = D.criarDemandaPainel(c, usuario);
      db.prepare("UPDATE historico SET nota = COALESCE(nota, '') || ? WHERE demanda_id = ?").run(` · pelo Assistente (ação #${a.id})`, dem.id);
      criadas.push({ id: dem.id, protocolo: dem.protocolo, n: it.n });
      if (novo && dem.municipe_id) municipesNovos.push(dem.municipe_id);
    } catch (e) { falhas.push({ n: it.n, erro: String(e.message).slice(0, 160) }); }
  }
  if (!criadas.length) throw erro(422, falhas[0]?.erro || "Nenhuma demanda selecionada.");
  return { criadas, municipes_novos: [...new Set(municipesNovos)], falhas };
}

/* ----------------------------- Desfazer ----------------------------- */
function desfazer(id, usuario) {
  const a = buscarDoUsuario(id, usuario);
  if (a.status !== "executada") throw erro(409, "Só dá para desfazer uma ação confirmada.");
  if (!pode(usuario, ...PERMISSAO[a.tipo])) throw erro(403, "Seu perfil não pode desfazer esta ação.");
  const r = JSON.parse(a.resultado || "{}");
  let relatorio;
  if (a.tipo === "mudar_etapa") {
    const D = require("../demandas");
    const atual = D.buscarPorId(r.demanda_id);
    if (!atual) throw erro(409, "A demanda não existe mais.");
    if (atual.etapa !== r.etapa) throw erro(409, `Não dá para desfazer: a demanda já mudou para ${ETAPAS[atual.etapa]?.nome || atual.etapa} depois.`);
    D.editarDemanda(atual.id, { etapa: r.etapa_anterior, nota: `Desfeito pelo Assistente (ação #${a.id})` }, usuario);
    relatorio = { voltou_para: r.etapa_anterior };
  } else {
    const apagadas = [], mantidas = [];
    for (const c of r.criadas || []) {
      const d = db.prepare("SELECT * FROM demandas WHERE id = ?").get(c.id);
      if (!d) continue;
      const mexida = d.etapa !== "recebido" || db.prepare("SELECT COUNT(*) n FROM historico WHERE demanda_id = ?").get(d.id).n > 1;
      if (mexida) { mantidas.push(d.protocolo); continue; }
      for (const arq of [d.documento_docx, d.documento_pdf, d.foto_arquivo]) if (arq) { try { fs.rmSync(arq, { force: true }); } catch { /* ok */ } }
      db.prepare("DELETE FROM demandas WHERE id = ?").run(d.id);
      apagadas.push(d.protocolo);
    }
    let municipes = 0;
    for (const m of r.municipes_novos || []) {
      const usado = db.prepare("SELECT COUNT(*) n FROM demandas WHERE municipe_id = ?").get(m).n;
      if (!usado) municipes += db.prepare("DELETE FROM municipes WHERE id = ?").run(m).changes;
    }
    relatorio = { apagadas, mantidas, municipes_apagados: municipes };
  }
  db.prepare("UPDATE acoes_assistente SET status = 'desfeita', desfeita_em = strftime('%Y-%m-%dT%H:%M:%fZ','now'), resultado = ? WHERE id = ?")
    .run(JSON.stringify({ ...r, desfeito: relatorio }), a.id);
  return paraApi(buscarDoUsuario(a.id, usuario));
}

function descartar(id, usuario) {
  const a = buscarDoUsuario(id, usuario);
  if (a.status !== "proposta") throw erro(409, "Esta ação não está mais pendente.");
  db.prepare("UPDATE acoes_assistente SET status = 'descartada' WHERE id = ?").run(a.id);
  return paraApi(buscarDoUsuario(a.id, usuario));
}

module.exports = { propor, confirmar, desfazer, descartar, paraApi, buscarDoUsuario, tipoPara, normalizarItens, MAX_ITENS };
