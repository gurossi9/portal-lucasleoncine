"use strict";
/**
 * Fase 4: documentos legislativos (Indicação, Requerimento, Moção, Projeto de Lei e Ofício).
 *
 * Regras:
 *  - todo texto de IA (ou do rascunho automático) nasce como "rascunho";
 *  - só vira "pronto" quem está em "revisão" e com a confirmação explícita de quem revisou
 *    (fica registrado em revisado_por/revisado_em); mexer no texto de um documento pronto o
 *    devolve para "revisão";
 *  - "protocolado" exige número e trava o texto;
 *  - numeração por tipo e ano (numeracoes, tipo "doc_<tipo>"), dada ao ficar pronto, com ajuste manual
 *    sem repetir número no mesmo tipo e ano.
 *
 * Os dados das demandas vinculadas entram no rascunho só de forma agregada (categoria, bairro,
 * endereço e contagens). Nome, telefone e e-mail de munícipes nunca vão para a IA nem para o texto.
 */
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const config = require("../config");
const { db, transacao } = require("../db");
const C = require("../configuracoes");
const ia = require("../ia/provedor");
const { proximoNumero, anoBrasilia } = require("../numeracao");
const { CATEGORIAS } = require("../catalogo");
const { modoDemonstracao } = require("../modo");
const { dataExtenso, converterPdf } = require("./indicacao");

