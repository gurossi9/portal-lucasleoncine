"use strict";
/**
 * Fase 6: tela de início do painel.
 *   dados(usuario)          → saudação, indicadores, contadores, casos prioritários, feed e "Na Câmara";
 *   resumoDoDia(opcoes)     → resumo do dia (IA, ou automático sem IA), guardado por dia em `configuracoes`.
 *
 * Privacidade: para a IA vão só números e, dos casos prioritários, protocolo, assunto, bairro, etapa,
 * prioridade e dias de atraso (o assunto vai como o TIPO da demanda, porque o título pode ter endereço) e,
 * da agenda, só os horários. Nunca nome, telefone, e-mail, endereço ou relato do cidadão.
 */
const { db } = require("./db");
const config = require("./config");
const C = require("./configuracoes");
const IA = require("./ia/provedor");
const { pode } = require("./permissoes");
const { ETAPAS_ABERTAS, CATEGORIAS, PRIORIDADES, nomeEtapa } = require("./catalogo");

const ABERTAS = `(${ETAPAS_ABERTAS.map((e) => `'${e}'`).join(",")})`;
const hojeBR = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
const agoraBR = () => new Date().toLocaleString("sv-SE", { timeZone: "America/Sao_Paulo" }).slice(0, 16).replace(" ", "T");
const diasEntre = (a, b) => Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 864e5);
const inicioMesISO = (hoje) => new Date(hoje.slice(0, 8) + "01T00:00:00-03:00").toISOString();
const assunto = (d) => d.titulo || CATEGORIAS[d.categoria]?.nome || d.categoria;

/* ----------------------------- Números ----------------------------- */
function numeros() {
  const hoje = hojeBR();
  const ini = inicioMesISO(hoje);
  const d = db.prepare(`SELECT
      SUM(etapa IN ${ABERTAS}) abertas,
      SUM(etapa IN ${ABERTAS} AND criado_em >= strftime('%Y-%m-%dT%H:%M:%fZ','now','-7 days')) novas_semana,
      SUM(etapa IN ${ABERTAS} AND prazo IS NOT NULL AND prazo < :hoje) atrasadas,
      SUM(etapa IN ${ABERTAS} AND prazo = :hoje) vencem_hoje,
      SUM(etapa = 'aguardando') aguardando,
      SUM(etapa IN ${ABERTAS} AND prioridade = 'urgente') urgentes,
      SUM(etapa = 'resolvido' AND resolvido_em >= :ini) resolvidas_mes,
      SUM(etapa = 'resolvido' AND resolvido_em >= :ini AND (prazo IS NULL OR substr(resolvido_em, 1, 10) <= prazo)) resolvidas_mes_no_prazo
    FROM demandas`).get({ hoje, ini });
  for (const k of Object.keys(d)) d[k] = d[k] || 0;
  d.pct_no_prazo = d.resolvidas_mes ? Math.round((d.resolvidas_mes_no_prazo / d.resolvidas_mes) * 100) : null;

  const municipes = db.prepare("SELECT COUNT(*) n FROM municipes WHERE anonimizado_em IS NULL").get().n;
  const agora = agoraBR();
  const comp = db.prepare(`SELECT id, titulo, inicio, dia_inteiro, local FROM compromissos
      WHERE cancelado_em IS NULL AND substr(inicio, 1, 10) = ? ORDER BY dia_inteiro DESC, inicio`).all(hoje);
  const proximo = comp.find((c) => !c.dia_inteiro && c.inicio >= agora) || null;
  return {
    hoje, demandas: d, municipes,
    compromissos_hoje: comp.length,
    proximo_compromisso: proximo ? { id: proximo.id, titulo: proximo.titulo, hora: proximo.inicio.slice(11, 16), local: proximo.local } : null,
    agenda_hoje: comp.map((c) => ({ id: c.id, titulo: c.titulo, hora: c.dia_inteiro ? null : c.inicio.slice(11, 16) })),
  };
}

