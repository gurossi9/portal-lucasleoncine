"use strict";
/**
 * Fase 12: Posts e stories.
 * A arte é desenhada no navegador (canvas) a partir de 8 modelos; aqui ficam o "projeto" de cada arte (para reabrir e
 * editar), as fotos enviadas, a legenda (IA ou automática), a arte de aniversário em 1 clique, a arte a partir de uma
 * demanda resolvida (fotos de antes e depois) e a conversão opcional do vídeo para MP4 (ffmpeg, quando houver).
 *
 * Regra do gabinete: conteúdo informativo sobre o trabalho do gabinete, sem promoção pessoal (estrutura pública,
 * art. 37, § 1º, da Constituição). A legenda nunca recebe dado pessoal de munícipe, e o texto passa por um alerta de
 * termos de promoção/campanha.
 */
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const config = require("./config");
const { db } = require("./db");
const { modoDemonstracao } = require("./modo");
const { lerFoto } = require("./demandas");
const { CATEGORIAS, ETAPAS } = require("./catalogo");
const { CanalMensagem } = require("./canal-mensagem");
const IA = require("./ia/provedor");

const erro = (status, msg) => Object.assign(new Error(msg), { status });
const limpar = (v, max) => String(v ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim().slice(0, max);
const hojeSP = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());

/** Os modelos (8 originais + os 2 stories de "atendida" no padrão visual do gabinete). `campos` = o que a equipe preenche (o desenho de cada um fica no painel, em modulos/posts-modelos.js). */
const MODELOS = {
  acao:         { nome: "Ação / entrega", campos: ["titulo", "texto", "local", "data"], tags: ["trabalho", "zeladoria"] },
  agenda:       { nome: "Agenda do dia", campos: ["titulo", "itens", "data"], tags: ["agenda"] },
  projeto:      { nome: "Projeto", campos: ["titulo", "texto", "numero", "situacao"], tags: ["legislativo", "projetodelei"] },
  recado:       { nome: "Recado", campos: ["titulo", "texto"], tags: ["informativo"] },
  numero:       { nome: "Número / indicador", campos: ["numero", "titulo", "texto"], tags: ["prestacaodecontas", "transparencia"] },
  evento:       { nome: "Evento", campos: ["titulo", "data", "hora", "local", "texto"], tags: ["evento", "participe"] },
  aniversario:  { nome: "Aniversário", campos: ["nome", "texto"], tags: [] },
  antes_depois: { nome: "Antes e depois", campos: ["titulo", "texto", "local"], tags: ["antesedepois", "zeladoria"] },
  indicacao_atendida:   { nome: "Indicação atendida", campos: ["rua", "bairro", "servico"], tags: ["indicacaoatendida", "zeladoria"], formato: "story" },
  solicitacao_atendida: { nome: "Solicitação atendida", campos: ["rua", "bairro", "servico"], tags: ["solicitacaoatendida", "zeladoria"], formato: "story" },
  emenda_entregue:   { nome: "Emenda entregue", campos: ["titulo", "destaque", "texto", "local"], tags: ["emendaimpositiva", "prestacaodecontas"], formato: "feed" },
  data_comemorativa: { nome: "Data comemorativa", campos: ["data", "titulo", "texto"], tags: ["datacomemorativa"], formato: "feed" },
  projeto_foto:      { nome: "Projeto de lei (com foto)", campos: ["titulo", "numero", "texto", "coautor"], tags: ["legislativo", "projetodelei"], formato: "feed" },
  noticia:           { nome: "Notícia", campos: ["titulo", "texto"], tags: ["noticia"], formato: "feed" },
};
/** Foto padrão do selo "Vereador presente" (pode ser trocada ou retirada na arte). */
const FOTO_VEREADOR = "/assets/vereador.jpg";
const FORMATOS = { feed: "Feed (4:5)", story: "Story em vídeo (9:16)", carrossel: "Carrossel" };
const STATUS = { rascunho: "Rascunho", pronto: "Pronto", publicado: "Publicado" };

