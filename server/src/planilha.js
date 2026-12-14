"use strict";
/**
 * Leitura de planilhas sem bibliotecas: CSV (separador ; , ou tab, com aspas) e Excel .xlsx
 * (um .xlsx é um zip com XML dentro; o zlib do Node descompacta). Lê só a primeira aba.
 * Devolve uma matriz de linhas (arrays de texto).
 */
const zlib = require("node:zlib");

/* ------------------------------ CSV ------------------------------ */
function lerCsv(texto) {
  let t = texto.replace(/^﻿/, "");
  const primeira = t.split(/\r?\n/, 1)[0] || "";
  const sep = [";", ",", "\t"].map((s) => [s, primeira.split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
  const linhas = []; let linha = [], campo = "", aspas = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (aspas) {
      if (c === '"') { if (t[i + 1] === '"') { campo += '"'; i++; } else aspas = false; }
      else campo += c;
    } else if (c === '"' && campo === "") aspas = true;
    else if (c === sep) { linha.push(campo); campo = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && t[i + 1] === "\n") i++;
      linha.push(campo); linhas.push(linha); linha = []; campo = "";
    } else campo += c;
  }
  if (campo !== "" || linha.length) { linha.push(campo); linhas.push(linha); }
  return linhas.filter((l) => l.some((c) => c.trim() !== ""));
}

/** Texto do CSV: UTF-8; se tiver caracteres inválidos, tenta Latin-1 (Excel antigo em português). */
function decodificar(buf) {
  const utf = buf.toString("utf8");
  return utf.includes("�") ? buf.toString("latin1") : utf;
}

/* ------------------------------ ZIP (só leitura) ------------------------------ */
function lerZip(buf) {
  let fim = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { fim = i; break; }
  if (fim < 0) throw new Error("Arquivo não é um .xlsx válido.");
  const total = buf.readUInt16LE(fim + 10);
  let p = buf.readUInt32LE(fim + 16);
  const arquivos = {};
  for (let n = 0; n < total; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error("Arquivo .xlsx corrompido.");
    const metodo = buf.readUInt16LE(p + 10), comprimido = buf.readUInt32LE(p + 20);
    const lenNome = buf.readUInt16LE(p + 28), lenExtra = buf.readUInt16LE(p + 30), lenComent = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const nome = buf.slice(p + 46, p + 46 + lenNome).toString("utf8");
    arquivos[nome] = () => {
      const ini = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const dados = buf.slice(ini, ini + comprimido);
      if (metodo === 0) return dados;
      if (metodo === 8) return zlib.inflateRawSync(dados, { maxOutputLength: 64 * 1024 * 1024 });
      throw new Error("Compactação do .xlsx não suportada.");
    };
    p += 46 + lenNome + lenExtra + lenComent;
  }
  return arquivos;
}

/* ------------------------------ XLSX ------------------------------ */
const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const desescapar = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) =>
  e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENT[e] ?? m);
const textos = (xml) => [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => desescapar(m[1])).join("");

function colunaIndice(ref) {
  const letras = ref.match(/^[A-Z]+/)[0];
  let n = 0; for (const l of letras) n = n * 26 + (l.charCodeAt(0) - 64);
  return n - 1;
}

function lerXlsx(buf) {
  const z = lerZip(buf);
  const compart = z["xl/sharedStrings.xml"] ? [...z["xl/sharedStrings.xml"]().toString("utf8").matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textos(m[1])) : [];
  // primeira aba na ordem do livro
  let caminho = "xl/worksheets/sheet1.xml";
  if (z["xl/workbook.xml"] && z["xl/_rels/workbook.xml.rels"]) {
    const rid = z["xl/workbook.xml"]().toString("utf8").match(/<sheet\b[^>]*\br:id="([^"]+)"/)?.[1];
    const alvo = rid && z["xl/_rels/workbook.xml.rels"]().toString("utf8").match(new RegExp(`<Relationship\\b[^>]*Id="${rid}"[^>]*Target="([^"]+)"`))?.[1];
    if (alvo) caminho = alvo.startsWith("/") ? alvo.slice(1) : "xl/" + alvo.replace(/^\.\//, "");
  }
  if (!z[caminho]) throw new Error("Não encontrei a planilha dentro do arquivo.");
  const xml = z[caminho]().toString("utf8");
  const linhas = [];
  for (const m of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const linha = [];
    for (const c of m[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = c[1], corpo = c[2] || "";
      const ref = attrs.match(/\br="([A-Z]+\d+)"/)?.[1];
      const tipo = attrs.match(/\bt="(\w+)"/)?.[1];
      let v = corpo.match(/<v>([\s\S]*?)<\/v>/)?.[1];
      if (tipo === "s") v = compart[Number(v)] ?? "";
      else if (tipo === "inlineStr") v = textos(corpo);
      else v = v !== undefined ? desescapar(v) : "";
      linha[ref ? colunaIndice(ref) : linha.length] = v;
    }
    linhas.push(Array.from(linha, (x) => x ?? ""));
  }
  return linhas.filter((l) => l.some((c) => String(c).trim() !== ""));
}

/** Detecta pelo conteúdo: .xlsx começa com "PK". .xls antigo não é suportado (salvar como .xlsx ou CSV). */
function lerPlanilha(buf, nome = "") {
  if (buf[0] === 0x50 && buf[1] === 0x4b) return lerXlsx(buf);
  if (buf[0] === 0xd0 && buf[1] === 0xcf) throw Object.assign(new Error("Arquivo .xls antigo: abra no Excel e salve como .xlsx ou CSV."), { status: 415 });
  if (/\.(pdf|docx?)$/i.test(nome)) throw Object.assign(new Error("Envie uma planilha (.xlsx ou .csv)."), { status: 415 });
  return lerCsv(decodificar(buf));
}

module.exports = { lerPlanilha, lerCsv, lerXlsx };
