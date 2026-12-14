"use strict";
/**
 * Importação de munícipes (Excel/CSV) em 3 passos:
 *  1. analisar: lê o arquivo, sugere qual coluna é o quê e mostra uma amostra;
 *  2. prévia: aplica o mapeamento e classifica cada linha (novo, duplicado, inválido);
 *  3. confirmar: grava (duplicados: mesclar ou ignorar) e devolve o relatório.
 * Duplicado = mesmo telefone normalizado OU mesmo nome + nascimento, no banco ou repetido no próprio arquivo.
 * O arquivo fica só na memória por 30 minutos (nada é gravado em disco).
 */
const crypto = require("node:crypto");
const { db, transacao } = require("./db");
const { lerPlanilha } = require("./planilha");
const M = require("./municipes");
const { modoDemonstracao } = require("./modo");

const CAMPOS = {
  nome: { nome: "Nome", obrigatorio: true, pistas: ["nome", "name", "munícipe", "municipe", "pessoa", "cidadão"] },
  telefone: { nome: "Telefone / WhatsApp", pistas: ["telefone", "celular", "whatsapp", "fone", "tel", "contato", "zap"] },
  email: { nome: "E-mail", pistas: ["email", "e-mail", "correio"] },
  nascimento: { nome: "Data de nascimento", pistas: ["nascimento", "aniversário", "aniversario", "data nasc", "nasc", "dt nasc"] },
  endereco: { nome: "Endereço", pistas: ["endereço", "endereco", "rua", "logradouro"] },
  bairro: { nome: "Bairro", pistas: ["bairro", "região", "regiao", "vila", "jardim"] },
  etiquetas: { nome: "Etiquetas", pistas: ["etiqueta", "tag", "grupo", "categoria", "segmento"] },
  observacoes: { nome: "Observações", pistas: ["observa", "obs", "nota", "comentário"] },
};

const sessoes = new Map(); // token → { linhas, cabecalho, nome, criada }
const VALIDADE_MS = 30 * 60000;
const MAX_LINHAS = 20000;

function limparSessoes() { const agora = Date.now(); for (const [k, v] of sessoes) if (agora - v.criada > VALIDADE_MS) sessoes.delete(k); }

function sessao(token) {
  limparSessoes();
  const s = sessoes.get(String(token || ""));
  if (!s) throw Object.assign(new Error("A importação expirou. Envie o arquivo de novo."), { status: 410 });
  return s;
}

function analisar(buf, nomeArquivo) {
  const linhas = lerPlanilha(buf, nomeArquivo);
  if (linhas.length < 2) throw Object.assign(new Error("A planilha precisa ter uma linha de títulos e pelo menos uma pessoa."), { status: 422 });
  if (linhas.length > MAX_LINHAS + 1) throw Object.assign(new Error(`Planilha grande demais (máximo ${MAX_LINHAS} linhas por vez).`), { status: 413 });
  const cabecalho = linhas[0].map((c, i) => String(c || "").trim() || `Coluna ${i + 1}`);
  const corpo = linhas.slice(1).map((l) => cabecalho.map((_, i) => String(l[i] ?? "").trim()));
  const sugestao = {};
  const usadas = new Set();
  for (const [campo, def] of Object.entries(CAMPOS)) {
    const i = cabecalho.findIndex((c, idx) => !usadas.has(idx) && def.pistas.some((p) => M.semAcento(c).includes(M.semAcento(p))));
    if (i >= 0) { sugestao[campo] = i; usadas.add(i); }
  }
  const token = crypto.randomBytes(16).toString("hex");
  sessoes.set(token, { linhas: corpo, cabecalho, nome: nomeArquivo, criada: Date.now() });
  return { token, arquivo: nomeArquivo, colunas: cabecalho, total: corpo.length, amostra: corpo.slice(0, 5), sugestao,
           campos: Object.fromEntries(Object.entries(CAMPOS).map(([k, v]) => [k, { nome: v.nome, obrigatorio: !!v.obrigatorio }])) };
}

/** Converte uma linha da planilha em dados de munícipe (ou erro). */
function converter(linha, mapa) {
  const bruto = {};
  for (const campo of Object.keys(CAMPOS)) {
    const i = mapa[campo];
    if (i !== undefined && i !== null && i !== "" && Number(i) >= 0) bruto[campo] = linha[Number(i)] ?? "";
  }
  const problemas = [];
  const nome = String(bruto.nome || "").replace(/\s+/g, " ").trim().slice(0, 120);
  if (nome.length < 3) return { erro: "sem nome" };
  const d = { nome };
  if (bruto.telefone) { const t = require("./telefone").normalizarTelefone(bruto.telefone); if (t) d.telefone = t; else problemas.push("telefone inválido (ignorado)"); }
  if (bruto.email) { const e = String(bruto.email).trim().toLowerCase(); if (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)) d.email = e.slice(0, 120); else problemas.push("e-mail inválido (ignorado)"); }
  if (bruto.nascimento) { const n = M.normalizarData(bruto.nascimento); if (n) d.nascimento = n; else problemas.push("data de nascimento inválida (ignorada)"); }
  for (const [k, max] of [["endereco", 200], ["bairro", 80], ["observacoes", 2000]]) if (bruto[k]) d[k] = String(bruto[k]).trim().slice(0, max);
  d.etiquetas = JSON.stringify(M.etiquetasDe(bruto.etiquetas || ""));
  return { dados: d, problemas };
}

