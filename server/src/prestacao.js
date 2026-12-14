"use strict";
/**
 * Fase 10: prestação de contas do mandato.
 *   periodo(q)          30d | 90d | ano | mandato | livre (de/ate), em datas de São Paulo;
 *   relatorio(q, {publico})  indicadores, série mês a mês (registradas x resolvidas), "onde o mandato atuou" e destaques;
 *   gerarPdf(q, usuario)     Word/PDF (mesmo gerador do Planner) — só números, nenhum dado pessoal;
 *   publicacao()/publicar()  liga/desliga a página pública (configuração `prestacao_publica`).
 * Nada aqui devolve nome, telefone, endereço, título ou texto de demanda: só contagens por bairro/mês/tipo.
 * Dados de demonstração (demo = 1) só entram quando o modo demonstração está ativo.
 */
const { db } = require("./db");
const config = require("./config");
const C = require("./configuracoes");
const EM = require("./emendas");
const { modoDemonstracao } = require("./modo");

/** prepare que aceita objeto com parâmetros a mais (o mesmo {ini, fim, de, ate} serve para todas as consultas). */
const sql = (texto) => { const st = db.prepare(texto); st.setAllowUnknownNamedParameters(true); return st; };
const erro = (status, msg) => Object.assign(new Error(msg), { status });
const chave = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const FUSO = "America/Sao_Paulo";
const hojeSP = () => new Intl.DateTimeFormat("en-CA", { timeZone: FUSO }).format(new Date());
const agoraSP = () => new Intl.DateTimeFormat("sv-SE", { timeZone: FUSO, dateStyle: "short", timeStyle: "short" }).format(new Date()).replace(" ", "T");
const somaDias = (iso, n) => new Date(Date.parse(iso + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const utc = (dia) => new Date(dia + "T00:00:00-03:00").toISOString(); // Brasil sem horário de verão desde 2019
const dataBR = (iso) => iso.split("-").reverse().join("/");
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

const PERIODOS = { "30d": "Últimos 30 dias", "90d": "Últimos 90 dias", ano: "Este ano", mandato: "Mandato atual", livre: "Datas escolhidas" };
const mandatoInicio = () => (/^\d{4}-\d{2}-\d{2}$/.test(config.prestacao?.mandatoInicio || "") ? config.prestacao.mandatoInicio : "2025-01-01");

function periodo(q = {}) {
  const hoje = hojeSP();
  const tipo = PERIODOS[q.periodo] ? q.periodo : "ano";
  let de, ate = hoje;
  if (tipo === "30d") de = somaDias(hoje, -29);
  else if (tipo === "90d") de = somaDias(hoje, -89);
  else if (tipo === "ano") de = hoje.slice(0, 4) + "-01-01";
  else if (tipo === "mandato") de = mandatoInicio();
  else {
    const ok = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v || "") && !Number.isNaN(Date.parse(v));
    if (!ok(q.de) || !ok(q.ate)) throw erro(422, "Informe as datas de início e fim.");
    if (q.de > q.ate) throw erro(422, "A data inicial é depois da final.");
    if (Date.parse(q.ate) - Date.parse(q.de) > 10 * 366 * 864e5) throw erro(422, "Período longo demais (máximo 10 anos).");
    de = q.de; ate = q.ate;
  }
  if (de > ate) de = ate;
  const rotulo = tipo === "livre" || tipo === "mandato" ? `${dataBR(de)} a ${dataBR(ate)}` : PERIODOS[tipo];
  return { tipo, nome: PERIODOS[tipo], de, ate, rotulo, ini: utc(de), fim: utc(somaDias(ate, 1)) };
}

const pct = (a, b) => (b ? Math.round((1000 * a) / b) / 10 : 0);

/** Meses (AAAA-MM) entre de e ate, inclusive. */
function meses(de, ate) {
  const r = [];
  let [a, m] = de.slice(0, 7).split("-").map(Number);
  const [af, mf] = ate.slice(0, 7).split("-").map(Number);
  while (a < af || (a === af && m <= mf)) { r.push(`${a}-${String(m).padStart(2, "0")}`); if (++m > 12) { m = 1; a++; } }
  return r;
}

function relatorio(q = {}, { publico = false } = {}) {
  const P = periodo(q);
  const semDemo = modoDemonstracao() ? "" : " AND demo = 0";
  const semDemoD = modoDemonstracao() ? "" : " AND d.demo = 0";
  const arg = { ini: P.ini, fim: P.fim, de: P.de, ate: P.ate };

  // ---- demandas ----
  const registradas = sql(`SELECT COUNT(*) n FROM demandas WHERE criado_em >= :ini AND criado_em < :fim${semDemo}`).get(arg).n;
  const resolvidas = sql(`SELECT COUNT(*) n, AVG(julianday(resolvido_em) - julianday(criado_em)) dias FROM demandas
      WHERE etapa = 'resolvido' AND resolvido_em >= :ini AND resolvido_em < :fim${semDemo}`).get(arg);
  const jaResolvidas = sql(`SELECT COUNT(*) n FROM demandas WHERE criado_em >= :ini AND criado_em < :fim AND etapa = 'resolvido'${semDemo}`).get(arg).n;
  const emAndamento = sql(`SELECT COUNT(*) n FROM demandas WHERE criado_em >= :ini AND criado_em < :fim
      AND etapa NOT IN ('resolvido','nao_atendido')${semDemo}`).get(arg).n;
  // munícipe atendido = cadastro ligado à demanda; sem cadastro, conta o WhatsApp (sem nunca devolvê-lo)
  const municipes = sql(`SELECT COUNT(DISTINCT CASE WHEN municipe_id IS NOT NULL THEN 'm' || municipe_id ELSE 'w' || whatsapp END) n
      FROM demandas WHERE criado_em >= :ini AND criado_em < :fim${semDemo}`).get(arg).n;

  // ---- onde atuou (por bairro) ----
  const porBairro = new Map();
  const doBairro = (nome) => {
    const k = chave(nome);
    if (!k) return null;
    if (!porBairro.has(k)) porBairro.set(k, { nome: String(nome).trim(), demandas: 0, resolvidas: 0, emendas: 0, emendas_valor: 0, lat: 0, lng: 0, pontos: 0 });
    return porBairro.get(k);
  };
  for (const d of sql(`SELECT d.bairro, d.etapa, d.latitude, d.longitude FROM demandas d
      WHERE d.criado_em >= :ini AND d.criado_em < :fim${semDemoD}`).all(arg)) {
    const b = doBairro(d.bairro);
    if (!b) continue;
    b.demandas++;
    if (d.etapa === "resolvido") b.resolvidas++;
    if (d.latitude != null) { b.lat += d.latitude; b.lng += d.longitude; b.pontos++; }
  }

  // ---- emendas (pertencem a um ano: entram as dos anos do período) ----
  const anoDe = Number(P.de.slice(0, 4)), anoAte = Number(P.ate.slice(0, 4));
  const emendas = sql(`SELECT * FROM emendas WHERE ano BETWEEN ? AND ?${semDemo} ORDER BY ano DESC, id DESC`).all(anoDe, anoAte);
  for (const e of emendas) {
    const b = doBairro(e.bairro);
    if (b) { b.emendas++; b.emendas_valor += e.valor_indicado; }
  }
  const somaE = (k) => emendas.reduce((s, e) => s + e[k], 0) / 100;
  const entreguesNoPeriodo = emendas.filter((e) => e.status === "entregue" && e.entregue_em && e.entregue_em >= P.de && e.entregue_em <= P.ate).length;

  const posicoes = new Map(sql("SELECT nome, latitude, longitude FROM bairros WHERE latitude IS NOT NULL").all().map((b) => [chave(b.nome), b]));
  let bairros = [...porBairro.entries()].map(([k, b]) => {
    const pos = posicoes.get(k);
    return { nome: b.nome, demandas: b.demandas, resolvidas: b.resolvidas, emendas: b.emendas, emendas_valor: b.emendas_valor / 100,
      lat: pos ? pos.latitude : b.pontos ? b.lat / b.pontos : null, lng: pos ? pos.longitude : b.pontos ? b.lng / b.pontos : null };
  }).sort((a, b) => b.demandas + b.emendas - (a.demandas + a.emendas) || a.nome.localeCompare(b.nome, "pt-BR"));
  const bairrosAlcancados = bairros.filter((b) => b.demandas > 0).length;
  if (publico) {
    // na página pública, bairro com 1 ou 2 demandas não aparece com número (evita apontar uma pessoa) — só "1 a 2"
    bairros = bairros.map((b) => ({ ...b, demandas: b.demandas >= 3 ? b.demandas : null, resolvidas: b.demandas >= 3 ? b.resolvidas : null, poucas: b.demandas > 0 && b.demandas < 3 }));
  }

  // ---- mês a mês ----
  const serie = new Map(meses(P.de, P.ate).map((m) => [m, { mes: m, rotulo: `${MESES[Number(m.slice(5)) - 1]}/${m.slice(2, 4)}`, registradas: 0, resolvidas: 0 }]));
  for (const r of sql(`SELECT strftime('%Y-%m', datetime(criado_em, '-3 hours')) m, COUNT(*) n FROM demandas
      WHERE criado_em >= :ini AND criado_em < :fim${semDemo} GROUP BY m`).all(arg)) if (serie.has(r.m)) serie.get(r.m).registradas = r.n;
  for (const r of sql(`SELECT strftime('%Y-%m', datetime(resolvido_em, '-3 hours')) m, COUNT(*) n FROM demandas
      WHERE etapa = 'resolvido' AND resolvido_em >= :ini AND resolvido_em < :fim${semDemo} GROUP BY m`).all(arg)) if (serie.has(r.m)) serie.get(r.m).resolvidas = r.n;

  // ---- proposições (situação oficial da Câmara; sem importação, os documentos protocolados pelo gabinete) ----
  let proposicoes;
  const temCamara = sql(`SELECT COUNT(*) n FROM proposicoes_camara WHERE 1=1${semDemo}`).get().n > 0;
  if (temCamara) {
    const porTipo = sql(`SELECT tipo, COUNT(*) n, SUM(situacao = 'aprovado') aprovadas FROM proposicoes_camara
        WHERE data BETWEEN :de AND :ate${semDemo} GROUP BY tipo ORDER BY n DESC`).all({ de: P.de, ate: P.ate });
    const pessoal = /mo[cç][aã]o|voto|t[ií]tulo|diploma|honra|medalha|cidad[aã]o/i; // homenagens citam pessoas: fora da página pública
    const aprovadas = sql(`SELECT tipo, numero, ano, ementa, data FROM proposicoes_camara
        WHERE data BETWEEN :de AND :ate AND situacao = 'aprovado'${semDemo} ORDER BY data DESC, id DESC LIMIT 40`).all({ de: P.de, ate: P.ate })
      .filter((p) => !publico || !pessoal.test(p.tipo)).slice(0, 8)
      .map((p) => ({ rotulo: `${p.tipo} nº ${p.numero}/${p.ano}`, ementa: String(p.ementa || "").slice(0, 300), data: p.data }));
    proposicoes = { fonte: "camara", total: porTipo.reduce((s, t) => s + t.n, 0), aprovadas: porTipo.reduce((s, t) => s + (t.aprovadas || 0), 0),
      por_tipo: porTipo.map((t) => ({ tipo: t.tipo, total: t.n, aprovadas: t.aprovadas || 0 })), destaques: aprovadas };
  } else {
    const porTipo = sql(`SELECT tipo, COUNT(*) n FROM documentos WHERE status = 'protocolado' AND protocolado_em >= :ini AND protocolado_em < :fim
        ${semDemo} GROUP BY tipo ORDER BY n DESC`).all(arg);
    const NOMES = { indicacao: "Indicação", requerimento: "Requerimento", mocao: "Moção", projeto_lei: "Projeto de Lei", oficio: "Ofício" };
    proposicoes = { fonte: "documentos", total: porTipo.reduce((s, t) => s + t.n, 0), aprovadas: null,
      por_tipo: porTipo.map((t) => ({ tipo: NOMES[t.tipo] || t.tipo, total: t.n, aprovadas: null })), destaques: [] };
  }

  // ---- compromissos cumpridos (não cancelados, já passados) e presença em sessões ----
  const limite = P.ate < hojeSP() ? null : agoraSP();
  const compromissos = sql(`SELECT COUNT(*) n, SUM(tipo = 'vereador') vereador FROM compromissos WHERE cancelado_em IS NULL
      AND substr(inicio, 1, 10) BETWEEN :de AND :ate ${limite ? "AND inicio <= :agora" : ""}${semDemo}`)
    .get({ de: P.de, ate: P.ate, ...(limite ? { agora: limite } : {}) });
  const pres = sql(`SELECT COUNT(*) sessoes, SUM(presente = 1) presente, SUM(presente = 0 AND justificada = 1) justificadas FROM presencas_camara
      WHERE presente IS NOT NULL AND data BETWEEN :de AND :ate`).get({ de: P.de, ate: P.ate });

  const entregues = emendas.filter((e) => e.status === "entregue").slice(0, 8).map((e) => ({
    rotulo: e.numero ? `Emenda nº ${e.numero}/${e.ano}` : `Emenda de ${e.ano}`, objeto: e.objeto, area: EM.AREAS[e.area] || e.area, bairro: e.bairro,
    valor: e.valor_indicado / 100, entregue_em: e.entregue_em }));

  return {
    periodo: { tipo: P.tipo, nome: P.nome, de: P.de, ate: P.ate, rotulo: P.rotulo },
    periodos: PERIODOS,
    mandato_inicio: mandatoInicio(),
    parlamentar: { nome: config.vereador.nome, cargo: config.vereador.cargo, camara: config.vereador.camara, cidade: `${config.vereador.cidade}/${config.vereador.uf}` },
    indicadores: {
      resolvidas: resolvidas.n,
      pct_resolvidas: pct(jaResolvidas, registradas), // das demandas registradas no período, quantas já estão resolvidas
      registradas, em_andamento: emAndamento,
      municipes_atendidos: municipes,
      bairros_alcancados: bairrosAlcancados,
      tempo_medio_dias: resolvidas.n ? Math.round(resolvidas.dias * 10) / 10 : null,
      proposicoes: proposicoes.total, proposicoes_aprovadas: proposicoes.aprovadas,
      compromissos: compromissos.n || 0, compromissos_vereador: compromissos.vereador || 0,
      emendas: emendas.length, emendas_destinado: somaE("valor_indicado"), emendas_pago: somaE("valor_pago"),
      emendas_pct_pago: pct(somaE("valor_pago"), somaE("valor_indicado")), emendas_entregues: emendas.filter((e) => e.status === "entregue").length,
      emendas_entregues_periodo: entreguesNoPeriodo, emendas_anos: anoDe === anoAte ? String(anoDe) : `${anoDe}–${anoAte}`,
      sessoes: pres.sessoes || 0, presenca_pct: pres.sessoes ? pct(pres.presente || 0, pres.sessoes) : null, faltas_justificadas: pres.justificadas || 0,
    },
    mensal: [...serie.values()],
    bairros,
    proposicoes,
    emendas_entregues: entregues,
    mapa: { centro: [-22.7377, -47.3311], tiles: config.mapa.painelTiles, credito: config.mapa.painelCredito },
    gerado_em: new Date().toISOString(),
  };
}

/* ----------------------------- Página pública ----------------------------- */
const publicacao = () => ({ ativa: false, ...C.ler("prestacao_publica", {}) });
function publicar(ativa, usuario) {
  const atual = publicacao();
  const novo = { ...atual, ativa: !!ativa, alterado_em: new Date().toISOString(), alterado_por: usuario?.nome || null };
  C.gravar("prestacao_publica", novo, usuario?.id);
  cache.clear();
  return novo;
}

const cache = new Map();
/** Versão pública (cache de 10 min por período). null quando a página não está publicada. */
function publico(q = {}) {
  if (!publicacao().ativa) return null;
  const tipo = ["30d", "90d", "ano", "mandato"].includes(q.periodo) ? q.periodo : "ano";
  const c = cache.get(tipo);
  if (c && Date.now() - c.em < 10 * 60e3) return c.dados;
  const r = relatorio({ periodo: tipo }, { publico: true });
  delete r.indicadores.compromissos_vereador; delete r.indicadores.em_andamento;
  r.periodos = Object.fromEntries(Object.entries(PERIODOS).filter(([k]) => k !== "livre"));
  cache.set(tipo, { em: Date.now(), dados: r });
  return r;
}

/* ----------------------------- Word / PDF ----------------------------- */
async function gerarArquivo(q, usuario) {
  const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
  const { promisify } = require("node:util");
  const exec = promisify(require("node:child_process").execFile);
  const r = relatorio(q, { publico: true }); // o arquivo pode sair do gabinete: mesma regra da página pública
  const I = r.indicadores, n = (v) => (v == null ? "—" : new Intl.NumberFormat("pt-BR").format(v));
  const brl = (v) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(v || 0);
  const maior = Math.max(1, ...r.mensal.map((m) => Math.max(m.registradas, m.resolvidas)));
  const barra = (v) => "█".repeat(Math.round((v / maior) * 20)) || (v ? "▌" : "");
  const quando = (iso) => new Date(iso).toLocaleString("pt-BR", { timeZone: FUSO, dateStyle: "short", timeStyle: "short" });
  const blocos = [
    { tipo: "titulo1", texto: "Indicadores" },
    { tipo: "tabela", linhas: [["Indicador", "Resultado"],
      ["Demandas resolvidas", `${n(I.resolvidas)} (${String(I.pct_resolvidas).replace(".", ",")}% das registradas no período)`],
      ["Demandas registradas", n(I.registradas)], ["Munícipes atendidos", n(I.municipes_atendidos)], ["Bairros alcançados", n(I.bairros_alcancados)],
      ["Tempo médio para resolver", I.tempo_medio_dias == null ? "—" : `${String(I.tempo_medio_dias).replace(".", ",")} dias`],
      ["Proposições", `${n(I.proposicoes)}${I.proposicoes_aprovadas != null ? ` (${n(I.proposicoes_aprovadas)} aprovadas)` : ""}`],
      ["Compromissos cumpridos", n(I.compromissos)],
      [`Emendas (${I.emendas_anos})`, `${n(I.emendas)} · ${brl(I.emendas_destinado)} destinados · ${brl(I.emendas_pago)} pagos (${String(I.emendas_pct_pago).replace(".", ",")}%) · ${n(I.emendas_entregues)} entregues`],
      ...(I.sessoes ? [["Presença nas sessões", `${String(I.presenca_pct).replace(".", ",")}% de ${n(I.sessoes)} sessões`]] : [])] },
    { tipo: "titulo1", texto: "Mês a mês: registradas x resolvidas" },
    { tipo: "tabela", linhas: [["Mês", "Registradas", "Resolvidas"],
      ...r.mensal.map((m) => [m.rotulo, `${barra(m.registradas)} ${m.registradas}`, `${barra(m.resolvidas)} ${m.resolvidas}`])] },
    { tipo: "titulo1", texto: "Onde o mandato atuou" },
    r.bairros.length
      ? { tipo: "tabela", linhas: [["Bairro", "Demandas", "Resolvidas", "Emendas"], ...r.bairros.slice(0, 60).map((b) =>
          [b.nome, b.poucas ? "1 a 2" : n(b.demandas), b.poucas ? "—" : n(b.resolvidas), b.emendas ? `${b.emendas} (${brl(b.emendas_valor)})` : "—"])] }
      : { tipo: "paragrafo", texto: "Nenhum registro no período." },
  ];
  if (r.proposicoes.destaques.length) {
    blocos.push({ tipo: "titulo1", texto: "Proposições aprovadas" });
    for (const p of r.proposicoes.destaques) blocos.push({ tipo: "lista", texto: `${p.rotulo} — ${p.ementa}` });
  }
  if (r.emendas_entregues.length) {
    blocos.push({ tipo: "titulo1", texto: "Emendas entregues" });
    for (const e of r.emendas_entregues) blocos.push({ tipo: "lista", texto: `${e.rotulo} — ${e.objeto}${e.bairro ? ` (${e.bairro})` : ""} · ${brl(e.valor)}` });
  }
  const dados = {
    titulo: `Prestação de contas — ${r.periodo.rotulo}`,
    subtitulo: `${config.vereador.cargo} ${config.vereador.nome} · ${config.vereador.camara} · ${dataBR(r.periodo.de)} a ${dataBR(r.periodo.ate)}`,
    rodape: `Gerado em ${quando(r.gerado_em)}${usuario?.nome ? ` por ${usuario.nome}` : ""}. Números do sistema do gabinete; não contém dados pessoais de munícipes.`,
    blocos,
  };
  const pasta = path.join(config.pastas.dados, "prestacao");
  fs.mkdirSync(pasta, { recursive: true });
  const nome = `prestacao-de-contas-${r.periodo.de}-a-${r.periodo.ate}`;
  const docx = path.join(pasta, `${nome}.docx`);
  const json = path.join(os.tmpdir(), `prestacao-${process.pid}-${Date.now()}.json`);
  fs.writeFileSync(json, JSON.stringify(dados));
  try {
    await exec(config.documento.python, [path.join(config.pastas.scripts, "planner_docx.py"), path.join(config.pastas.templates, "documento.docx"), docx, json], { timeout: 60000 });
  } catch (e) {
    throw erro(500, `Falha ao montar o documento: ${String(e.stderr || e.message).trim().slice(-300)}`);
  } finally { fs.rmSync(json, { force: true }); }
  let pdf = null;
  try { pdf = await require("./documentos/indicacao").converterPdf(docx); }
  catch (e) { console.warn(`[prestação] PDF não gerado (${String(e.message).slice(0, 200)})`); }
  return { docx, pdf, nome };
}

module.exports = { PERIODOS, periodo, relatorio, publico, publicacao, publicar, gerarArquivo, meses };
