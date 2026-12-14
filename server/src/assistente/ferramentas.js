"use strict";
/**
 * Fase 11: ferramentas que o Assistente usa para consultar o banco (a IA nunca inventa número: ela pede a uma destas).
 * Regras:
 *  - cada ferramenta declara o módulo/ação exigido e é recusada para quem não tem a permissão (igual às rotas);
 *  - nada de dado pessoal de munícipe sai daqui: nome, telefone, e-mail, CPF e endereço são mascarados ou omitidos
 *    (o que vai para a IA é o assunto, o bairro, a etapa, datas e o texto do pedido já mascarado);
 *  - "propor_*" não muda nada: só cria uma proposta que a pessoa precisa confirmar (e pode desfazer).
 */
const { db } = require("../db");
const { pode } = require("../permissoes");
const { CATEGORIAS, ETAPAS } = require("../catalogo");

const chave = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const ABERTAS = Object.keys(ETAPAS).filter((e) => ETAPAS[e].aberta);
const hojeSP = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
const utc = (dia) => new Date(dia + "T00:00:00-03:00").toISOString();
const diaSeguinte = (dia) => new Date(Date.parse(dia + "T12:00:00Z") + 864e5).toISOString().slice(0, 10);
const ehData = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v || "") && !Number.isNaN(Date.parse(v));
const sql = (texto) => { const st = db.prepare(texto); st.setAllowUnknownNamedParameters(true); return st; };

/* ----------------------------- Máscara de dados pessoais ----------------------------- */
const RE_EMAIL = /[\w.+-]+@[\w-]+(\.[\w-]+)+/g;
const RE_CPF = /\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g;
const RE_FONE = /(\+?55\s?)?(\(?\d{2}\)?\s?)?9?\d{4}[-\s.]?\d{4}\b/g;
const RE_NUMERO_CASA = /\b(n[º°o]?\.?|n[uú]mero)\s*\d+/gi;