/** Casos para "Comece por aqui": atrasadas (mais antigas primeiro), urgentes, vencem hoje, esperando resposta há muito tempo. */
function prioritarios(limite = 6) {
  const hoje = hojeBR();
  const linhas = db.prepare(`SELECT d.id, protocolo, titulo, d.categoria, bairro, etapa, prioridade, prazo, d.atualizado_em, t.nome tipo
      FROM demandas d LEFT JOIN tipos_demanda t ON t.id = d.tipo_id WHERE etapa IN ${ABERTAS}
        AND ((prazo IS NOT NULL AND prazo <= :hoje) OR prioridade = 'urgente'
             OR (etapa = 'aguardando' AND atualizado_em < strftime('%Y-%m-%dT%H:%M:%fZ','now','-15 days')))
      ORDER BY (prazo IS NOT NULL AND prazo < :hoje) DESC, prazo IS NULL, prazo, ${"CASE prioridade " + Object.entries(PRIORIDADES).map(([k, v]) => `WHEN '${k}' THEN ${v.peso}`).join(" ") + " ELSE 9 END"}, d.criado_em
      LIMIT :limite`).all({ hoje, limite });
  return linhas.map((d) => {
    const atraso = d.prazo && d.prazo < hoje ? diasEntre(d.prazo, hoje) : 0;
    const parado = d.etapa === "aguardando" ? diasEntre(d.atualizado_em.slice(0, 10), hoje) : 0;
    const motivo = atraso ? `${atraso} ${atraso === 1 ? "dia" : "dias"} de atraso`
      : d.prazo === hoje ? "vence hoje"
      : d.prioridade === "urgente" ? "urgente"
      : `esperando resposta há ${parado} dias`;
    // `tipo` (assunto genérico, sem endereço) é o que vai para a IA; `assunto` (título) só aparece na tela
    return { protocolo: d.protocolo, assunto: assunto(d), tipo: d.tipo || CATEGORIAS[d.categoria]?.nome || d.categoria, bairro: d.bairro, etapa: nomeEtapa(d.etapa),
      prioridade: PRIORIDADES[d.prioridade]?.nome || d.prioridade, prazo: d.prazo, dias_atraso: atraso, motivo };
  });
}