const exec = promisify(execFile);
const erro = (status, mensagem, extra = {}) => Object.assign(new Error(mensagem), { status, ...extra });
const limpar = (v, max) => String(v ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").replace(/\r\n?/g, "\n").trim().slice(0, max);
const agora = () => new Date().toISOString();

const PLENARIO = "Plenário Dr. Antônio A. Lobo, em {data}.";
const VOCATIVO_CASA = "Senhor Presidente,\nSenhores Vereadores,";

const TIPOS = {
  indicacao: {
    nome: "Indicação", ementa: "Indica", local: PLENARIO, vocativo: VOCATIVO_CASA,
    fecho: "Assim, sendo procedente o pedido, solicito providências para que, atendidas as formalidades de praxe, seja oficiado ao Senhor Prefeito Municipal, para que junto ao setor competente da Prefeitura seja atendida a indicação. É a Indicação.",
  },
  requerimento: {
    nome: "Requerimento", ementa: "Requer", local: PLENARIO, vocativo: VOCATIVO_CASA,
    fecho: "Requeiro, na forma regimental, que, ouvido o Plenário, seja oficiado conforme acima, encaminhando-se cópia deste Requerimento.",
  },
  mocao: {
    nome: "Moção", ementa: "Moção", local: PLENARIO, vocativo: VOCATIVO_CASA,
    fecho: "Requeiro, na forma regimental, que, aprovada esta Moção, dela se dê ciência aos interessados.",
  },
  projeto_lei: {
    nome: "Projeto de Lei", ementa: "Dispõe", local: PLENARIO, vocativo: "",
    fecho: "",
  },
  oficio: {
    nome: "Ofício", ementa: "", local: "{cidade}, {data}.", vocativo: "Prezado(a) Senhor(a),",
    fecho: "Certo de contar com sua atenção, renovo os votos de estima e consideração.\nAtenciosamente,",
  },
};

const STATUS = {
  rascunho: { nome: "Rascunho" },
  revisao: { nome: "Em revisão" },
  pronto: { nome: "Pronto para assinar" },
  protocolado: { nome: "Protocolado" },
};

const CAMPOS_TEXTO = { assunto: 200, destinatario: 400, ementa: 800, vocativo: 200, considerandos: 6000,
  dispositivo: 8000, justificativa: 8000, fecho: 1000, local_data: 200 };

/* ------------------------------ Textos padrão (editáveis em Dados do mandato) ------------------------------ */
function textosPadrao() {
  const salvos = C.ler("documentos_textos", {}) || {};
  return Object.fromEntries(Object.entries(TIPOS).map(([id, t]) => [id, {
    vocativo: salvos[id]?.vocativo ?? t.vocativo, fecho: salvos[id]?.fecho ?? t.fecho, local: salvos[id]?.local ?? t.local,
  }]));
}

function localData(tipo, data = new Date()) {
  return textosPadrao()[tipo].local.replace("{data}", dataExtenso(data)).replace("{cidade}", config.vereador.cidade);
}

/* ------------------------------ Modelos .docx ------------------------------ */
const pastaModelos = () => path.join(config.pastas.dados, "modelos");
const modeloPadrao = (tipo) => tipo === "indicacao" ? config.documento.modelo : path.join(config.pastas.templates, "documento.docx");
const modeloPersonalizado = (tipo) => path.join(pastaModelos(), `${tipo}.docx`);
const modeloDoTipo = (tipo) => fs.existsSync(modeloPersonalizado(tipo)) ? modeloPersonalizado(tipo) : modeloPadrao(tipo);

/* ------------------------------ Consultas ------------------------------ */
const SELECT = `SELECT d.*, a.nome autor_nome, r.nome revisado_por_nome,
  (SELECT COUNT(*) FROM documento_demandas x WHERE x.documento_id = d.id) n_demandas
  FROM documentos d LEFT JOIN usuarios a ON a.id = d.autor_id LEFT JOIN usuarios r ON r.id = d.revisado_por`;

const rotulo = (d) => `${TIPOS[d.tipo].nome}${d.numero ? ` nº ${d.numero}/${d.ano}` : " (sem número)"}`;

function paraApi(d) {
  if (!d) return null;
  return { ...d, tipo_nome: TIPOS[d.tipo].nome, status_nome: STATUS[d.status].nome, rotulo: rotulo(d),
    ia_info: d.ia_info ? JSON.parse(d.ia_info) : null };
}

function buscar(id) {
  const d = db.prepare(`${SELECT} WHERE d.id = ?`).get(Number(id));
  if (!d) return null;
  const r = paraApi(d);
  r.demandas = db.prepare(`SELECT m.id, m.protocolo, m.titulo, m.categoria, m.bairro, m.logradouro, m.etapa
    FROM documento_demandas x JOIN demandas m ON m.id = x.demanda_id WHERE x.documento_id = ? ORDER BY m.id`).all(d.id)
    .map((m) => ({ ...m, categoria_nome: CATEGORIAS[m.categoria]?.nome || m.categoria }));
  return r;
}

function listar(q = {}) {
  const onde = [], args = [];
  if (q.tipo && TIPOS[q.tipo]) { onde.push("d.tipo = ?"); args.push(q.tipo); }
  if (q.status && STATUS[q.status]) { onde.push("d.status = ?"); args.push(q.status); }
  if (/^\d{4}$/.test(q.ano || "")) { onde.push("d.ano = ?"); args.push(Number(q.ano)); }
  if (q.demanda) { onde.push("d.id IN (SELECT documento_id FROM documento_demandas WHERE demanda_id = ?)"); args.push(Number(q.demanda)); }
  if (q.busca) {
    const t = `%${String(q.busca).slice(0, 80)}%`;
    onde.push("(d.assunto LIKE ? OR d.ementa LIKE ? OR d.destinatario LIKE ? OR CAST(d.numero AS TEXT) = ?)");
    args.push(t, t, t, String(q.busca).trim());
  }
  const where = onde.length ? `WHERE ${onde.join(" AND ")}` : "";
  const itens = db.prepare(`${SELECT} ${where} ORDER BY d.atualizado_em DESC LIMIT 300`).all(...args).map(paraApi);
  const contagem = Object.fromEntries(Object.keys(STATUS).map((s) => [s, 0]));
  for (const r of db.prepare("SELECT status, COUNT(*) n FROM documentos GROUP BY status").all()) contagem[r.status] = r.n;
  return { itens, contagem };
}

/* ------------------------------ Dados do gabinete para o rascunho ------------------------------ */
/** Resumo das demandas vinculadas, sem dados pessoais, + contagens dos últimos 60 dias. */
function contextoDemandas(ids) {
  if (!ids.length) return { demandas: [], fatos: [] };
  const lista = db.prepare(`SELECT id, protocolo, titulo, categoria, bairro, logradouro, descricao, criado_em, nome, whatsapp, email
    FROM demandas WHERE id IN (${ids.map(() => "?").join(",")})`).all(...ids);
  const desde = new Date(Date.now() - 60 * 864e5).toISOString();
  const fatos = [];
  const vistos = new Set();
  for (const d of lista) {
    const cat = CATEGORIAS[d.categoria]?.nome || d.categoria;
    if (!vistos.has(d.categoria)) {
      vistos.add(d.categoria);
      const n = db.prepare("SELECT COUNT(*) n FROM demandas WHERE categoria = ? AND criado_em >= ?").get(d.categoria, desde).n;
      fatos.push(`${n} demanda${n === 1 ? "" : "s"} de "${cat}" registrada${n === 1 ? "" : "s"} no gabinete nos últimos 60 dias`);
    }
    const chave = `${d.categoria}|${d.bairro}`;
    if (!vistos.has(chave)) {
      vistos.add(chave);
      const n = db.prepare("SELECT COUNT(*) n FROM demandas WHERE categoria = ? AND bairro = ? AND criado_em >= ?").get(d.categoria, d.bairro, desde).n;
      fatos.push(`${n} dessas no bairro ${d.bairro}`);
    }
  }
  return {
    demandas: lista.map((d) => ({ protocolo: d.protocolo, assunto: d.titulo || CATEGORIAS[d.categoria]?.nome || d.categoria,
      categoria: CATEGORIAS[d.categoria]?.nome || d.categoria, bairro: d.bairro, endereco: d.logradouro,
      relato: String(d.descricao || "").slice(0, 400) })),
    fatos,
    privado: lista.map((d) => ({ nome: d.nome, whatsapp: d.whatsapp, email: d.email, logradouro: d.logradouro, bairro: d.bairro })),
  };
}

/** Recusa texto que cite nome, telefone ou e-mail de um munícipe das demandas vinculadas. */
function conferirPrivacidade(texto, privado = []) {
  const digitos = texto.replace(/\D/g, "");
  for (const p of privado) {
    const tel = String(p.whatsapp || "").replace(/\D/g, "").slice(-8);
    if (tel.length === 8 && digitos.includes(tel)) return false;
    if (p.email && texto.toLowerCase().includes(String(p.email).toLowerCase())) return false;
    for (const n of String(p.nome || "").split(/\s+/).filter((x) => x.length >= 4)) {
      const re = new RegExp(`\\b${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
      if (re.test(texto) && !re.test(`${p.logradouro} ${p.bairro}`)) return false;
    }
  }
  return true;
}

/* ------------------------------ Rascunho automático (sem IA) ------------------------------ */
const minuscula = (s) => s ? s.charAt(0).toLowerCase() + s.slice(1) : s;
const semPonto = (s) => String(s || "").trim().replace(/[.;\s]+$/, "");

function rascunhoModelo(tipo, pedido, ctx, destinatario = "") {
  const p = semPonto(pedido);
  const pm = minuscula(p);
  const fatos = ctx.fatos.length ? [`CONSIDERANDO que este gabinete registrou ${ctx.fatos.join(", ")};`] : [];
  const locais = [...new Set(ctx.demandas.map((d) => `${d.endereco}, bairro ${d.bairro}`))];
  if (locais.length) fatos.push(`CONSIDERANDO os pedidos de moradores referentes a ${locais.slice(0, 5).join("; ")};`);
  const base = {
    assunto: p.slice(0, 200),
    considerandos: [...fatos, "CONSIDERANDO [COMPLETAR: FUNDAMENTO DO PEDIDO];"].join("\n"),
    justificativa: "",
    destinatario,
  };
  switch (tipo) {
    case "indicacao":
      return { ...base, ementa: `Indica ao Poder Executivo ${pm}.`,
        dispositivo: `INDICO ao Senhor Prefeito Municipal que, por meio do setor competente, providencie ${pm}.` };
    case "requerimento":
      return { ...base, ementa: `Requer informações ao Poder Executivo sobre ${pm}.`,
        dispositivo: `REQUEIRO, na forma regimental, que seja oficiado ao Senhor Prefeito Municipal para que informe a esta Casa, sobre ${pm}:\n1. [COMPLETAR: PRIMEIRA PERGUNTA];\n2. [COMPLETAR: SEGUNDA PERGUNTA].` };
    case "mocao":
      return { ...base, ementa: `Moção ${/^de\s/i.test(pm) ? pm : `de ${pm}`}.`,
        dispositivo: `Apresento à consideração do Plenário a presente Moção ${/^de\s/i.test(pm) ? pm : `de ${pm}`}.` };
    case "projeto_lei":
      return { ...base, ementa: `Dispõe sobre ${pm.replace(/^dispõe sobre\s+/i, "")}.`, considerandos: "",
        dispositivo: "A CÂMARA MUNICIPAL DE AMERICANA APROVA:\nArt. 1º [COMPLETAR: OBJETO DA LEI].\nArt. 2º [COMPLETAR: REGRAS E RESPONSÁVEIS].\nArt. 3º As despesas decorrentes da execução desta Lei correrão por conta de dotações orçamentárias próprias, suplementadas se necessário.\nArt. 4º Esta Lei entra em vigor na data de sua publicação.",
        justificativa: [ctx.fatos.length ? `Este gabinete registrou ${ctx.fatos.join(", ")}.` : "", "[COMPLETAR: JUSTIFICATIVA DO PROJETO]"].filter(Boolean).join("\n") };
    case "oficio":
      return { ...base, ementa: `Assunto: ${p}.`, considerandos: "",
        destinatario: destinatario || "[COMPLETAR: NOME E CARGO DO DESTINATÁRIO]\n[ÓRGÃO]",
        dispositivo: [`Cumprimentando-o cordialmente, este gabinete solicita a Vossa Senhoria ${pm}.`,
          ...(ctx.fatos.length ? [`Registramos ${ctx.fatos.join(", ")}.`] : []),
          ...(locais.length ? [`Locais: ${locais.slice(0, 5).join("; ")}.`] : [])].join("\n") };
    default: throw erro(422, "Tipo de documento inválido.");
  }
}

/* ------------------------------ Rascunho por IA ------------------------------ */
const ESTRUTURA = {
  indicacao: "ementa começando com \"Indica\"; considerandos (lista, cada um começando com \"CONSIDERANDO\"); dispositivo começando com \"INDICO\"; justificativa curta opcional",
  requerimento: "ementa começando com \"Requer\"; considerandos; dispositivo começando com \"REQUEIRO\", com as perguntas numeradas; justificativa curta opcional",
  mocao: "ementa começando com \"Moção de\" (aplauso, congratulações, apelo, pesar ou repúdio); considerandos; dispositivo; justificativa opcional",
  projeto_lei: "ementa começando com \"Dispõe sobre\"; considerandos vazio; dispositivo começando com \"A CÂMARA MUNICIPAL DE AMERICANA APROVA:\" e os artigos (Art. 1º …), com a cláusula de vigência; justificativa completa",
  oficio: "ementa no formato \"Assunto: …\"; destinatario (nome/cargo e órgão, se informados, senão [COMPLETAR]); considerandos vazio; dispositivo com o corpo do ofício em parágrafos",
};

function montarPedidoIA(tipo, pedido, ctx, destinatario) {
  const sistema = [
    `Você é assessor legislativo do gabinete do ${config.vereador.cargo} ${config.vereador.nome}, na ${config.vereador.camara} (${config.vereador.cidade}/${config.vereador.uf}).`,
    "Redija RASCUNHOS de documentos na estrutura regimental, em português do Brasil, linguagem formal e objetiva.",
    "Use apenas os fatos fornecidos. Não invente números, leis, datas ou nomes. Onde faltar informação, escreva [COMPLETAR: …] em maiúsculas.",
    "Nunca cite nomes, telefones ou e-mails de munícipes. Sem promoção pessoal.",
    "Responda SOMENTE com um objeto JSON com as chaves: assunto, ementa, destinatario, considerandos (lista de textos), dispositivo, justificativa.",
  ].join("\n");
  const texto = [
    `Tipo de documento: ${TIPOS[tipo].nome}.`,
    `Estrutura esperada: ${ESTRUTURA[tipo]}.`,
    `Pedido do gabinete: ${pedido}`,
    destinatario ? `Destinatário informado: ${destinatario}` : "",
    ctx.fatos.length ? `Dados do gabinete: ${ctx.fatos.join("; ")}.` : "",
    ctx.demandas.length ? `Demandas vinculadas (sem dados pessoais):\n${ctx.demandas.map((d) => `- ${d.protocolo}: ${d.assunto} — ${d.endereco}, bairro ${d.bairro}. Relato: ${d.relato}`).join("\n")}` : "",
  ].filter(Boolean).join("\n\n");
  return { sistema, texto };
}

/** Extrai o JSON da resposta e confere tamanho e privacidade. Lança erro se fugir do formato. */
function interpretarIA(texto, tipo, privado = []) {
  const i = texto.indexOf("{"), f = texto.lastIndexOf("}");
  if (i < 0 || f <= i) throw new Error("resposta sem JSON");
  let j;
  try { j = JSON.parse(texto.slice(i, f + 1)); } catch { throw new Error("JSON inválido na resposta"); }
  const lista = (v) => Array.isArray(v) ? v.map((x) => limpar(x, 1500)).filter(Boolean).join("\n") : limpar(v, 6000);
  const r = {
    assunto: limpar(j.assunto, 200), ementa: limpar(j.ementa, 800), destinatario: limpar(j.destinatario, 400),
    considerandos: lista(j.considerandos), dispositivo: lista(j.dispositivo), justificativa: lista(j.justificativa),
  };
  if (!r.ementa || !r.dispositivo) throw new Error("resposta sem ementa ou parte dispositiva");
  if (TIPOS[tipo].ementa && !r.ementa.toLowerCase().startsWith(TIPOS[tipo].ementa.toLowerCase()))
    throw new Error(`ementa não começa com "${TIPOS[tipo].ementa}"`);
  if (!conferirPrivacidade(Object.values(r).join("\n"), privado)) throw new Error("texto citou dados pessoais de munícipe");
  return r;
}

/** Rascunho por IA, com volta ao rascunho automático se a IA estiver desligada ou falhar. Nunca lança por causa da IA. */
async function redigir(tipo, pedido, demandaIds = [], destinatario = "") {
  const ctx = contextoDemandas(demandaIds);
  const modelo = () => rascunhoModelo(tipo, pedido, ctx, destinatario);
  if (!ia.ativa()) return { texto: modelo(), origem: "modelo", info: { em: agora(), ia: false } };
  try {
    const { sistema, texto } = montarPedidoIA(tipo, pedido, ctx, destinatario);
    const r = await ia.gerarTexto({ sistema, texto, maxTokens: 3000 });
    const t = interpretarIA(r.texto, tipo, ctx.privado);
    if (!t.assunto) t.assunto = semPonto(pedido).slice(0, 200);
    if (tipo === "oficio" && !t.destinatario) t.destinatario = destinatario;
    return { texto: t, origem: "ia", info: { em: agora(), ia: true, provedor: r.provedor, modelo: r.modelo } };
  } catch (e) {
    return { texto: modelo(), origem: "modelo", info: { em: agora(), ia: true, erro: String(e.message || e).slice(0, 300) } };
  }
}

/* ------------------------------ Criar / editar ------------------------------ */
/** Aceita ids ou protocolos (LL-2026-000123), em lista ou texto separado por vírgulas. */
function idsDemandas(v) {
  const brutos = Array.isArray(v) ? v : String(v ?? "").split(/[\s,;]+/);
  const ids = [...new Set(brutos.map((x) => {
    const t = String(x).trim().toUpperCase();
    if (!t) return null;
    if (/^\d+$/.test(t)) return Number(t);
    const r = db.prepare("SELECT id FROM demandas WHERE protocolo = ?").get(t);
    if (!r) throw erro(422, `Demanda ${t} não encontrada.`, { campos: { demandas: "Protocolo não encontrado." } });
    return r.id;
  }).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 50);
  if (!ids.length) return [];
  const existem = db.prepare(`SELECT id FROM demandas WHERE id IN (${ids.map(() => "?").join(",")})`).all(...ids).map((r) => r.id);
  if (existem.length !== ids.length) throw erro(422, "Demanda vinculada não encontrada.");
  return existem;
}

function vincular(id, ids) {
  db.prepare("DELETE FROM documento_demandas WHERE documento_id = ?").run(id);
  const ins = db.prepare("INSERT INTO documento_demandas (documento_id, demanda_id) VALUES (?, ?)");
  for (const d of ids) ins.run(id, d);
}

/** Cria o documento. Com "pedido", já vem com o rascunho (IA ou automático). */
async function criar(c, usuario) {
  const tipo = String(c.tipo || "");
  if (!TIPOS[tipo]) throw erro(422, "Escolha o tipo de documento.", { campos: { tipo: "Tipo inválido." } });
  const pedido = limpar(c.pedido, 1000);
  const assuntoInf = limpar(c.assunto, 200);
  if (!pedido && !assuntoInf) throw erro(422, "Descreva o pedido em uma frase.", { campos: { pedido: "Obrigatório." } });
  const ids = idsDemandas(c.demandas);
  const destinatario = limpar(c.destinatario, 400);
  const padrao = textosPadrao()[tipo];
  let texto = { assunto: assuntoInf || pedido.slice(0, 200), destinatario }, origem = "manual", info = null;
  if (pedido && c.gerar !== false) ({ texto, origem, info } = await redigir(tipo, pedido, ids, destinatario));
  const ano = anoBrasilia();
  const id = transacao(() => {
    const r = db.prepare(`INSERT INTO documentos (tipo, ano, assunto, pedido, destinatario, ementa, vocativo, considerandos, dispositivo,
        justificativa, fecho, local_data, origem, ia_info, autor_id, demo)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(tipo, ano, texto.assunto || pedido.slice(0, 200), pedido || null,
      texto.destinatario || null, texto.ementa || null, padrao.vocativo, texto.considerandos || null, texto.dispositivo || null,
      texto.justificativa || null, padrao.fecho, localData(tipo), origem, info ? JSON.stringify(info) : null, usuario?.id ?? null, modoDemonstracao() ? 1 : 0);
    const novo = Number(r.lastInsertRowid);
    vincular(novo, ids);
    return novo;
  });
  return buscar(id);
}

/** Pede um novo rascunho (IA ou automático) e devolve o documento para "rascunho". */
async function reescrever(id, c, usuario) {
  const d = buscar(id);
  if (!d) throw erro(404, "Documento não encontrado.");
  if (d.status === "protocolado") throw erro(409, "Documento protocolado não pode ser reescrito.");
  const pedido = limpar(c.pedido ?? d.pedido, 1000);
  if (!pedido) throw erro(422, "Descreva o pedido em uma frase.", { campos: { pedido: "Obrigatório." } });
  const { texto, origem, info } = await redigir(d.tipo, pedido, d.demandas.map((m) => m.id), d.destinatario || "");
  db.prepare(`UPDATE documentos SET pedido = ?, assunto = ?, destinatario = ?, ementa = ?, considerandos = ?, dispositivo = ?,
      justificativa = ?, origem = ?, ia_info = ?, status = 'rascunho', revisado_por = NULL, revisado_em = NULL,
      atualizado_em = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`)
    .run(pedido, texto.assunto || d.assunto, texto.destinatario || d.destinatario, texto.ementa || null, texto.considerandos || null,
      texto.dispositivo || null, texto.justificativa || null, origem, JSON.stringify(info), d.id);
  return { antes: d, depois: buscar(d.id) };
}

function numeroLivre(tipo, ano, numero, ignorar = 0) {
  return !db.prepare("SELECT 1 FROM documentos WHERE tipo = ? AND ano = ? AND numero = ? AND id <> ?").get(tipo, ano, numero, ignorar);
}

/** Próximo número automático; pula números já usados por ajuste manual. */
function numerar(tipo, ano, ignorar) {
  for (let i = 0; i < 1000; i++) {
    const n = proximoNumero(`doc_${tipo}`, ano);
    if (numeroLivre(tipo, ano, n, ignorar)) return n;
  }
  throw erro(500, "Não foi possível numerar o documento.");
}

/**
 * Edita textos, vínculos, número e status. Devolve { antes, depois, campos }.
 * c.revisado = true confirma a revisão humana (necessária para "pronto").
 */
function editar(id, c, usuario) {
  return transacao(() => {
    const d = buscar(id);
    if (!d) throw erro(404, "Documento não encontrado.");
    const mud = {};
    for (const [k, max] of Object.entries(CAMPOS_TEXTO)) {
      if (c[k] === undefined) continue;
      const v = limpar(c[k], max) || null;
      if (k === "assunto" && !v) throw erro(422, "O assunto não pode ficar vazio.", { campos: { assunto: "Obrigatório." } });
      if (v !== d[k]) mud[k] = v;
    }
    const mexeuTexto = Object.keys(mud).length > 0;
    if (c.numero_camara !== undefined) { const v = limpar(c.numero_camara, 60) || null; if (v !== d.numero_camara) mud.numero_camara = v; }

    let novasDemandas = null;
    if (c.demandas !== undefined) {
      const ids = idsDemandas(c.demandas);
      const atuais = d.demandas.map((m) => m.id).sort((a, b) => a - b);
      if (JSON.stringify(ids.slice().sort((a, b) => a - b)) !== JSON.stringify(atuais)) novasDemandas = ids;
    }

    // número e ano (ajuste manual)
    let ano = d.ano, numero = d.numero;
    if (c.ano !== undefined && Number(c.ano) !== d.ano) {
      ano = Number(c.ano);
      if (!Number.isInteger(ano) || ano < 2000 || ano > 2100) throw erro(422, "Ano inválido.", { campos: { ano: "Use AAAA." } });
      mud.ano = ano;
    }
    if (c.numero !== undefined) {
      const n = c.numero === null || c.numero === "" ? null : Number(c.numero);
      if (n !== null && (!Number.isInteger(n) || n < 1 || n > 99999)) throw erro(422, "Número inválido.", { campos: { numero: "Use um número inteiro." } });
      if (n !== d.numero) { numero = n; mud.numero = n; }
    }
    if ((mud.numero !== undefined || mud.ano !== undefined) && numero !== null) {
      if (!numeroLivre(d.tipo, ano, numero, d.id)) throw erro(409, `Já existe ${TIPOS[d.tipo].nome} nº ${numero}/${ano}.`, { campos: { numero: "Número já usado." } });
      // o contador automático não pode devolver um número já usado à mão
      db.prepare(`INSERT INTO numeracoes (tipo, ano, ultimo) VALUES (?, ?, ?)
                  ON CONFLICT(tipo, ano) DO UPDATE SET ultimo = MAX(ultimo, excluded.ultimo)`).run(`doc_${d.tipo}`, ano, numero);
    }

    // status
    let status = d.status;
    if (d.status === "protocolado" && (mexeuTexto || novasDemandas) && c.status !== "pronto")
      throw erro(409, "Documento protocolado não pode ser alterado. Volte-o para \"pronto\" antes, se precisar corrigir.");
    if (c.status !== undefined && c.status !== d.status) {
      if (!STATUS[c.status]) throw erro(422, "Status inválido.");
      status = c.status;
    } else if (mexeuTexto && d.status === "pronto") {
      status = "revisao"; // texto mudou depois de revisado: precisa de nova revisão
    }
    if (status !== d.status) {
      if (status === "pronto") {
        if (d.status === "protocolado") {
          mud.protocolado_em = null; // desfazer o protocolo: a revisão feita continua valendo
        } else {
          if (d.status !== "revisao") throw erro(409, "Antes de ficar pronto, o documento precisa passar pela revisão.");
          if (c.revisado !== true) throw erro(422, "Confirme que o texto foi lido e revisado por uma pessoa.", { campos: { revisado: "Obrigatório." } });
          mud.revisado_por = usuario?.id ?? null;
          mud.revisado_em = agora();
        }
        if (numero === null) { numero = numerar(d.tipo, ano, d.id); mud.numero = numero; }
      }
      if (status === "protocolado") {
        if (d.status !== "pronto" || mexeuTexto) throw erro(409, "Só um documento pronto (revisado) pode ser protocolado.");
        if (numero === null) throw erro(422, "Informe o número antes de protocolar.");
        mud.protocolado_em = limpar(c.protocolado_em, 10) || agora().slice(0, 10);
      }
      if (status === "rascunho" || status === "revisao") { mud.revisado_por = null; mud.revisado_em = null; }
      mud.status = status;
    }

    const campos = Object.keys(mud);
    if (campos.length) {
      db.prepare(`UPDATE documentos SET ${campos.map((k) => `${k} = ?`).join(", ")}, atualizado_em = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`)
        .run(...campos.map((k) => mud[k]), d.id);
    }
    if (novasDemandas) { vincular(d.id, novasDemandas); campos.push("demandas"); }
    return { antes: d, depois: buscar(d.id), campos };
  });
}

function excluir(id) {
  const d = buscar(id);
  if (!d) throw erro(404, "Documento não encontrado.");
  if (d.status === "protocolado") throw erro(409, "Documento protocolado não pode ser excluído.");
  db.prepare("DELETE FROM documentos WHERE id = ?").run(d.id);
  if (d.arquivo_docx) fs.rmSync(path.join(config.pastas.dados, path.dirname(d.arquivo_docx)), { recursive: true, force: true });
  return d;
}

/* ------------------------------ Word e PDF ------------------------------ */
function nomeArquivo(d) {
  const base = `${TIPOS[d.tipo].nome}_${d.numero ? `${d.numero}_${d.ano}` : "sem_numero"}_${d.assunto}`
    .normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  return (base.length > 150 ? base.slice(0, 150).replace(/_[^_]*$/, "") : base) || "Documento";
}

function dadosArquivo(d) {
  const v = config.vereador;
  const t = TIPOS[d.tipo];
  const aviso = ["rascunho", "revisao"].includes(d.status) ? "[RASCUNHO EM REVISÃO — NÃO PROTOCOLAR]" : "";
  const numero = d.numero ? `${d.numero}/${d.ano}` : `____/${d.ano}`;
  const titulo = d.tipo === "oficio" ? `OFÍCIO Nº ${numero} – GABINETE DO ${v.cargo.toUpperCase()} ${v.nome.toUpperCase()}` : `${t.nome.toUpperCase()} Nº ${numero}`;
  const comum = {
    autor: v.nome.toUpperCase(), ementa: d.ementa || "", data_extenso: dataExtenso(new Date(d.criado_em)),
    numero: d.numero || "______", ano: d.ano, vereador: v.nome, vereador_maiusculo: v.nome.toUpperCase(),
    cargo: v.cargo, cargo_maiusculo: v.cargo.toUpperCase(), camara: v.camara, camara_maiusculo: v.camara.toUpperCase(),
    cidade: v.cidade, uf: v.uf, assunto: d.assunto, secretaria: d.destinatario || "", protocolo: "", bairro: "", logradouro: "", categoria: "",
  };
  if (d.tipo === "indicacao") {
    // modelo atual da Indicação: {corpo} recebe considerandos, parte dispositiva e justificativa
    const corpo = [aviso, d.considerandos, d.dispositivo, d.justificativa].filter(Boolean).join("\n");
    return { ...comum, corpo };
  }
  return {
    ...comum, remover_vazios: true, aviso, titulo,
    autor_linha: d.tipo === "oficio" ? "" : `Autor: ${v.nome.toUpperCase()}`,
    destinatario: d.destinatario || "", vocativo: d.vocativo || "", considerandos: d.considerandos || "",
    dispositivo: d.dispositivo || "", titulo_justificativa: d.justificativa ? "JUSTIFICATIVA" : "",
    justificativa: d.justificativa || "", fecho: d.fecho || "", local_data: d.local_data || localData(d.tipo, new Date(d.criado_em)),
  };
}

/** Gera (ou regenera) o .docx e o .pdf pelo mesmo pipeline Python + LibreOffice da Indicação. */
async function gerarArquivos(id) {
  const d = buscar(id);
  if (!d) throw erro(404, "Documento não encontrado.");
  const modelo = modeloDoTipo(d.tipo);
  if (!fs.existsSync(modelo)) throw erro(500, `Modelo não encontrado: ${path.basename(modelo)}.`);
  const pastaRel = path.join("documentos", "legislativos", String(d.ano), String(d.id));
  const pasta = path.join(config.pastas.dados, pastaRel);
  fs.rmSync(pasta, { recursive: true, force: true });
  fs.mkdirSync(pasta, { recursive: true });
  const docx = path.join(pasta, `${nomeArquivo(d)}.docx`);

  const dados = dadosArquivo(d);
  if (d.tipo === "indicacao") {
    const fotos = db.prepare(`SELECT m.foto_arquivo FROM documento_demandas x JOIN demandas m ON m.id = x.demanda_id
      WHERE x.documento_id = ? AND m.foto_arquivo IS NOT NULL ORDER BY m.id LIMIT 2`).all(d.id);
    dados.imagens = fotos.map((f) => ({ caminho: path.join(config.pastas.dados, f.foto_arquivo) })).filter((f) => fs.existsSync(f.caminho));
  }
  const json = path.join(os.tmpdir(), `doc-${d.id}-${process.pid}.json`);
  fs.writeFileSync(json, JSON.stringify(dados));
  try {
    await exec(config.documento.python, [path.join(config.pastas.scripts, "preencher_indicacao.py"), modelo, docx, json], { timeout: 90000 });
  } catch (e) {
    throw erro(500, `Falha ao montar o Word: ${String(e.stderr || e.message).trim().slice(-300)}`);
  } finally { fs.rmSync(json, { force: true }); }

  let pdfRel = null;
  if (config.documento.gerarPdf) {
    try { pdfRel = path.relative(config.pastas.dados, await converterPdf(docx)); }
    catch (e) { console.warn(`[documentos] ${d.id}: PDF não gerado (${String(e.message).slice(0, 200)})`); }
  }
  const docxRel = path.relative(config.pastas.dados, docx);
  db.prepare("UPDATE documentos SET arquivo_docx = ?, arquivo_pdf = ?, gerado_em = ? WHERE id = ?").run(docxRel, pdfRel, agora(), d.id);
  return buscar(d.id);
}

/** Validação simples de um .docx enviado como modelo (zip com word/document.xml). */
function validarModeloDocx(buf) {
  if (!buf || buf.length < 100 || buf.length > 5 * 1024 * 1024) throw erro(422, "Envie um arquivo .docx de até 5 MB.");
  if (buf[0] !== 0x50 || buf[1] !== 0x4b) throw erro(422, "O arquivo não é um .docx válido.");
  if (!buf.includes(Buffer.from("word/document.xml"))) throw erro(422, "O arquivo não é um .docx válido.");
}

module.exports = {
  TIPOS, STATUS, CAMPOS_TEXTO, textosPadrao, localData, listar, buscar, criar, reescrever, editar, excluir,
  gerarArquivos, rascunhoModelo, interpretarIA, contextoDemandas, conferirPrivacidade, montarPedidoIA,
  modeloDoTipo, modeloPadrao, modeloPersonalizado, pastaModelos, validarModeloDocx, rotulo,
};