/** Tira e-mail, CPF, telefone e os nomes informados (ex.: nome do munícipe) de um texto livre. */
function mascarar(texto, nomes = []) {
  let t = String(texto ?? "").replace(RE_EMAIL, "[e-mail]").replace(RE_CPF, "[CPF]").replace(RE_FONE, (m) => (m.replace(/\D/g, "").length >= 8 ? "[telefone]" : m));
  for (const nome of nomes.filter((n) => n && n.length >= 3)) {
    const partes = [nome, ...String(nome).split(/\s+/).filter((p) => p.length >= 4 && !/^(da|de|do|dos|das)$/i.test(p))];
    for (const p of partes) t = t.replace(new RegExp(`\\b${p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "gi"), "[munícipe]");
  }
  return t.replace(/(\[munícipe\]\s*)+/g, "[munícipe] ");
}

/* ----------------------------- Filtros de demandas ----------------------------- */
const TIPOS = () => db.prepare("SELECT id, nome, categoria FROM tipos_demanda").all();

/** "saúde" → tipos da categoria saúde; "buraco" → tipo "Tapa-buracos"; sem correspondência → busca no texto. */
function resolverAssunto(texto) {
  const k = chave(texto);
  if (!k) return null;
  const cats = Object.entries(CATEGORIAS).filter(([id, c]) => chave(c.nome).includes(k) || k.includes(chave(c.nome)) || id === k).map(([id]) => id);
  const tipos = TIPOS().filter((t) => { const n = chave(t.nome); return n.includes(k) || (n.length >= 4 && k.includes(n)) || k.split(" ").some((p) => p.length >= 5 && n.includes(p)); });
  if (!cats.length && !tipos.length) return { texto: String(texto).slice(0, 60), nome: `"${String(texto).slice(0, 60)}" no texto` };
  const nome = [...cats.map((c) => CATEGORIAS[c].nome), ...tipos.filter((t) => !cats.includes(t.categoria)).map((t) => t.nome)].join(", ");
  return { categorias: cats, tipos: tipos.map((t) => t.id), nome };
}

function resolverBairros(texto) {
  const k = chave(texto);
  if (!k) return null;
  const todos = db.prepare("SELECT DISTINCT bairro b FROM demandas UNION SELECT nome FROM bairros").all().map((r) => r.b).filter(Boolean);
  const exatos = todos.filter((b) => chave(b) === k);
  const lista = exatos.length ? exatos : todos.filter((b) => chave(b).includes(k));
  return { lista: [...new Set(lista)], nome: lista.length ? [...new Set(lista)].slice(0, 5).join(", ") : String(texto) };
}

function periodoDe(a) {
  if (ehData(a.de) || ehData(a.ate)) {
    const de = ehData(a.de) ? a.de : "2000-01-01", ate = ehData(a.ate) ? a.ate : hojeSP();
    return { ini: utc(de), fim: utc(diaSeguinte(ate)), nome: `de ${de.split("-").reverse().join("/")} a ${ate.split("-").reverse().join("/")}` };
  }
  if (/^\d{4}$/.test(String(a.ano || ""))) return { ini: utc(`${a.ano}-01-01`), fim: utc(`${Number(a.ano) + 1}-01-01`), nome: `em ${a.ano}` };
  return null;
}

/** Monta o WHERE das demandas a partir dos argumentos da ferramenta. */
function filtroDemandas(a = {}) {
  const onde = ["1=1"], arg = {}, aplicados = [];
  const assunto = a.assunto ? resolverAssunto(a.assunto) : null;
  if (assunto) {
    if (assunto.texto) { onde.push("(d.titulo LIKE :busca OR d.descricao LIKE :busca)"); arg.busca = `%${assunto.texto}%`; }
    else {
      const partes = [];
      if (assunto.categorias.length) partes.push(`d.categoria IN (${assunto.categorias.map((c) => `'${c}'`).join(",")})`);
      if (assunto.tipos.length) partes.push(`d.tipo_id IN (${assunto.tipos.map(Number).join(",")})`);
      onde.push(`(${partes.join(" OR ")})`);
    }
    aplicados.push(`assunto: ${assunto.nome}`);
  }
  if (a.bairro) {
    const b = resolverBairros(a.bairro);
    if (!b.lista.length) { onde.push("0"); aplicados.push(`bairro: ${b.nome} (não encontrado)`); }
    else { onde.push(`d.bairro IN (${b.lista.map((_, i) => `:b${i}`).join(",")})`); b.lista.forEach((x, i) => (arg[`b${i}`] = x)); aplicados.push(`bairro: ${b.nome}`); }
  }
  const p = periodoDe(a);
  if (p) { onde.push("d.criado_em >= :ini AND d.criado_em < :fim"); Object.assign(arg, { ini: p.ini, fim: p.fim }); aplicados.push(`registradas ${p.nome}`); }
  if (a.etapa === "abertas") { onde.push(`d.etapa IN (${ABERTAS.map((e) => `'${e}'`).join(",")})`); aplicados.push("em aberto"); }
  else if (ETAPAS[a.etapa]) { onde.push("d.etapa = :etapa"); arg.etapa = a.etapa; aplicados.push(`etapa: ${ETAPAS[a.etapa].nome}`); }
  return { sql: onde.join(" AND "), arg, aplicados };
}

const diasDesde = (iso) => (iso ? Math.floor((Date.now() - Date.parse(iso)) / 864e5) : null);
const ULTIMO_MOV = "COALESCE((SELECT MAX(h.criado_em) FROM historico h WHERE h.demanda_id = d.id), d.atualizado_em, d.criado_em)";

function itemDemanda(d) {
  return { protocolo: d.protocolo, assunto: d.tipo || CATEGORIAS[d.categoria]?.nome, titulo: mascarar(d.titulo, [d.nome]), bairro: d.bairro,
    etapa: ETAPAS[d.etapa]?.nome || d.etapa, registrada_em: String(d.criado_em).slice(0, 10), prazo: d.prazo,
    atrasada: !!(d.prazo && d.prazo < hojeSP() && ETAPAS[d.etapa]?.aberta), dias_sem_movimento: diasDesde(d.ultimo) };
}

/* ----------------------------- Ferramentas ----------------------------- */
const props = {
  assunto: { type: "string", description: "Assunto ou tipo (ex.: saúde, iluminação, buraco). Opcional." },
  bairro: { type: "string", description: "Nome do bairro (ex.: Jardim América). Opcional." },
  ano: { type: "integer", description: "Ano de registro (ex.: 2026). Opcional." },
  de: { type: "string", description: "Data inicial AAAA-MM-DD. Opcional." },
  ate: { type: "string", description: "Data final AAAA-MM-DD. Opcional." },
  etapa: { type: "string", enum: ["abertas", ...Object.keys(ETAPAS)], description: "abertas = qualquer etapa em aberto. Opcional." },
};
const obj = (p, obrig = []) => ({ type: "object", properties: p, required: obrig });

const FERRAMENTAS = {
  contar_demandas: {
    perm: ["demandas", "ver"],
    descricao: "Conta demandas com filtros (assunto, bairro, período, etapa). Devolve total, resolvidas, em andamento, não atendidas, assunto mais comum, bairros com mais pedidos e tempo médio para resolver.",
    parametros: obj(props),
    executar(a) {
      const f = filtroDemandas(a);
      const t = sql(`SELECT COUNT(*) total, SUM(d.etapa = 'resolvido') resolvidas, SUM(d.etapa = 'nao_atendido') nao_atendidas,
          AVG(CASE WHEN d.etapa = 'resolvido' AND d.resolvido_em IS NOT NULL THEN julianday(d.resolvido_em) - julianday(d.criado_em) END) dias
          FROM demandas d WHERE ${f.sql}`).get(f.arg);
      const porAssunto = sql(`SELECT COALESCE(t.nome, d.categoria) nome, COUNT(*) n FROM demandas d LEFT JOIN tipos_demanda t ON t.id = d.tipo_id
          WHERE ${f.sql} GROUP BY 1 ORDER BY n DESC LIMIT 5`).all(f.arg).map((r) => ({ assunto: CATEGORIAS[r.nome]?.nome || r.nome, total: r.n }));
      const porBairro = sql(`SELECT d.bairro, COUNT(*) n FROM demandas d WHERE ${f.sql} GROUP BY d.bairro ORDER BY n DESC LIMIT 5`).all(f.arg).map((r) => ({ bairro: r.bairro, total: r.n }));
      const total = t.total || 0, resolvidas = t.resolvidas || 0, nao = t.nao_atendidas || 0;
      return { filtros: f.aplicados.length ? f.aplicados : ["todas as demandas"], total, resolvidas, em_andamento: total - resolvidas - nao, nao_atendidas: nao,
        assunto_mais_comum: porAssunto[0] || null, por_assunto: porAssunto, por_bairro: porBairro,
        tempo_medio_resolver_dias: t.dias == null ? null : Math.round(t.dias * 10) / 10 };
    },
  },

  listar_demandas: {
    perm: ["demandas", "ver"],
    descricao: "Lista até 15 demandas (protocolo, assunto, bairro, etapa, dias sem movimento, prazo) com os mesmos filtros de contar_demandas. Sem dados pessoais.",
    parametros: obj({ ...props, ordem: { type: "string", enum: ["recentes", "paradas", "prazo"], description: "Ordenação. Padrão: recentes." } }),
    executar(a) {
      const f = filtroDemandas(a);
      const ordem = { paradas: "ultimo ASC", prazo: "d.prazo IS NULL, d.prazo ASC" }[a.ordem] || "d.criado_em DESC";
      const itens = sql(`SELECT d.*, t.nome tipo, ${ULTIMO_MOV} ultimo FROM demandas d LEFT JOIN tipos_demanda t ON t.id = d.tipo_id
          WHERE ${f.sql} ORDER BY ${ordem} LIMIT 15`).all(f.arg);
      const total = sql(`SELECT COUNT(*) n FROM demandas d WHERE ${f.sql}`).get(f.arg).n;
      return { filtros: f.aplicados, total, mostrando: itens.length, itens: itens.map(itemDemanda) };
    },
  },

  demandas_paradas: {
    perm: ["demandas", "ver"],
    descricao: "Demandas em aberto sem nenhuma movimentação há N dias (padrão 15), das mais paradas para as menos. Use para apontar o que está esquecido.",
    parametros: obj({ dias: { type: "integer", description: "Mínimo de dias sem movimento (padrão 15)." }, bairro: props.bairro, assunto: props.assunto }),
    executar(a) {
      const dias = Math.min(Math.max(parseInt(a.dias) || 15, 1), 3650);
      const f = filtroDemandas({ assunto: a.assunto, bairro: a.bairro, etapa: "abertas" });
      const limite = new Date(Date.now() - dias * 864e5).toISOString();
      const linhas = sql(`SELECT * FROM (SELECT d.*, t.nome tipo, ${ULTIMO_MOV} ultimo FROM demandas d LEFT JOIN tipos_demanda t ON t.id = d.tipo_id
          WHERE ${f.sql}) WHERE ultimo < :limite ORDER BY ultimo ASC`).all({ ...f.arg, limite });
      return { dias_minimo: dias, total: linhas.length, itens: linhas.slice(0, 15).map(itemDemanda) };
    },
  },

  detalhar_demanda: {
    perm: ["demandas", "ver"],
    descricao: "Detalhes de UMA demanda pelo protocolo (LL-AAAA-NNNNNN): relato (com dados pessoais mascarados), etapa, órgão, prazo e histórico. Use para resumir ou sugerir resposta.",
    parametros: obj({ protocolo: { type: "string" } }, ["protocolo"]),
    executar(a) {
      const d = db.prepare(`SELECT d.*, t.nome tipo, o.nome orgao, u.nome responsavel FROM demandas d LEFT JOIN tipos_demanda t ON t.id = d.tipo_id
          LEFT JOIN orgaos o ON o.id = d.orgao_id LEFT JOIN usuarios u ON u.id = d.responsavel_id WHERE d.protocolo = ?`).get(String(a.protocolo || "").toUpperCase().trim());
      if (!d) return { erro: `Demanda ${a.protocolo} não encontrada.` };
      const nomes = [d.nome];
      const hist = db.prepare("SELECT criado_em, status, tipo, nota FROM historico WHERE demanda_id = ? ORDER BY id DESC LIMIT 15").all(d.id);
      const enc = db.prepare("SELECT texto, feito FROM demanda_encaminhamentos WHERE demanda_id = ? ORDER BY id").all(d.id);
      const ultimo = hist[0]?.criado_em || d.atualizado_em || d.criado_em;
      return { protocolo: d.protocolo, assunto: d.tipo || CATEGORIAS[d.categoria]?.nome, titulo: mascarar(d.titulo, nomes), bairro: d.bairro,
        relato: mascarar(d.descricao, nomes).slice(0, 3000), etapa: ETAPAS[d.etapa]?.nome || d.etapa, prioridade: d.prioridade, orgao: d.orgao,
        responsavel_da_equipe: d.responsavel, registrada_em: String(d.criado_em).slice(0, 10), prazo: d.prazo, numero_indicacao: d.numero_indicacao,
        dias_sem_movimento: diasDesde(ultimo), tem_whatsapp_do_cidadao: !!d.whatsapp,
        historico: hist.reverse().map((h) => ({ data: String(h.criado_em).slice(0, 10), etapa: ETAPAS[h.status]?.nome || h.status, tipo: h.tipo, nota: h.nota ? mascarar(h.nota, nomes).slice(0, 300) : null })),
        encaminhamentos: enc.map((e) => ({ texto: mascarar(e.texto, nomes), feito: !!e.feito })) };
    },
  },

  preparar_resposta: {
    perm: ["demandas", "ver"],
    descricao: "Entrega ao usuário a sugestão de mensagem para o cidadão de uma demanda (ele revisa, copia ou envia pelo WhatsApp). Escreva o texto usando {nome} onde vai o nome do cidadão; nunca invente prazos ou promessas.",
    parametros: obj({ protocolo: { type: "string" }, texto: { type: "string", description: "Mensagem curta e cordial, em português, com {nome}." } }, ["protocolo", "texto"]),
    executar(a) {
      const d = db.prepare("SELECT id FROM demandas WHERE protocolo = ?").get(String(a.protocolo || "").toUpperCase().trim());
      if (!d) return { erro: `Demanda ${a.protocolo} não encontrada.` };
      const texto = mascarar(String(a.texto || "").slice(0, 1500));
      if (texto.length < 10) return { erro: "Texto vazio." };
      return { ok: true, cartao: { tipo: "resposta", protocolo: String(a.protocolo).toUpperCase().trim(), texto }, aviso: "A sugestão aparece para o usuário revisar." };
    },
  },

  numeros_municipes: {
    perm: ["municipes", "ver"],
    descricao: "Números do cadastro de munícipes: total, novos no ano, bairros com mais cadastros, aniversariantes de hoje. Sem nomes.",
    parametros: obj({ bairro: props.bairro }),
    executar(a) {
      const b = a.bairro ? resolverBairros(a.bairro) : null;
      const onde = ["anonimizado_em IS NULL"], arg = {};
      if (b) { if (!b.lista.length) onde.push("0"); else { onde.push(`bairro IN (${b.lista.map((_, i) => `:b${i}`).join(",")})`); b.lista.forEach((x, i) => (arg[`b${i}`] = x)); } }
      const w = onde.join(" AND ");
      const ano = hojeSP().slice(0, 4), md = hojeSP().slice(5);
      return { filtro: b ? `bairro: ${b.nome}` : "todos", total: sql(`SELECT COUNT(*) n FROM municipes WHERE ${w}`).get(arg).n,
        novos_no_ano: sql(`SELECT COUNT(*) n FROM municipes WHERE ${w} AND substr(criado_em,1,4) = :ano`).get({ ...arg, ano }).n,
        aniversariantes_hoje: sql(`SELECT COUNT(*) n FROM municipes WHERE ${w} AND substr(nascimento,6) = :md`).get({ ...arg, md }).n,
        por_bairro: sql(`SELECT bairro, COUNT(*) n FROM municipes WHERE ${w} AND bairro IS NOT NULL GROUP BY bairro ORDER BY n DESC LIMIT 5`).all(arg).map((r) => ({ bairro: r.bairro, total: r.n })) };
    },
  },

  agenda: {
    perm: ["agenda", "ver"],
    descricao: "Compromissos (não cancelados) entre duas datas: quantidade e até 20 itens (data, hora, título sem dados pessoais, de quem é).",
    parametros: obj({ de: props.de, ate: props.ate }),
    executar(a) {
      const de = ehData(a.de) ? a.de : hojeSP(), ate = ehData(a.ate) ? a.ate : de;
      const itens = db.prepare(`SELECT inicio, dia_inteiro, titulo, tipo FROM compromissos WHERE cancelado_em IS NULL AND substr(inicio,1,10) BETWEEN ? AND ? ORDER BY inicio`).all(de, ate);
      return { de, ate, total: itens.length, itens: itens.slice(0, 20).map((c) => ({ data: c.inicio.slice(0, 10), hora: c.dia_inteiro ? null : c.inicio.slice(11, 16),
        titulo: mascarar(c.titulo), agenda: c.tipo === "vereador" ? "do vereador" : "da equipe" })) };
    },
  },

  na_camara: {
    perm: ["camara", "ver"],
    descricao: "Proposições do vereador na Câmara (situação oficial) e presença em sessões, por ano.",
    parametros: obj({ ano: props.ano }),
    executar(a) {
      const i = require("../camara/camara").indicadores(a.ano);
      return { ano: i.ano, proposicoes: i.proposicoes, como_primeiro_autor: i.autor_principal, aprovadas: i.aprovadas, em_tramitacao: i.em_tramitacao,
        por_tipo: (i.por_tipo || []).slice(0, 8), presenca_pct: i.pct_presenca, sessoes_com_chamada: i.sessoes };
    },
  },

  emendas: {
    perm: ["emendas", "ver"],
    descricao: "Emendas parlamentares: totais (destinado, pago, % pago, entregues, bairros) e até 10 emendas, com filtros de ano, status e bairro.",
    parametros: obj({ ano: props.ano, bairro: props.bairro, status: { type: "string", enum: ["indicada", "aprovada", "empenhada", "paga", "entregue"] } }),
    executar(a) {
      const E = require("../emendas");
      const q = { ano: a.ano ? String(a.ano) : undefined, status: a.status, bairro: a.bairro };
      const l = E.listar(q);
      return { totais: l.totais, itens: l.itens.slice(0, 10).map((e) => ({ rotulo: e.rotulo, objeto: e.objeto, bairro: e.bairro, area: e.area_nome, status: e.status_nome, valor: e.valor_indicado, pago: e.valor_pago })) };
    },
  },

  prestacao_de_contas: {
    perm: ["prestacao", "ver"],
    descricao: "Indicadores do mandato por período (30d, 90d, ano, mandato): demandas resolvidas e registradas, munícipes atendidos, bairros, tempo médio, proposições, compromissos, emendas.",
    parametros: obj({ periodo: { type: "string", enum: ["30d", "90d", "ano", "mandato"] } }),
    executar(a) {
      const r = require("../prestacao").relatorio({ periodo: a.periodo || "ano" });
      return { periodo: r.periodo, indicadores: r.indicadores };
    },
  },

  propor_mudar_etapa: {
    perm: ["demandas", "editar"],
    descricao: "PROPÕE mudar a etapa de uma demanda. Não muda nada: o usuário vê um botão Confirmar (e pode desfazer depois). Só use quando o usuário pedir.",
    parametros: obj({ protocolo: { type: "string" }, etapa: { type: "string", enum: Object.keys(ETAPAS) }, nota: { type: "string", description: "Nota para o histórico (opcional)." } }, ["protocolo", "etapa"]),
    executar(a, ctx) { return require("./acoes").propor("mudar_etapa", a, ctx); },
  },

  propor_criar_demandas: {
    perm: ["demandas", "criar"],
    descricao: "PROPÕE registrar uma ou mais demandas (ex.: pedidos ditados pelo usuário). Não grava nada: o usuário confere a lista e confirma.",
    parametros: obj({
      assunto: { type: "string", description: "Assunto comum (tipo de demanda), se houver." },
      itens: { type: "array", maxItems: 200, items: obj({ nome: { type: "string" }, telefone: { type: "string" }, bairro: { type: "string" },
        endereco: { type: "string" }, descricao: { type: "string" }, assunto: { type: "string" } }, ["descricao"]) },
    }, ["itens"]),
    executar(a, ctx) { return require("./acoes").propor("criar_demandas", { origem: "assistente", ...a }, ctx); },
  },
};

/** Ferramentas que este usuário pode usar (as outras nem são oferecidas à IA). */
function disponiveis(usuario) {
  return Object.entries(FERRAMENTAS).filter(([, f]) => pode(usuario, ...f.perm))
    .map(([nome, f]) => ({ nome, descricao: f.descricao, parametros: f.parametros }));
}

/** Executa uma ferramenta checando a permissão de novo (a IA pode pedir uma que não foi oferecida). */
function executar(nome, args, ctx) {
  const f = FERRAMENTAS[nome];
  if (!f) return { erro: `Ferramenta desconhecida: ${nome}` };
  if (!pode(ctx.usuario, ...f.perm)) return { erro: "Sem permissão para esta consulta." };
  try { return f.executar(args && typeof args === "object" ? args : {}, ctx); }
  catch (e) { return { erro: String(e.message || e).slice(0, 200) }; }
}

module.exports = { FERRAMENTAS, disponiveis, executar, mascarar, resolverAssunto, resolverBairros, filtroDemandas, chave };