/* ----------------------------- Feed ----------------------------- */
/** Atividades recentes, só do que o usuário pode ver. Sem dados pessoais do cidadão (só protocolo, assunto e bairro). */
function feed(usuario, limite = 15) {
  const itens = [];
  if (pode(usuario, "demandas", "ver")) {
    for (const d of db.prepare(`SELECT protocolo, titulo, categoria, bairro, criado_em, origem FROM demandas
        ORDER BY criado_em DESC LIMIT ?`).all(limite)) {
      itens.push({ em: d.criado_em, tipo: "demanda", titulo: `Nova demanda ${d.protocolo}`, texto: `${assunto(d)} · ${d.bairro}`, link: `#/demandas/${d.protocolo}` });
    }
    for (const h of db.prepare(`SELECT h.criado_em, h.status, h.usuario, d.protocolo, d.titulo, d.categoria, d.bairro
        FROM historico h JOIN demandas d ON d.id = h.demanda_id
        WHERE h.tipo = 'etapa' AND h.status NOT IN ('recebido','recebida') ORDER BY h.criado_em DESC LIMIT ?`).all(limite)) {
      itens.push({ em: h.criado_em, tipo: h.status === "resolvido" || h.status === "atendida" ? "resolvida" : "etapa",
        titulo: `${h.protocolo}: ${nomeEtapa(h.status)}`, texto: `${assunto(h)} · ${h.bairro}`, autor: h.usuario || null, link: `#/demandas/${h.protocolo}` });
    }
  }
  if (pode(usuario, "documentos", "ver")) {
    const { TIPOS } = require("./documentos/documentos");
    for (const d of db.prepare(`SELECT id, tipo, numero, ano, assunto, status, protocolado_em, revisado_em, criado_em FROM documentos
        ORDER BY max(criado_em, coalesce(revisado_em, ''), coalesce(protocolado_em, '')) DESC LIMIT ?`).all(limite)) {
      const nome = TIPOS[d.tipo]?.nome || d.tipo;
      const num = d.numero ? ` nº ${d.numero}/${d.ano}` : "";
      const [em, acao] = d.status === "protocolado" && d.protocolado_em ? [d.protocolado_em, "protocolado(a)"]
        : d.status === "pronto" && d.revisado_em ? [d.revisado_em, "pronto(a) para protocolar"] : [d.criado_em, "em elaboração"];
      itens.push({ em, tipo: d.status === "protocolado" ? "proposicao" : "documento", titulo: `${nome}${num} ${acao}`, texto: d.assunto || "", link: `#/documentos/${d.id}` });
    }
  }
  if (pode(usuario, "agenda", "ver")) {
    for (const p of db.prepare("SELECT id, protocolo, tipo, assunto, bairro, criado_em FROM pedidos_agenda ORDER BY criado_em DESC LIMIT ?").all(limite)) {
      itens.push({ em: p.criado_em, tipo: "pedido", titulo: `Pedido de agenda ${p.protocolo}`, texto: [p.assunto, p.bairro].filter(Boolean).join(" · "), link: `#/agenda/pedidos/${p.id}` });
    }
    for (const c of db.prepare(`SELECT id, titulo, inicio, dia_inteiro, criado_em FROM compromissos WHERE cancelado_em IS NULL AND origem <> 'google'
        ORDER BY criado_em DESC LIMIT ?`).all(limite)) {
      const quando = c.inicio.slice(8, 10) + "/" + c.inicio.slice(5, 7) + (c.dia_inteiro || c.inicio.length < 16 ? "" : " às " + c.inicio.slice(11, 16));
      itens.push({ em: c.criado_em, tipo: "compromisso", titulo: "Compromisso marcado", texto: `${c.titulo} · ${quando}`, link: `#/agenda/compromisso/${c.id}` });
    }
  }
  if (pode(usuario, "camara", "ver")) itens.push(...require("./camara/camara").feed(limite));
  return itens.sort((a, b) => (a.em < b.em ? 1 : -1)).slice(0, limite);
}

/**
 * Card "Na Câmara": proposições com a situação oficial importada da Câmara (fase 9).
 * Sem importação ainda, mostra as proposições prontas/protocoladas do próprio gabinete.
 */
function naCamara(usuario) {
  if (pode(usuario, "camara", "ver")) {
    const K = require("./camara/camara");
    const itens = K.ultimas(5);
    if (itens.length) return { fonte: "camara", itens: itens.map((p) => ({ rotulo: p.rotulo, texto: p.ementa, situacao: p.situacao, situacao_nome: p.situacao_nome,
      situacao_texto: p.situacao_texto, link: "#/camara", url: p.url })) };
  }
  if (!pode(usuario, "documentos", "ver")) return pode(usuario, "camara", "ver") ? { fonte: "camara", itens: [] } : null;
  const { TIPOS, STATUS } = require("./documentos/documentos");
  const linhas = db.prepare(`SELECT id, tipo, numero, ano, assunto, status, numero_camara, protocolado_em FROM documentos
      WHERE tipo <> 'oficio' AND status IN ('pronto','protocolado')
      ORDER BY coalesce(protocolado_em, revisado_em, criado_em) DESC LIMIT 5`).all();
  return { fonte: "documentos", itens: linhas.map((d) => ({ rotulo: `${TIPOS[d.tipo]?.nome || d.tipo}${d.numero ? ` nº ${d.numero}/${d.ano}` : ""}${d.numero_camara ? ` (Câmara: ${d.numero_camara})` : ""}`,
    texto: d.assunto, situacao: d.status, situacao_nome: STATUS[d.status]?.nome || d.status, link: `#/documentos/${d.id}` })) };
}