/** Endereços de imagem aceitos dentro do projeto da arte (só do próprio painel ou do site). */
const SRC_OK = /^(\/api\/painel\/posts\/\d+\/imagens\/\d+|\/api\/painel\/demandas\/\d+\/fotos\/(\d+|cidadao)|\/assets\/[\w.-]+\.(png|jpe?g|webp))$/;

/** Remove do JSON tudo o que não é dado simples e qualquer imagem de fora do painel. */
function sanitizar(v, prof = 0) {
  if (prof > 8) return null;
  if (Array.isArray(v)) return v.slice(0, 60).map((x) => sanitizar(x, prof + 1));
  if (v && typeof v === "object") {
    const o = {};
    for (const [k, x] of Object.entries(v).slice(0, 80)) {
      if (!/^[\w-]{1,40}$/.test(k)) continue;
      if (k === "src") { if (typeof x === "string" && SRC_OK.test(x)) o.src = x; continue; }
      o[k] = sanitizar(x, prof + 1);
    }
    return o;
  }
  if (typeof v === "string") return limpar(v, 2000);
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  if (typeof v === "boolean" || v == null) return v ?? null;
  return null;
}

/** Termos que indicam promoção pessoal ou campanha: o painel mostra um alerta (não bloqueia; a decisão é do gabinete). */
const TERMOS_ALERTA = [
  [/\bvot(e|em|ar|o|os)\b/i, "pedido de voto"], [/\bcandidat/i, "candidatura"], [/\belei[çc][ãa]o|\beleitor/i, "eleição"],
  [/\breelei/i, "reeleição"], [/\bpartido\b|\bcoliga/i, "partido"], [/\bmeu trabalho\b|\beu (fiz|consegui|trouxe|entreguei)\b/i, "primeira pessoa (\"eu fiz\")"],
  [/\bgra[çc]as ao vereador\b|\bpresente do vereador\b/i, "atribuição pessoal (\"graças ao vereador\")"],
];
function alertas(...textos) {
  const t = textos.filter(Boolean).join(" \n ");
  return [...new Set(TERMOS_ALERTA.filter(([re]) => re.test(t)).map(([, nome]) => nome))];
}

/* ------------------------------ CRUD ------------------------------ */
const buscar = (id) => db.prepare("SELECT * FROM posts WHERE id = ?").get(Number(id));
function buscarOu404(id) { const p = buscar(id); if (!p) throw erro(404, "Arte não encontrada."); return p; }

function paraApi(p, { completo = false } = {}) {
  const dados = JSON.parse(p.dados || "{}");
  const r = { id: p.id, titulo: p.titulo, modelo: p.modelo, modelo_nome: MODELOS[p.modelo]?.nome || p.modelo, formato: p.formato,
    status: p.status, publicado_em: p.publicado_em, demanda_id: p.demanda_id, municipe_id: p.municipe_id, versao: p.versao,
    demo: !!p.demo, criado_em: p.criado_em, atualizado_em: p.atualizado_em, dados,
    capa: dados.imagens?.foto?.src || dados.imagens?.antes?.src || null };
  if (completo) Object.assign(r, { dados, legenda: p.legenda || "", hashtags: p.hashtags || "", alertas: alertas(JSON.stringify(dados.campos || {}), JSON.stringify(dados.slides || []), p.legenda),
    imagens: db.prepare("SELECT id FROM posts_imagens WHERE post_id = ? ORDER BY id").all(p.id).map((i) => ({ id: i.id, src: `/api/painel/posts/${p.id}/imagens/${i.id}` })),
    criado_por_nome: p.criado_por ? db.prepare("SELECT nome FROM usuarios WHERE id = ?").get(p.criado_por)?.nome : null,
    protocolo: p.demanda_id ? db.prepare("SELECT protocolo FROM demandas WHERE id = ?").get(p.demanda_id)?.protocolo : null,
    fotos_demanda: p.demanda_id ? fotosDemanda(p.demanda_id) : [] });
  return r;
}

