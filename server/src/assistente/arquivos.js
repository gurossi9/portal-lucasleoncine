"use strict";
/**
 * Fase 11: lê um PDF ou planilha (abaixo-assinado, lista de pedidos) e separa os pedidos para lançar em lote.
 * A leitura é feita aqui no servidor, SEM IA: nomes, telefones e endereços do arquivo nunca vão para o provedor de IA.
 *   planilha (.xlsx/.csv): a linha de títulos diz o que é cada coluna (nome, telefone, bairro, endereço, pedido, assunto);
 *   PDF com texto: `pdftotext -layout` (poppler-utils, instalado no Docker); acha a linha de títulos da tabela
 *                  e corta as colunas pela posição; o texto antes da tabela vira a descrição comum (o pedido do abaixo-assinado).
 * PDF escaneado (só imagem) não tem texto: a pessoa recebe a orientação de mandar planilha.
 * Colunas de CPF, RG e assinatura são ignoradas (não são guardadas).
 */
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { lerPlanilha } = require("../planilha");

const erro = (status, msg) => Object.assign(new Error(msg), { status });
const chave = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const MAX_BYTES = 10 * 1024 * 1024;

const COLUNAS = {
  nome: ["nome", "assinante", "morador", "municipe", "cidadao", "pessoa"],
  telefone: ["telefone", "celular", "whatsapp", "fone", "contato", "tel"],
  bairro: ["bairro", "regiao", "vila", "jardim"],
  endereco: ["endereco", "rua", "logradouro", "local"],
  descricao: ["pedido", "descricao", "solicitacao", "reclamacao", "demanda", "problema", "observacao", "obs"],
  assunto: ["assunto", "tipo", "categoria", "tema"],
};
const IGNORAR = ["cpf", "rg", "assinatura", "documento", "identidade"];

/** Índice de cada campo a partir da linha de títulos (null = não é título). */
function mapearCabecalho(celulas) {
  const mapa = {}, usadas = new Set();
  const ks = celulas.map(chave);
  for (const [campo, pistas] of Object.entries(COLUNAS)) {
    const i = ks.findIndex((k, idx) => !usadas.has(idx) && k && !IGNORAR.some((p) => k.split(" ").includes(p)) && pistas.some((p) => k === p || k.startsWith(p + " ") || k.split(" ").includes(p)));
    if (i >= 0) { mapa[campo] = i; usadas.add(i); }
  }
  return mapa.nome != null || mapa.descricao != null ? mapa : null;
}

const linhaVazia = (l) => !l.some((c) => String(c || "").trim());
function itensDe(linhas, mapa) {
  return linhas.filter((l) => !linhaVazia(l)).map((l) => {
    const v = (campo) => (mapa[campo] != null ? String(l[mapa[campo]] ?? "").trim() : "");
    return { nome: v("nome").replace(/^\d+[.)-]?\s+/, ""), telefone: v("telefone"), bairro: v("bairro"), endereco: v("endereco"), descricao: v("descricao"), assunto: v("assunto") };
  }).filter((i) => (i.nome && /[a-zà-ú]{2}/i.test(i.nome)) || i.descricao);
}

function daPlanilha(buf, nome) {
  const linhas = lerPlanilha(buf, nome);
  const inicio = linhas.slice(0, 10).findIndex((l) => mapearCabecalho(l));
  if (inicio < 0) throw erro(422, "Não achei a linha de títulos. A planilha precisa ter colunas como Nome, Telefone, Bairro e Pedido.");
  const mapa = mapearCabecalho(linhas[inicio]);
  return { itens: itensDe(linhas.slice(inicio + 1), mapa), texto_comum: "", colunas: Object.keys(mapa) };
}

function pdfParaTexto(buf) {
  const tmp = path.join(os.tmpdir(), `assistente-${process.pid}-${Date.now()}.pdf`);
  fs.writeFileSync(tmp, buf);
  return new Promise((ok, falha) => execFile("pdftotext", ["-layout", "-enc", "UTF-8", tmp, "-"], { timeout: 30000, maxBuffer: 20 * 1024 * 1024 }, (e, saida) => {
    fs.rmSync(tmp, { force: true });
    if (e) return falha(e.code === "ENOENT" ? erro(501, "Leitura de PDF indisponível neste servidor. Envie o arquivo como planilha (.xlsx ou .csv).") : erro(422, "Não consegui ler este PDF."));
    ok(saida);
  }));
}