function saudacao(usuario) {
  const g = C.ler("gabinete", {});
  const h = Number(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo", hour: "numeric", hour12: false })) % 24;
  return {
    cumprimento: h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite",
    usuario: String(usuario?.nome || "").split(/\s+/).find((p) => p && !/^(vereador|vereadora|dr|dra|sr|sra)\.?$/i.test(p)) || "",
    vereador: config.vereador.nome, cargo: config.vereador.cargo, camara: config.vereador.camara,
    partido: g.partido || C.ler("camara_perfil", {})?.partido || null, legislatura: g.legislatura || C.ler("camara_perfil", {})?.legislatura?.replace(/\s*Legislatura$/i, "") || null,
  };
}

function dados(usuario) {
  const n = numeros();
  return {
    saudacao: saudacao(usuario),
    hoje: n.hoje,
    indicadores: {
      abertas: n.demandas.abertas, novas_semana: n.demandas.novas_semana,
      resolvidas_mes: n.demandas.resolvidas_mes, pct_no_prazo: n.demandas.pct_no_prazo,
      municipes: pode(usuario, "municipes", "ver") ? n.municipes : null,
      compromissos_hoje: pode(usuario, "agenda", "ver") ? n.compromissos_hoje : null,
      proximo_compromisso: pode(usuario, "agenda", "ver") ? n.proximo_compromisso : null,
    },
    contadores: { atrasadas: n.demandas.atrasadas, aguardando: n.demandas.aguardando, vencem_hoje: n.demandas.vencem_hoje,
      compromissos_hoje: pode(usuario, "agenda", "ver") ? n.compromissos_hoje : null },
    feed: feed(usuario),
    na_camara: naCamara(usuario),
    ia: IA.situacao(),
  };
}

/* ----------------------------- Resumo do dia ----------------------------- */
const linhaCaso = (c) => `${c.assunto}${c.assunto.includes(c.bairro) ? "" : ` (${c.bairro})`} — ${c.motivo}`;
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

/** Resumo sem IA, montado só com os números (sempre disponível). */
function resumoAutomatico(n, casos) {
  const d = n.demandas;
  const partes = [];
  if (d.atrasadas) partes.push(plural(d.atrasadas, "demanda atrasada", "demandas atrasadas"));
  if (d.vencem_hoje) partes.push(plural(d.vencem_hoje, "vence hoje", "vencem hoje"));
  if (n.compromissos_hoje) partes.push(plural(n.compromissos_hoje, "compromisso hoje", "compromissos hoje"));
  const titulo = partes.length ? partes.join(", ").replace(/, ([^,]*)$/, " e $1").replace(/^./, (c) => c.toUpperCase())
    : "Dia tranquilo: nenhuma demanda atrasada e nada vencendo hoje";
  const frases = [
    `O gabinete tem ${plural(d.abertas, "demanda em aberto", "demandas em aberto")}${d.novas_semana ? `, ${d.novas_semana} delas chegaram nos últimos 7 dias` : ""}.`,
  ];
  if (d.aguardando) frases.push(`${plural(d.aguardando, "está esperando", "estão esperando")} resposta de órgão público.`);
  if (d.urgentes) frases.push(`Entre as abertas, ${plural(d.urgentes, "é urgente", "são urgentes")}.`);
  if (d.resolvidas_mes) frases.push(`No mês, ${plural(d.resolvidas_mes, "demanda foi resolvida", "demandas foram resolvidas")}${d.pct_no_prazo != null ? ` (${d.pct_no_prazo}% no prazo)` : ""}.`);
  if (n.proximo_compromisso) frases.push(`Próximo compromisso: ${n.proximo_compromisso.titulo} às ${n.proximo_compromisso.hora}.`);
  return { titulo, paragrafo: frases.join(" "), comece: casos.map((c) => ({ protocolo: c.protocolo, texto: linhaCaso(c) })) };
}

const SISTEMA = `Você é assistente de um gabinete de vereador em ${config.vereador.cidade}/${config.vereador.uf}.
Escreva o resumo do dia para a equipe, em português do Brasil, tom direto e profissional, sem promoção pessoal e sem inventar fatos.
Use apenas os dados recebidos. Responda SOMENTE com um JSON no formato:
{"titulo": "uma frase com o essencial do dia (até 110 caracteres)",
 "paragrafo": "2 a 4 frases curtas com o panorama",
 "comece": [{"protocolo": "LL-…", "texto": "o que fazer e por quê, citando o atraso em dias quando houver"}]}
A lista "comece" segue a ordem de prioridade e usa só protocolos da lista recebida (no máximo 6).`;

/** Interpreta a resposta da IA; qualquer protocolo fora da lista é descartado. */
function interpretar(texto, casos) {
  const m = String(texto || "").match(/\{[\s\S]*\}/);
  if (!m) throw new Error("Resposta da IA sem JSON.");
  const j = JSON.parse(m[0]);
  const validos = new Map(casos.map((c) => [c.protocolo, c]));
  const corta = (v, max) => String(v || "").replace(/\s+/g, " ").trim().slice(0, max);
  const comece = (Array.isArray(j.comece) ? j.comece : [])
    .filter((i) => i && validos.has(i.protocolo))
    .slice(0, 6).map((i) => ({ protocolo: i.protocolo, texto: corta(i.texto, 220) || validos.get(i.protocolo).motivo }));
  const titulo = corta(j.titulo, 160), paragrafo = corta(j.paragrafo, 900);
  if (!titulo || !paragrafo) throw new Error("Resposta da IA incompleta.");
  // casos que a IA deixou de fora continuam na lista, no fim
  for (const c of casos) if (comece.length < 6 && !comece.some((i) => i.protocolo === c.protocolo))
    comece.push({ protocolo: c.protocolo, texto: linhaCaso(c) });
  return { titulo, paragrafo, comece };
}

const CHAVE = "resumo_dia";
let gerando = null;

/**
 * Resumo do dia. Usa o guardado se for de hoje (a menos que `forcar`); "Atualizar" tem intervalo mínimo
 * de 60 s para não gastar a IA à toa.
 */
async function resumoDoDia({ forcar = false } = {}) {
  const hoje = hojeBR();
  const guardado = C.ler(CHAVE, null);
  if (guardado?.data === hoje && (!forcar || Date.now() - Date.parse(guardado.gerado_em) < 60e3)) return guardado;
  if (gerando) return gerando;
  gerando = (async () => {
    const n = numeros();
    const casos = prioritarios();
    let r, origem = "automatico", erro = null;
    if (IA.ativa()) {
      const entrada = {
        data: hoje,
        numeros: { abertas: n.demandas.abertas, novas_7_dias: n.demandas.novas_semana, atrasadas: n.demandas.atrasadas,
          vencem_hoje: n.demandas.vencem_hoje, esperando_resposta: n.demandas.aguardando, urgentes: n.demandas.urgentes,
          resolvidas_no_mes: n.demandas.resolvidas_mes, pct_resolvidas_no_prazo: n.demandas.pct_no_prazo,
          compromissos_hoje: n.compromissos_hoje },
        // só os horários: título de compromisso pode ter nome de pessoa
        horarios_compromissos_hoje: n.agenda_hoje.map((c) => c.hora || "dia todo"),
        casos_prioritarios: casos.map(({ protocolo, tipo, bairro, etapa, prioridade, dias_atraso, motivo }) =>
          ({ protocolo, assunto: tipo, bairro, etapa, prioridade, dias_atraso, motivo })),
      };
      try {
        const ia = await IA.gerarTexto({ sistema: SISTEMA, texto: JSON.stringify(entrada), maxTokens: 900 });
        r = interpretar(ia.texto, casos);
        origem = "ia";
      } catch (e) { erro = String(e.message || e).slice(0, 200); }
    }
    if (!r) r = resumoAutomatico(n, casos);
    const resumo = { data: hoje, gerado_em: new Date().toISOString(), origem, erro, ...r };
    C.gravar(CHAVE, resumo);
    return resumo;
  })().finally(() => { gerando = null; });
  return gerando;
}

module.exports = { dados, resumoDoDia, prioritarios, feed, numeros, resumoAutomatico, interpretar };