/** Fotos da demanda de origem (para escolher antes/depois na arte). */
function fotosDemanda(demandaId) {
  const d = db.prepare("SELECT id, foto_arquivo FROM demandas WHERE id = ?").get(demandaId);
  if (!d) return [];
  const lista = db.prepare("SELECT id, momento FROM demanda_fotos WHERE demanda_id = ? ORDER BY id").all(d.id).map((f) => ({ src: `/api/painel/demandas/${d.id}/fotos/${f.id}`, momento: f.momento }));
  if (d.foto_arquivo) lista.unshift({ src: `/api/painel/demandas/${d.id}/fotos/cidadao`, momento: "antes" });
  return lista;
}

function listar({ modelo, status, q } = {}) {
  const onde = ["(demo = 0 OR ?)"]; const arg = [modoDemonstracao() ? 1 : 0];
  if (MODELOS[modelo]) { onde.push("modelo = ?"); arg.push(modelo); }
  if (STATUS[status]) { onde.push("status = ?"); arg.push(status); }
  if (q) { onde.push("titulo LIKE ?"); arg.push(`%${limpar(q, 80)}%`); }
  return db.prepare(`SELECT * FROM posts WHERE ${onde.join(" AND ")} ORDER BY atualizado_em DESC LIMIT 200`).all(...arg).map((p) => paraApi(p));
}

function normalizar(c, atual = {}) {
  const modelo = c.modelo ?? atual.modelo;
  if (!MODELOS[modelo]) throw erro(422, "Escolha um dos modelos.");
  const formato = c.formato ?? atual.formato ?? "feed";
  if (!FORMATOS[formato]) throw erro(422, "Formato inválido.");
  const dados = c.dados !== undefined ? sanitizar(c.dados && typeof c.dados === "object" ? c.dados : {}) : JSON.parse(atual.dados || "{}");
  const json = JSON.stringify(dados);
  if (json.length > 64 * 1024) throw erro(413, "Arte grande demais (texto em excesso).");
  const titulo = limpar(c.titulo ?? atual.titulo ?? dados.campos?.titulo ?? MODELOS[modelo].nome, 120) || MODELOS[modelo].nome;
  const status = c.status ?? atual.status ?? "rascunho";
  if (!STATUS[status]) throw erro(422, "Situação inválida.");
  return { modelo, formato, dados: json, titulo, status,
    legenda: c.legenda !== undefined ? limpar(c.legenda, 2200) : atual.legenda ?? null,
    hashtags: c.hashtags !== undefined ? limpar(c.hashtags, 500) : atual.hashtags ?? null };
}