/** Classifica todas as linhas sem gravar nada. */
function classificar(s, mapa, etiquetaExtra) {
  if (mapa.nome === undefined || mapa.nome === "" || mapa.nome === null) throw Object.assign(new Error("Escolha a coluna do nome."), { status: 422 });
  const vistosTel = new Map(), vistosNomeNasc = new Map();
  return s.linhas.map((linha, i) => {
    const n = i + 2; // número da linha como aparece no Excel
    const c = converter(linha, mapa);
    if (c.erro) return { linha: n, situacao: "invalido", motivo: c.erro };
    const d = c.dados;
    if (etiquetaExtra) d.etiquetas = JSON.stringify(M.etiquetasDe([...JSON.parse(d.etiquetas), etiquetaExtra]));
    const chaveNN = d.nascimento ? M.semAcento(d.nome) + "|" + d.nascimento : null;
    const repetida = (d.telefone && vistosTel.get(d.telefone)) || (chaveNN && vistosNomeNasc.get(chaveNN));
    if (repetida) return { linha: n, situacao: "repetido", motivo: `repete a linha ${repetida}`, dados: d, problemas: c.problemas };
    if (d.telefone) vistosTel.set(d.telefone, n);
    if (chaveNN) vistosNomeNasc.set(chaveNN, n);
    const dup = M.duplicadoDe(d);
    if (dup) return { linha: n, situacao: "duplicado", motivo: `já cadastrado (${dup.motivo})`, existente: { id: dup.municipe.id, nome: dup.municipe.nome }, dados: d, problemas: c.problemas };
    return { linha: n, situacao: "novo", dados: d, problemas: c.problemas };
  });
}

function previa(token, mapa, etiquetaExtra) {
  const s = sessao(token);
  const itens = classificar(s, mapa, etiquetaExtra);
  const conta = (x) => itens.filter((i) => i.situacao === x).length;
  return {
    total: itens.length, novos: conta("novo"), duplicados: conta("duplicado"), repetidos: conta("repetido"), invalidos: conta("invalido"),
    com_avisos: itens.filter((i) => i.problemas?.length).length,
    itens: itens.slice(0, 300).map((i) => ({ linha: i.linha, situacao: i.situacao, motivo: i.motivo, existente: i.existente, problemas: i.problemas,
      nome: i.dados?.nome, telefone: i.dados?.telefone, nascimento: i.dados?.nascimento, bairro: i.dados?.bairro })),
  };
}

/** Grava. duplicados: "mesclar" (completa o cadastro existente) ou "ignorar". */
function confirmar(token, mapa, { duplicados = "ignorar", etiqueta = "" } = {}, usuario) {
  const s = sessao(token);
  const extra = String(etiqueta || "").trim().slice(0, 30);
  const itens = classificar(s, mapa, extra);
  const r = { criados: 0, mesclados: 0, ignorados: 0, invalidos: 0, repetidos: 0, linhas_com_erro: [] };
  transacao(() => {
    const ins = db.prepare(`INSERT INTO municipes (nome, telefone, email, endereco, bairro, nascimento, etiquetas, observacoes, origem, demo, criado_por)
                            VALUES (?,?,?,?,?,?,?,?, 'importacao', ?, ?)`);
    for (const i of itens) {
      if (i.situacao === "invalido") { r.invalidos++; r.linhas_com_erro.push({ linha: i.linha, motivo: i.motivo }); continue; }
      if (i.situacao === "repetido") { r.repetidos++; continue; }
      if (i.situacao === "duplicado") {
        if (duplicados === "mesclar") { M.mesclar(M.buscar(i.existente.id), i.dados); r.mesclados++; } else r.ignorados++;
        continue;
      }
      const d = i.dados;
      ins.run(d.nome, d.telefone ?? null, d.email ?? null, d.endereco ?? null, d.bairro ?? null, d.nascimento ?? null, d.etiquetas, d.observacoes ?? null,
              modoDemonstracao() ? 1 : 0, usuario?.id ?? null);
      r.criados++;
    }
  });
  sessoes.delete(String(token));
  r.linhas_com_erro = r.linhas_com_erro.slice(0, 100);
  return { ...r, arquivo: s.nome, total: itens.length };
}

module.exports = { analisar, previa, confirmar, CAMPOS };
