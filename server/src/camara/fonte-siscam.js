"use strict";
/**
 * FonteDadosCamara para o SISCAM (SINO Informática), sistema de consulta pública da Câmara Municipal de Americana
 * (https://americana.siscam.com.br). Não há API: usamos a exportação CSV oficial da pesquisa de documentos por autor
 * (já separa autoria de "apoio") e lemos o HTML público do perfil, da lista de sessões e da chamada de cada sessão.
 *
 * Interface de uma fonte (ver camara.js):
 *   nome · perfil() · proposicoes({ ano }) · idsDocumentos(tipos) · sessoes({ ano }) · presenca(sessao)
 * Se o SISCAM mudar o layout, só este arquivo precisa mudar; e sempre resta a importação por CSV.
 */
const config = require("../config");

const C = () => config.camara;
const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));
const erro = (msg) => Object.assign(new Error(msg), { status: 502 });

/** Entidades HTML usadas pelo SISCAM (numéricas e as comuns). */
function entidades(s) {
  return String(s || "")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");
}
const texto = (html) => entidades(String(html || "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
const dataIso = (br) => { const m = /(\d{2})\/(\d{2})\/(\d{4})/.exec(br || ""); return m ? `${m[3]}-${m[2]}-${m[1]}` : null; };
const semAcento = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/\s+/g, " ").trim();

let ultimoPedido = 0;
/** GET no SISCAM, com pausa entre pedidos (não sobrecarregar o site da Câmara) e tempo-limite. */
async function obter(caminho, { timeout = 60000 } = {}) {
  const falta = ultimoPedido + C().intervaloMs - Date.now();
  if (falta > 0) await espera(falta);
  ultimoPedido = Date.now();
  let r;
  try {
    r = await fetch(C().siscamUrl + caminho, { headers: { "User-Agent": "PortalGabinete/1.0 (consulta publica)", Accept: "text/html,text/csv" },
      signal: AbortSignal.timeout(timeout), redirect: "follow" });
  } catch (e) { throw erro(`Site da Câmara não respondeu (${e.name === "TimeoutError" ? "tempo esgotado" : e.cause?.code || e.message}).`); }
  if (!r.ok) throw erro(`Site da Câmara respondeu ${r.status} em ${caminho.split("?")[0]}.`);
  return r.text();
}

/* ------------------------------ Perfil ------------------------------ */
function tabela(html, titulo) {
  const i = html.search(new RegExp(`<caption><h3>${titulo}</h3></caption>`, "i"));
  if (i < 0) return [];
  const corpo = html.slice(i, html.indexOf("</table>", i));
  return [...corpo.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map((m) => [...m[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((c) => texto(c[1])))
    .filter((l) => l.length);
}
function lerPerfil(html) {
  const cab = /<h3 class="page-header">\s*Vereadores\s*<small>([\s\S]*?)<\/small>/.exec(html);
  const partes = cab ? texto(cab[1]).replace(/^-\s*/, "").split(/\s+-\s+/) : [];
  const email = /mailto:([^"]+)"/.exec(html)?.[1] || null;
  const hoje = new Date().toISOString().slice(0, 10);
  const vigente = (fimIso) => !fimIso || fimIso >= hoje;
  const legislaturas = tabela(html, "Legislaturas").map(([descricao, inicio, fim, partido, votos, cargo]) =>
    ({ descricao, inicio: dataIso(inicio), fim: dataIso(fim), partido, votos: Number(votos) || null, cargo }));
  const comissoes = tabela(html, "Comiss(?:õ|&#245;)es").map(([descricao, cargo, inicio, fim]) => ({ descricao, cargo, inicio: dataIso(inicio), fim: dataIso(fim) }));
  const mesas = tabela(html, "Mesas").map(([descricao, cargo, inicio, fim]) => ({ descricao, cargo, inicio: dataIso(inicio), fim: dataIso(fim) }));
  if (!partes[0]) throw erro("Perfil do vereador não encontrado no site da Câmara (o layout pode ter mudado).");
  const atual = legislaturas.find((l) => vigente(l.fim)) || legislaturas[0] || null;
  return {
    nome: partes[0], partido: partes[1] || atual?.partido || null, partido_nome: partes[2] || null, email,
    legislatura: atual ? atual.descricao : null, votos: atual?.votos ?? null, legislaturas,
    comissoes: comissoes.filter((c) => vigente(c.fim)), mesa: mesas.filter((m) => vigente(m.fim)),
    url: `${C().siscamUrl}/Vereadores/Vereador/${C().vereadorId}`,
  };
}
async function perfil() { return lerPerfil(await obter(`/Vereadores/Vereador/${encodeURIComponent(C().vereadorId)}`)); }

/* ------------------------------ Proposições ------------------------------ */
/** CSV oficial da pesquisa por autor: Documento;Numero;Ano;Data;Ementa;Autoria;Situação;Protocolo;Classificacao */
function lerCsvProposicoes(csv) {
  const linhas = require("../planilha").lerCsv(csv);
  const cab = (linhas.shift() || []).map((c) => semAcento(c));
  const col = (nome) => cab.indexOf(nome);
  const i = { tipo: col("DOCUMENTO"), numero: col("NUMERO"), ano: col("ANO"), data: col("DATA"), ementa: col("EMENTA"),
    autoria: col("AUTORIA"), situacao: col("SITUACAO"), protocolo: col("PROTOCOLO") };
  if (i.tipo < 0 || i.numero < 0 || i.ano < 0) throw erro("A exportação da Câmara veio num formato inesperado (faltam Documento/Número/Ano).");
  return linhas.map((l) => ({
    tipo: (l[i.tipo] || "").trim(), numero: Number(l[i.numero]), ano: Number(l[i.ano]), data: dataIso(l[i.data]),
    ementa: (l[i.ementa] || "").trim(), autoria: (l[i.autoria] || "").trim(), situacao_texto: (l[i.situacao] || "").trim() || null,
    protocolo: (l[i.protocolo] || "").trim() || null,
  })).filter((p) => p.tipo && p.numero > 0 && p.ano > 1990);
}
async function proposicoes({ ano }) {
  const q = new URLSearchParams({ tipo: "2", id: "74", Pesquisa: "PorAutor", Modulo: "8", AutoriaId: C().vereadorId, AnoInicial: String(ano), AnoFinal: String(ano) });
  const csv = await obter(`/Documentos/Exportar?${q}`, { timeout: 120000 });
  if (!/Documento;/i.test(csv.slice(0, 200))) throw erro("A exportação de proposições da Câmara não veio em CSV.");
  return lerCsvProposicoes(csv);
}

/**
 * Ids dos documentos (para o link "ver na Câmara"): a página de proposituras do vereador lista, por tipo,
 * <a href="/Documentos/Documento/481765" title="Projeto de Lei Nº 85/2026">. Devolve Map("Projeto de Lei|85|2026" → id).
 * `tipos` = nomes no singular como no CSV; só os tipos pedidos são baixados (a de Indicações tem milhares de itens).
 */
async function idsDocumentos(tipos) {
  const html = await obter(`/Vereadores/Vereador/${encodeURIComponent(C().vereadorId)}`);
  const classes = [...html.matchAll(/href="\/Vereadores\/Proposituras\/\d+\?documento=(\d+)"[^>]*>([\s\S]*?)<\/a>/g)]
    .map((m) => ({ id: m[1], nome: semAcento(texto(m[2])) }));
  // "Projeto de Lei" → "PROJETOS DE LEI"; "Indicação" → "INDICACOES"; "Pedido de Informação" → "PEDIDOS DE INFORMACAO"
  const plural = (t) => { const [p, ...resto] = semAcento(t).split(" "); return [p.endsWith("CAO") ? p.slice(0, -3) + "COES" : p + "S", ...resto].join(" "); };
  const ids = new Map();
  for (const tipo of tipos) {
    const alvo = classes.find((c) => c.nome === plural(tipo) || c.nome === plural(tipo).replace(/AO$/, "OES"));
    if (!alvo) continue;
    const pg = await obter(`/Vereadores/Proposituras/${encodeURIComponent(C().vereadorId)}?documento=${alvo.id}`, { timeout: 120000 });
    for (const m of pg.matchAll(/href="\/Documentos\/Documento\/(\d+)"[^>]*title="([^"]+?)\s+N(?:º|&#186;|o\.?)\s*(\d+)\/(\d{4})"/g))
      ids.set(`${semAcento(entidades(m[2]))}|${Number(m[3])}|${m[4]}`, m[1]);
  }
  return ids;
}

/* ------------------------------ Sessões e presença ------------------------------ */
function lerListaSessoes(html) {
  return [...html.matchAll(/<h4>\s*<a href="\/Sessoes\/Sessao\/(\d+)">([\s\S]*?)<\/a>\s*<\/h4>([\s\S]*?)(?=<h4>|<\/main>|$)/g)].map((m) => {
    const nome = texto(m[2]);
    return { id: m[1], sessao: nome, tipo: /extraordin/i.test(nome) ? "Extraordinária" : /solene/i.test(nome) ? "Solene" : /audi[eê]ncia/i.test(nome) ? "Audiência pública"
      : /ordin/i.test(nome) ? "Ordinária" : "Outra", data: dataIso(/<strong>Data:<\/strong>\s*([\d/]+)/.exec(m[3])?.[1]),
      hora: /<strong>Hora:<\/strong>\s*(\d{1,2}:\d{2})/.exec(m[3])?.[1] || null, url: `${C().siscamUrl}/Sessoes/Sessao/${m[1]}` };
  }).filter((s) => s.data);
}
async function sessoes({ ano }) {
  const todas = new Map();
  for (let pagina = 1; pagina <= 30; pagina++) {
    const q = new URLSearchParams({ Classe: "Sessao", pagina: String(pagina), tipo: "0", ano: String(ano) });
    const novas = lerListaSessoes(await obter(`/Sessoes/Pesquisa?${q}`)).filter((s) => !todas.has(s.id));
    if (!novas.length) break;
    for (const s of novas) todas.set(s.id, s);
  }
  return [...todas.values()];
}

/** Chamada da sessão: "Presentes (19) - NOMES, …" e "Ausentes (2) - …". null = sem chamada publicada. */
function lerPresenca(html, nome = C().nomeParlamentar) {
  const i = html.search(/Frequ(?:ê|&#234;)ncias/);
  if (i < 0) return null;
  const fim = html.slice(i).search(/Vota(?:ç|&#231;)(?:õ|&#245;)es<\/strong>|<\/main>/);
  const bloco = html.slice(i, fim > 0 ? i + fim : undefined);
  const grupos = [...bloco.matchAll(/<strong>([^<(]+)\(\d+\)<\/strong>([\s\S]*?)<\/p>/g)].map((m) => ({ rotulo: semAcento(texto(m[1])), nomes: semAcento(texto(m[2])).replace(/^-\s*/, "").split(/\s*,\s*/) }));
  if (!grupos.length) return null;
  const alvo = semAcento(nome);
  const em = (r) => grupos.some((g) => r.test(g.rotulo) && g.nomes.includes(alvo));
  if (em(/^PRESENTE/)) return { presente: 1, justificada: 0 };
  if (em(/JUSTIFICAD/)) return { presente: 0, justificada: 1 };
  if (em(/^AUSENTE/)) return { presente: 0, justificada: 0 };
  return grupos.some((g) => /^PRESENTE/.test(g.rotulo)) ? { presente: 0, justificada: 0 } : null;
}
async function presenca(sessao) { return lerPresenca(await obter(`/Sessoes/Sessao/${encodeURIComponent(sessao.id)}`)); }

const urlDocumento = (id) => `${C().siscamUrl}/Documentos/Documento/${id}`;
const urlPesquisa = (p) => `${C().siscamUrl}/Documentos/Pesquisa/74?${new URLSearchParams({ Pesquisa: "PorAutor", Modulo: "8", AutoriaId: C().vereadorId,
  NumeroInicial: String(p.numero), NumeroFinal: String(p.numero), AnoInicial: String(p.ano), AnoFinal: String(p.ano) })}`;

module.exports = { nome: "siscam", perfil, proposicoes, idsDocumentos, sessoes, presenca, urlDocumento, urlPesquisa,
  lerPerfil, lerCsvProposicoes, lerListaSessoes, lerPresenca, entidades, semAcento };