function criar(c, usuario, extra = {}) {
  const d = normalizar(c);
  const id = Number(db.prepare(`INSERT INTO posts (titulo, modelo, formato, dados, legenda, hashtags, status, publicado_em, demanda_id, municipe_id, demo, criado_por, atualizado_por)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(d.titulo, d.modelo, d.formato, d.dados, d.legenda, d.hashtags, d.status,
    d.status === "publicado" ? new Date().toISOString() : null, extra.demanda_id ?? null, extra.municipe_id ?? null,
    modoDemonstracao() ? 1 : 0, usuario?.id ?? null, usuario?.id ?? null).lastInsertRowid);
  return buscar(id);
}

function editar(id, c, usuario) {
  const antes = buscarOu404(id);
  if (c.versao != null && Number(c.versao) !== antes.versao) throw Object.assign(erro(409, "Outra pessoa salvou esta arte enquanto você editava. Recarregue para ver a versão nova."), { atual: paraApi(antes, { completo: true }) });
  const d = normalizar(c, antes);
  const publicado = d.status === "publicado" ? antes.publicado_em || new Date().toISOString() : null;
  db.prepare(`UPDATE posts SET titulo = ?, modelo = ?, formato = ?, dados = ?, legenda = ?, hashtags = ?, status = ?, publicado_em = ?,
    versao = versao + 1, atualizado_por = ?, atualizado_em = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`)
    .run(d.titulo, d.modelo, d.formato, d.dados, d.legenda, d.hashtags, d.status, publicado, usuario?.id ?? null, antes.id);
  return { antes, depois: buscar(antes.id) };
}

function excluir(id) {
  const p = buscarOu404(id);
  const arquivos = db.prepare("SELECT arquivo FROM posts_imagens WHERE post_id = ?").all(p.id).map((i) => i.arquivo);
  db.prepare("DELETE FROM posts WHERE id = ?").run(p.id);
  for (const rel of arquivos) fs.rmSync(path.join(config.pastas.dados, rel), { force: true });
  return p;
}

/* ------------------------------ Fotos da arte ------------------------------ */
async function adicionarImagem(id, arquivo, usuario) {
  const p = buscarOu404(id);
  if (db.prepare("SELECT COUNT(*) n FROM posts_imagens WHERE post_id = ?").get(p.id).n >= 20) throw erro(422, "Limite de 20 fotos por arte.");
  const foto = await lerFoto(arquivo);
  if (!foto) throw erro(422, "Escolha uma foto.");
  if (foto.ext === ".heic") throw erro(415, "Fotos HEIC (iPhone) não abrem no navegador para montar a arte. Envie em JPG ou PNG.");
  const rel = path.join("posts", String(p.id), `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}${foto.ext}`);
  fs.mkdirSync(path.dirname(path.join(config.pastas.dados, rel)), { recursive: true });
  fs.writeFileSync(path.join(config.pastas.dados, rel), foto.buf, { mode: 0o640 });
  const img = Number(db.prepare("INSERT INTO posts_imagens (post_id, arquivo, criado_por) VALUES (?,?,?)").run(p.id, rel, usuario?.id ?? null).lastInsertRowid);
  return { id: img, src: `/api/painel/posts/${p.id}/imagens/${img}` };
}
function arquivoImagem(id, img) {
  const r = db.prepare("SELECT arquivo FROM posts_imagens WHERE id = ? AND post_id = ?").get(Number(img), Number(id));
  if (!r) throw erro(404, "Foto não encontrada.");
  return path.join(config.pastas.dados, r.arquivo);
}

/* ------------------------------ Aniversário em 1 clique ------------------------------ */
const TRATAMENTOS = /^(dona|d\.|seu|sr\.?|sra\.?|srta\.?|dr\.?|dra\.?|prof\.?|profa\.?|pastor|pastora|padre|irmã|irmão)$/i;
/** Primeiro nome, sem "Dona", "Seu", "Dr."… ("Dona Aparecida Bortolotto" → "Aparecida"). */
const primeiroNome = (n) => String(n || "").trim().split(/\s+/).find((p) => !TRATAMENTOS.test(p)) || "";
function idade(nasc, hoje) {
  const [a, m, d] = nasc.split("-").map(Number); const [ha, hm, hd] = hoje.split("-").map(Number);
  return ha - a - (hm < m || (hm === m && hd < d) ? 1 : 0);
}

function aniversariantes(data = hojeSP()) {
  const dia = /^\d{4}-\d{2}-\d{2}$/.test(data) ? data : hojeSP();
  const ano = dia.slice(0, 4);
  return db.prepare(`SELECT id, nome, telefone, bairro, nascimento FROM municipes
      WHERE nascimento IS NOT NULL AND substr(nascimento, 6, 5) = ? AND anonimizado_em IS NULL AND (demo = 0 OR ?)
      ORDER BY nome COLLATE NOCASE LIMIT 200`).all(dia.slice(5), modoDemonstracao() ? 1 : 0)
    .map((m) => {
      const post = db.prepare("SELECT id FROM posts WHERE modelo = 'aniversario' AND municipe_id = ? AND substr(criado_em, 1, 4) = ? ORDER BY id DESC").get(m.id, ano);
      const i = idade(m.nascimento, dia);
      return { id: m.id, nome: m.nome, primeiro_nome: primeiroNome(m.nome), bairro: m.bairro, idade: i > 0 && i < 130 ? i : null,
        tem_whatsapp: /^55\d{10,11}$/.test(m.telefone || ""), post_id: post?.id ?? null };
    });
}

const textoAniversario = (nome, gabinete) => `Feliz aniversário, ${nome}! O ${gabinete} deseja um novo ano de saúde, paz e muitas conquistas.`;
const nomeGabinete = () => `gabinete do ${config.vereador.cargo.toLowerCase()} ${config.vereador.nome}`;

function doAniversario(municipeId, usuario) {
  const m = db.prepare("SELECT id, nome, telefone FROM municipes WHERE id = ? AND anonimizado_em IS NULL").get(Number(municipeId));
  if (!m) throw erro(404, "Munícipe não encontrado.");
  const nome = primeiroNome(m.nome);
  const p = criar({ modelo: "aniversario", formato: "feed", titulo: `Aniversário — ${nome}`,
    dados: { campos: { nome, texto: "Que seu novo ano seja de saúde, paz e muitas conquistas." } },
    legenda: textoAniversario(nome, nomeGabinete()), hashtags: "" }, usuario, { municipe_id: m.id });
  return { post: paraApi(p, { completo: true }), whatsapp: whatsappAniversario(m) };
}

function whatsappAniversario(m) {
  try { return CanalMensagem.preparar(m.telefone, textoAniversario(primeiroNome(m.nome), nomeGabinete())); } catch { return null; }
}

/* ------------------------------ A partir de uma demanda resolvida ------------------------------ */
function daDemanda(demandaId, usuario, modeloPedido) {
  const d = db.prepare("SELECT * FROM demandas WHERE id = ? OR protocolo = ?").get(Number(demandaId) || 0, String(demandaId));
  if (!d) throw erro(404, "Demanda não encontrada.");
  if (d.etapa !== "resolvido") throw erro(422, `A arte de entrega parte de uma demanda resolvida (esta está em "${ETAPAS[d.etapa]?.nome || d.etapa}").`);
  const tipo = d.tipo_id ? db.prepare("SELECT nome FROM tipos_demanda WHERE id = ?").get(d.tipo_id)?.nome : null;
  const assunto = tipo || CATEGORIAS[d.categoria]?.nome || "Pedido";
  const fotos = db.prepare("SELECT id, momento FROM demanda_fotos WHERE demanda_id = ? ORDER BY id").all(d.id);
  const antes = fotos.find((f) => f.momento === "antes")?.id ?? (d.foto_arquivo ? "cidadao" : null);
  const depois = [...fotos].reverse().find((f) => f.momento === "depois")?.id ?? null;
  const src = (f) => f != null ? { src: `/api/painel/demandas/${d.id}/fotos/${f}` } : undefined;
  const local = [d.logradouro ? String(d.logradouro).replace(/,?\s*\d+.*$/, "") : null, d.bairro].filter(Boolean).join(" — ");
  const antesDepois = antes != null && depois != null;
  const titulo = `${assunto} — ${d.bairro || d.protocolo}`;
  // padrão: story "Indicação atendida" quando a demanda virou Indicação; senão "Solicitação atendida"
  const temIndicacao = !!db.prepare(`SELECT 1 FROM documento_demandas x JOIN documentos o ON o.id = x.documento_id
    WHERE x.demanda_id = ? AND o.tipo = 'indicacao' LIMIT 1`).get(d.id);
  const modelo = ["indicacao_atendida", "solicitacao_atendida", "antes_depois", "acao"].includes(modeloPedido) ? modeloPedido
    : temIndicacao ? "indicacao_atendida" : "solicitacao_atendida";
  // nada de nome, telefone nem número da casa do munícipe: só assunto, rua e bairro
  let p;
  if (modelo === "indicacao_atendida" || modelo === "solicitacao_atendida") {
    const rua = d.logradouro ? String(d.logradouro).replace(/,?\s*\d+.*$/, "").trim() : "";
    const campos = { rua, bairro: d.bairro || "", servico: assunto };
    const imagens = modelo === "indicacao_atendida" ? { foto: src(depois ?? antes) }
      : { foto: src(antes ?? depois), foto2: antes != null && depois != null ? src(depois) : undefined, vereador: { src: FOTO_VEREADOR } };
    p = criar({ modelo, formato: "story", titulo, dados: { campos, imagens } }, usuario, { demanda_id: d.id });
  } else {
    const campos = { titulo: `${assunto}: pedido atendido`, texto: `Pedido de moradores encaminhado pelo gabinete e atendido pela Prefeitura.`, local };
    const ad = modelo === "antes_depois" && antesDepois;
    p = criar({ modelo: ad ? "antes_depois" : "acao", formato: "feed", titulo,
      dados: { campos, imagens: ad ? { antes: src(antes), depois: src(depois) } : { foto: src(depois ?? antes) } } }, usuario, { demanda_id: d.id });
  }
  return paraApi(p, { completo: true });
}

/* ------------------------------ Legenda e hashtags ------------------------------ */
const SISTEMA_LEGENDA = `Você escreve legendas para o Instagram do gabinete de um vereador de ${config.vereador.cidade}/${config.vereador.uf}.
Regras obrigatórias (estrutura pública, princípio da impessoalidade, art. 37, § 1º, da Constituição):
- Tom informativo e de utilidade pública, sobre o trabalho do gabinete e serviços à população. Português do Brasil, claro e cordial.
- Sem promoção pessoal: não elogie o vereador, não use "eu fiz", não peça voto, não cite partido, eleição ou candidatura.
- Não invente fatos, números, datas ou nomes: use só o que vier nos campos. Não inclua dados pessoais de ninguém.
- Até 600 caracteres, no máximo 2 emojis, termine convidando a acompanhar ou a procurar o gabinete quando fizer sentido.
- De 3 a 6 hashtags relevantes e locais, sem acento, sem hashtags de campanha.
Responda só com JSON: {"legenda": "...", "hashtags": ["#..."]}`;

/** " na Av. Rafael Vitta, Vila Jones" (campos rua/bairro dos stories de atendida). */
function enderecoAtendida(c) {
  const rua = String(c.rua || "").trim(), bairro = String(c.bairro || "").trim().replace(/^bairro:?\s*/i, "");
  if (!rua && !bairro) return "";
  return ` ${rua ? "na " + rua : "no bairro"}${rua && bairro ? ", " : " "}${bairro}`.replace(/\s+$/, "");
}

function legendaAutomatica(modelo, c = {}) {
  const t = (s) => (s ? String(s).trim() : "");
  const ponto = (s) => (s && !/[.!?]$/.test(s) ? s + "." : s);
  const sem = (s) => String(s || "").replace(/\*+/g, ""); // tira a marcação **negrito** / *destaque* da arte
  const rua = t(c.local).split(/\s+[—–-]\s+/)[0];
  const local = t(c.local) && !(rua && t(c.titulo).toLowerCase().includes(rua.toLowerCase())) ? ` em ${t(c.local)}` : "";
  const partes = {
    acao: [ponto(`${t(c.titulo) || "Mais um pedido atendido"}${local}`), ponto(t(c.texto)), "Tem uma demanda no seu bairro? Fale com o gabinete pelo formulário no link da bio."],
    agenda: [`Agenda do gabinete${t(c.data) ? ` — ${t(c.data)}` : ""}:`, t(c.itens), "Acompanhe o trabalho do mandato por aqui."],
    projeto: [ponto(`${t(c.titulo) || "Projeto em tramitação"}${t(c.numero) ? ` (${t(c.numero)})` : ""}`), ponto(t(c.texto)), t(c.situacao) ? `Situação: ${t(c.situacao)}.` : "", "Acompanhe a tramitação no site da Câmara."],
    recado: [ponto(t(c.titulo)), ponto(t(c.texto))],
    numero: [ponto(`${t(c.numero)} ${t(c.titulo)}`.trim()), ponto(t(c.texto)), "Transparência: os números do mandato estão na prestação de contas."],
    evento: [ponto(t(c.titulo)), [t(c.data), t(c.hora), t(c.local)].filter(Boolean).join(" · "), ponto(t(c.texto)), "Participe!"],
    aniversario: [`Feliz aniversário${t(c.nome) ? `, ${t(c.nome)}` : ""}!`, ponto(t(c.texto))],
    antes_depois: [ponto(`Antes e depois${t(c.titulo) ? `: ${t(c.titulo)}` : ""}${local}`), ponto(t(c.texto)), "Tem uma demanda no seu bairro? Fale com o gabinete."],
    emenda_entregue: [ponto(`${t(c.titulo) || "Emenda impositiva"} ${(t(c.destaque) || "entregue").replace(/!+$/, "").toLowerCase()}!`.replace(/\.!$/, "!")),
      ponto(sem(`${t(c.texto)} ${t(c.local)}`.trim())), "Transparência: as emendas do mandato estão na prestação de contas."],
    data_comemorativa: [`${t(c.data) ? t(c.data) + " — " : ""}${sem(t(c.titulo))}`, ponto(sem(t(c.texto)))],
    projeto_foto: [ponto(`${sem(t(c.titulo)) || "Projeto de lei"}${t(c.numero) ? ` ${t(c.numero)}` : ""}`), ponto(sem(t(c.texto))), "Acompanhe a tramitação no site da Câmara."],
    noticia: [ponto(sem(t(c.titulo))), t(c.texto) && !/legenda/i.test(c.texto) ? ponto(sem(t(c.texto))) : ""],
    indicacao_atendida: [ponto(`Indicação atendida${t(c.servico) ? `: ${t(c.servico).toLowerCase()}` : ""}${enderecoAtendida(c)}`),
      "O pedido chegou ao gabinete, virou Indicação na Câmara e foi atendido pela Prefeitura.", "Tem uma demanda no seu bairro? Fale com o gabinete pelo formulário no link da bio."],
    solicitacao_atendida: [ponto(`Solicitação atendida${t(c.servico) ? `: ${t(c.servico).toLowerCase()}` : ""}${enderecoAtendida(c)}`),
      "Pedido de moradores encaminhado pelo gabinete e atendido pela Prefeitura.", "Tem uma demanda no seu bairro? Fale com o gabinete pelo formulário no link da bio."],
  }[modelo] || [t(c.titulo), t(c.texto)];
  const semAcento = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9]/g, "").toLowerCase();
  const tags = [semAcento(config.vereador.cidade), ...(MODELOS[modelo]?.tags || [])];
  if (modelo !== "aniversario" && (c.bairro || c.local)) { const b = semAcento(String(c.bairro || c.local).split("—").pop()); if (b && b.length < 30) tags.push(b); }
  return { legenda: partes.filter(Boolean).join("\n\n"), hashtags: [...new Set(tags)].filter(Boolean).map((x) => "#" + x) };
}

async function legenda({ modelo, campos = {}, slides = [] } = {}) {
  if (!MODELOS[modelo]) throw erro(422, "Escolha um dos modelos.");
  const c = sanitizar(campos) || {};
  const auto = legendaAutomatica(modelo, c);
  // aniversário: é para a pessoa, com o nome dela; não vai para a IA
  if (modelo === "aniversario" || !IA.ativa()) return { ...auto, modo: "automatico", alertas: alertas(auto.legenda) };
  const { mascarar } = require("./assistente/ferramentas");
  const entrada = { modelo: MODELOS[modelo].nome, campos: Object.fromEntries(Object.entries(c).map(([k, v]) => [k, typeof v === "string" ? mascarar(v) : v])),
    slides: (Array.isArray(slides) ? slides : []).slice(0, 10).map((s) => mascarar(String(s?.titulo || "") + " " + String(s?.texto || ""))) };
  try {
    const r = await IA.gerarTexto({ sistema: SISTEMA_LEGENDA, texto: JSON.stringify(entrada), maxTokens: 700 });
    const j = JSON.parse((r.texto.match(/\{[\s\S]*\}/) || ["{}"])[0]);
    const leg = limpar(j.legenda, 2200);
    if (!leg) throw new Error("legenda vazia");
    const tags = (Array.isArray(j.hashtags) ? j.hashtags : String(j.hashtags || "").split(/\s+/))
      .map((h) => "#" + String(h).replace(/^#/, "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\w]/g, "")).filter((h) => h.length > 2).slice(0, 8);
    return { legenda: leg, hashtags: tags.length ? tags : auto.hashtags, modo: "ia", alertas: alertas(leg, tags.join(" ")) };
  } catch (e) {
    console.error("[posts] legenda por IA falhou:", e.message);
    return { ...auto, modo: "automatico", aviso: "A IA não respondeu; esta é a legenda automática.", alertas: alertas(auto.legenda) };
  }
}

/* ------------------------------ Vídeo: WebM → MP4 (quando o navegador não grava MP4) ------------------------------ */
let ffmpegOk = null;
function temFfmpeg() {
  if (ffmpegOk != null) return Promise.resolve(ffmpegOk);
  return new Promise((ok) => {
    const p = spawn(process.env.FFMPEG || "ffmpeg", ["-version"], { stdio: "ignore" });
    p.on("error", () => ok((ffmpegOk = false)));
    p.on("close", (c) => ok((ffmpegOk = c === 0)));
  });
}

async function converterVideo(buf) {
  if (!buf?.length) throw erro(422, "Vídeo vazio.");
  if (buf.slice(0, 4).toString("hex") !== "1a45dfa3") throw erro(415, "Envie o vídeo gravado pelo painel (WebM).");
  if (!(await temFfmpeg())) throw erro(501, "O servidor não tem o conversor de vídeo (ffmpeg). Baixe em WebM ou use o Chrome/Edge/Safari, que já gravam em MP4.");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "post-video-"));
  const ent = path.join(dir, "e.webm"); const sai = path.join(dir, "s.mp4");
  fs.writeFileSync(ent, buf);
  try {
    await new Promise((ok, falha) => {
      const p = spawn(process.env.FFMPEG || "ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-i", ent, "-c:v", "libx264", "-preset", "veryfast",
        "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-an", "-r", "30", sai], { stdio: ["ignore", "ignore", "pipe"] });
      let msg = ""; p.stderr.on("data", (d) => { msg += d; });
      const t = setTimeout(() => p.kill("SIGKILL"), 120000);
      p.on("error", falha);
      p.on("close", (c) => { clearTimeout(t); c === 0 ? ok() : falha(new Error(msg.slice(0, 300) || `ffmpeg ${c}`)); });
    });
    return fs.readFileSync(sai);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

module.exports = { FOTO_VEREADOR, MODELOS, FORMATOS, STATUS, SRC_OK, sanitizar, alertas, buscar, buscarOu404, paraApi, listar, criar, editar, excluir,
  adicionarImagem, arquivoImagem, aniversariantes, doAniversario, daDemanda, legenda, legendaAutomatica, temFfmpeg, converterVideo };