/** Texto de PDF (layout preservado) → pedidos. Cabeçalho de tabela cortado pela posição das colunas. */
function doTextoPdf(texto) {
  const linhas = texto.replace(/\f/g, "\n").split(/\r?\n/);
  const celulasPorPosicao = (linha, inicios) => inicios.map((ini, i) => linha.slice(ini, inicios[i + 1] ?? undefined).trim());
  let cab = -1, inicios = null, mapa = null, titulos = null;
  for (let i = 0; i < linhas.length && cab < 0; i++) {
    const pedacos = [...linhas[i].matchAll(/\S+(?: \S+)*/g)];
    if (pedacos.length < 2) continue;
    const m = mapearCabecalho(pedacos.map((p) => p[0]));
    if (m && m.nome != null) { cab = i; mapa = m; titulos = pedacos.map((p) => chave(p[0])); inicios = pedacos.map((p, j) => (j === 0 ? 0 : p.index - 1)); }
  }
  const textoComum = (cab > 0 ? linhas.slice(0, cab) : []).join(" ").replace(/\s+/g, " ").trim().slice(0, 1500);
  if (cab >= 0) {
    const corpo = linhas.slice(cab + 1).filter((l) => l.trim() && !mapearCabecalho([...l.matchAll(/\S+(?: \S+)*/g)].map((p) => p[0]))); // cabeçalho repetido em cada página
    // célula que quebrou em duas linhas ("Maria Aparecida" / "da Silva"): a pessoa nova começa quando a coluna-âncora
    // (telefone, ou RG/CPF) tem número; as linhas sem número nela continuam a pessoa de cima
    const ancora = mapa.telefone ?? titulos.findIndex((t) => IGNORAR.slice(0, 2).some((p) => t.split(" ").includes(p)));
    const linhasTabela = [];
    for (const l of corpo) {
      const cel = celulasPorPosicao(l, inicios);
      const nova = ancora == null || ancora < 0 || (cel[ancora] || "").replace(/\D/g, "").length >= 4 || !linhasTabela.length;
      if (nova) linhasTabela.push(cel);
      else { const ult = linhasTabela[linhasTabela.length - 1]; cel.forEach((c, i) => { if (c) ult[i] = `${ult[i] || ""} ${c}`.trim(); }); }
    }
    return { itens: itensDe(linhasTabela, mapa), texto_comum: textoComum, colunas: Object.keys(mapa) };
  }
  // sem tabela: uma linha por pessoa, com telefone ("1. Maria da Silva (19) 99999-0000")
  const RE_TEL = /(\(?\d{2}\)?\s?)?9?\d{4}[-\s.]?\d{4}/;
  const itens = linhas.map((l) => l.trim()).filter((l) => RE_TEL.test(l)).map((l) => {
    const tel = l.match(RE_TEL)[0];
    const nome = l.slice(0, l.indexOf(tel)).replace(/^\d+[.)-]?\s+/, "").replace(/[-–|;,:]+\s*$/, "").trim();
    return { nome, telefone: tel, bairro: "", endereco: "", descricao: "", assunto: "" };
  }).filter((i) => /[a-zà-ú]{2,}\s+[a-zà-ú]{2,}/i.test(i.nome));
  return { itens, texto_comum: textoComum || linhas.join(" ").replace(/\s+/g, " ").trim().slice(0, 600), colunas: ["nome", "telefone"] };
}

async function ler(buf, nome) {
  if (!buf?.length) throw erro(422, "Arquivo vazio.");
  if (buf.length > MAX_BYTES) throw erro(413, "Arquivo grande demais (máximo 10 MB).");
  const ehPdf = buf.slice(0, 5).toString() === "%PDF-";
  let r;
  if (ehPdf) {
    const texto = await pdfParaTexto(buf);
    if (texto.replace(/\s/g, "").length < 20) throw erro(422, "Este PDF não tem texto (parece digitalizado/foto). Envie uma planilha ou um PDF gerado no computador.");
    r = doTextoPdf(texto);
  } else r = daPlanilha(buf, nome);
  if (!r.itens.length) throw erro(422, "Não encontrei pedidos no arquivo. Confira se há colunas como Nome e Pedido (ou uma pessoa por linha com telefone).");
  // descrição comum (texto do abaixo-assinado) para quem não tem pedido próprio
  if (r.texto_comum) for (const i of r.itens) if (!i.descricao) i.descricao = `Abaixo-assinado: ${r.texto_comum}`.slice(0, 3000);
  return { ...r, tipo: ehPdf ? "pdf" : "planilha", arquivo: String(nome || "arquivo").slice(0, 120) };
}

module.exports = { ler, doTextoPdf, daPlanilha, mapearCabecalho };
