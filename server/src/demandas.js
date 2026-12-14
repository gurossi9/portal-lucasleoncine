"use strict";
/** Regras de negócio: validação, protocolo, gravação e consultas de demandas. */
const fs = require("node:fs");
const path = require("node:path");
const config = require("./config");
const { db, transacao } = require("./db");
const { CATEGORIAS, STATUS, ETAPAS, ETAPA_DO_STATUS, PRIORIDADES, ORIGENS } = require("./catalogo");
const { ehCelular } = require("./telefone");
const { ErroHttp } = require("./http");
const { proximoNumero, anoBrasilia } = require("./numeracao");
const { modoDemonstracao } = require("./modo");

const DDDS = new Set("11 12 13 14 15 16 17 18 19 21 22 24 27 28 31 32 33 34 35 37 38 41 42 43 44 45 46 47 48 49 51 53 54 55 61 62 63 64 65 66 67 68 69 71 73 74 75 77 79 81 82 83 84 85 86 87 88 89 91 92 93 94 95 96 97 98 99".split(" "));

const limpar = (v, max) => String(v ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim().slice(0, max);

/** Normaliza WhatsApp para 55 + DDD + 9 dígitos. Retorna null se inválido. */
function normalizarWhatsapp(v) {
  let d = String(v || "").replace(/\D/g, "");
  if (d.length === 11) d = "55" + d;
  if (!/^55\d{11}$/.test(d)) return null;
  if (!DDDS.has(d.slice(2, 4)) || d[4] !== "9" || /^(\d)\1+$/.test(d.slice(5))) return null;
  return d;
}

/** Identifica o tipo real da imagem pelos primeiros bytes. */
function tipoImagem(buf) {
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return ".jpg";
  if (buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return ".png";
  if (buf.slice(0, 4).toString() === "RIFF" && buf.slice(8, 12).toString() === "WEBP") return ".webp";
  if (buf.slice(4, 8).toString() === "ftyp" && /hei|mif|avif/.test(buf.slice(8, 12).toString())) return ".heic";
  return null;
}

/** Valida os campos do formulário (espelha as regras do front-end). */
function validar(fd) {
  const erros = {};
  const d = {
    nome: limpar(fd.get("nome"), 120).replace(/\s+/g, " "),
    whatsapp: normalizarWhatsapp(fd.get("whatsapp")),
    email: limpar(fd.get("email"), 120).toLowerCase(),
    bairro: limpar(fd.get("bairro"), 80).replace(/\s+/g, " "),
    bairro_fora_lista: fd.get("bairro_fora_lista") === "1" ? 1 : 0,
    logradouro: limpar(fd.get("logradouro"), 200),
    categoria: limpar(fd.get("categoria"), 40),
    descricao: limpar(fd.get("descricao"), 1500),
    latitude: parseFloat(fd.get("latitude")),
    longitude: parseFloat(fd.get("longitude")),
  };
  if (d.nome.split(" ").length < 2 || d.nome.length < 5 || /\d/.test(d.nome)) erros.nome = "Informe nome e sobrenome.";
  if (!d.whatsapp) erros.whatsapp = "WhatsApp inválido.";
  if (d.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(d.email)) erros.email = "E-mail inválido.";
  if (d.bairro.length < 3) erros.bairro = "Informe o bairro.";
  if (d.logradouro.length < 5) erros.logradouro = "Informe a rua ou referência.";
  if (!CATEGORIAS[d.categoria]) erros.categoria = "Categoria inválida.";
  if (d.descricao.length < 20) erros.descricao = "Descreva o problema com pelo menos 20 caracteres.";
  if (fd.get("consentimento_lgpd") !== "1") erros.lgpd = "É necessário o consentimento LGPD.";
  // coordenadas só se estiverem perto de Americana/região (evita lixo)
  const coordOk = Number.isFinite(d.latitude) && Number.isFinite(d.longitude) && Math.abs(d.latitude + 22.74) < 1 && Math.abs(d.longitude + 47.33) < 1;
  if (!coordOk) { d.latitude = null; d.longitude = null; }
  if (!d.email) d.email = null;
  if (Object.keys(erros).length) {
    const e = new ErroHttp(422, Object.values(erros)[0]); e.campos = erros; throw e;
  }
  return d;
}

/** Lê e valida a foto ANTES de gerar protocolo (foto inválida não consome número). */
async function lerFoto(arquivo) {
  if (!arquivo || typeof arquivo === "string" || !arquivo.size) return null;
  if (arquivo.size > config.seguranca.fotoMaxMB * 1024 * 1024) throw new ErroHttp(413, `A foto deve ter até ${config.seguranca.fotoMaxMB} MB.`);
  const buf = Buffer.from(await arquivo.arrayBuffer());
  const ext = tipoImagem(buf);
  if (!ext) throw new ErroHttp(415, "A foto precisa ser JPG, PNG, WEBP ou HEIC.");
  return { buf, ext };
}

function salvarFoto(foto, protocolo) {
  if (!foto) return null;
  const { buf, ext } = foto;
  const rel = path.join("uploads", protocolo.split("-")[1], protocolo + ext);
  const abs = path.join(config.pastas.dados, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, buf, { mode: 0o640 });
  return rel;
}

/** Gera o próximo protocolo do ano: LL-2026-000001 (atômico). */
function proximoProtocolo() {
  const ano = anoBrasilia();
  return `${config.vereador.prefixoProtocolo}-${ano}-${String(proximoNumero("protocolo", ano)).padStart(6, "0")}`;
}

/** Tipo de demanda a partir da categoria do formulário (ou "Outros"). */
function tipoDaCategoria(categoria) {
  return db.prepare("SELECT * FROM tipos_demanda WHERE categoria = ? ORDER BY ativo DESC, id LIMIT 1").get(categoria)
    || db.prepare("SELECT * FROM tipos_demanda WHERE categoria = 'outros' ORDER BY id LIMIT 1").get();
}
/** Assunto escolhido no formulário: vale só se for um tipo ativo da mesma categoria; senão, o tipo padrão da categoria. */
function tipoDoFormulario(categoria, tipoId) {
  const t = /^\d+$/.test(String(tipoId || "")) ? db.prepare("SELECT * FROM tipos_demanda WHERE id = ? AND ativo = 1").get(Number(tipoId)) : null;
  return t && t.categoria === categoria ? t : tipoDaCategoria(categoria);
}

const enfileirar = (id, tipo, payload = null) =>
  db.prepare("INSERT INTO tarefas (demanda_id, tipo, payload) VALUES (?, ?, ?)").run(id, tipo, payload ? JSON.stringify(payload) : null);

/** Linha do tempo permanente. `etapa` = etapa da demanda no momento do registro. */
function registrar(demandaId, { tipo = "etapa", etapa, nota = null, usuario = null }) {
  db.prepare("INSERT INTO historico (demanda_id, status, nota, usuario, tipo, usuario_id) VALUES (?,?,?,?,?,?)")
    .run(demandaId, etapa, nota ? String(nota).slice(0, 600) : null, usuario?.login || usuario?.nome || (typeof usuario === "string" ? usuario : null), tipo, usuario?.id ?? null);
}

/** Cria a demanda pelo formulário público, grava a foto e enfileira as automações. */
async function criarDemanda(fd, ipHash) {
  const d = validar(fd);
  // anti-duplicidade: mesmo WhatsApp + categoria + logradouro em 10 minutos
  const dup = db.prepare(`SELECT protocolo FROM demandas WHERE whatsapp = ? AND categoria = ? AND logradouro = ?
                          AND criado_em > strftime('%Y-%m-%dT%H:%M:%fZ','now','-10 minutes')`).get(d.whatsapp, d.categoria, d.logradouro);
  if (dup) return { protocolo: dup.protocolo, duplicada: true };

  const arquivoFoto = await lerFoto(fd.get("foto"));
  let protocolo, foto = null;
  const id = transacao(() => {
    protocolo = proximoProtocolo();
    foto = salvarFoto(arquivoFoto, protocolo);
    const tipo = tipoDoFormulario(d.categoria, fd.get("tipo_id"));
    const municipeId = require("./municipes").doFormulario(d);
    const r = db.prepare(`INSERT INTO demandas (protocolo, nome, whatsapp, email, bairro, bairro_fora_lista, logradouro, categoria,
                           descricao, latitude, longitude, foto_arquivo, consentimento_em, ip_hash, demo,
                           titulo, municipe_id, tipo_id, orgao_id, origem, prioridade, etapa)
                          VALUES (?,?,?,?,?,?,?,?,?,?,?,?, strftime('%Y-%m-%dT%H:%M:%fZ','now'), ?, ?, ?,?,?,?, 'formulario', 'media', 'recebido')`)
      .run(protocolo, d.nome, d.whatsapp, d.email, d.bairro, d.bairro_fora_lista, d.logradouro, d.categoria,
           d.descricao, d.latitude, d.longitude, foto, ipHash ?? null, modoDemonstracao() ? 1 : 0,
           `${tipo?.nome || CATEGORIAS[d.categoria]?.nome} — ${d.logradouro}`.slice(0, 140), municipeId, tipo?.id ?? null, tipo?.orgao_id ?? null);
    const id = Number(r.lastInsertRowid);
    if (d.latitude != null) db.prepare("UPDATE demandas SET geo_origem = 'formulario' WHERE id = ?").run(id);
    registrar(id, { etapa: "recebido", nota: "Registrada pelo portal", usuario: "portal" });
    enfileirar(id, "documento");
    enfileirar(id, "gabinete", { evento: "demanda_criada" });
    enfileirar(id, "whatsapp", { modelo: "confirmacao" });
    if (d.email) enfileirar(id, "email", { modelo: "confirmacao" });
    if (config.email.copiaGabinete) enfileirar(id, "email_gabinete");
    return id;
  });
  require("./avisos").avisarQuemPode("demandas", "editar", { tipo: "formulario", titulo: `Novo pedido pelo formulário: ${protocolo}`,
    texto: `${CATEGORIAS[d.categoria]?.nome} — ${d.bairro}`, link: `#/demandas/${protocolo}`, chave: `formulario:${id}` });
  return { id, protocolo, duplicada: false };
}

function buscarPorId(id) { return db.prepare("SELECT * FROM demandas WHERE id = ?").get(Number(id)); }
function buscarPorProtocolo(p) { return db.prepare("SELECT * FROM demandas WHERE protocolo = ?").get(String(p).toUpperCase()); }

const dataValida = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v + "T12:00:00Z"));
const usuarioAtivo = (id) => db.prepare("SELECT id, nome, login FROM usuarios WHERE id = ? AND ativo = 1").get(Number(id));

/** Valida e normaliza os campos editáveis do painel (só os enviados). */
function camposDoPainel(c, { nova = false } = {}) {
  const d = {};
  const tem = (k) => c[k] !== undefined && c[k] !== null;
  if (tem("titulo") || nova) { d.titulo = limpar(c.titulo, 140); if (d.titulo.length < 4) throw new ErroHttp(422, "Informe um título (ex.: Buraco na Rua X)."); }
  if (tem("descricao") || nova) { d.descricao = limpar(c.descricao, 3000); if (d.descricao.length < 5) throw new ErroHttp(422, "Descreva a demanda."); }
  if (tem("tipo_id") || nova) {
    const t = db.prepare("SELECT * FROM tipos_demanda WHERE id = ?").get(Number(c.tipo_id));
    if (!t) throw new ErroHttp(422, "Escolha o tipo da demanda.");
    d.tipo_id = t.id; d.categoria = t.categoria;
    if (nova && !tem("orgao_id")) d.orgao_id = t.orgao_id;
  }
  if (tem("orgao_id")) { if (c.orgao_id === "" || c.orgao_id === 0) d.orgao_id = null; else { const o = db.prepare("SELECT id FROM orgaos WHERE id = ?").get(Number(c.orgao_id)); if (!o) throw new ErroHttp(422, "Órgão inválido."); d.orgao_id = o.id; } }
  if (tem("origem")) { if (!ORIGENS[c.origem]) throw new ErroHttp(422, "Origem inválida."); d.origem = c.origem; }
  if (tem("prioridade")) { if (!PRIORIDADES[c.prioridade]) throw new ErroHttp(422, "Prioridade inválida."); d.prioridade = c.prioridade; }
  if (tem("etapa")) { if (!ETAPAS[c.etapa]) throw new ErroHttp(422, "Etapa inválida."); d.etapa = c.etapa; }
  if (tem("responsavel_id")) { if (c.responsavel_id === "" || c.responsavel_id === 0) d.responsavel_id = null; else { const u = usuarioAtivo(c.responsavel_id); if (!u) throw new ErroHttp(422, "Responsável inválido."); d.responsavel_id = u.id; } }
  if (tem("prazo")) { if (c.prazo === "") d.prazo = null; else { if (!dataValida(c.prazo)) throw new ErroHttp(422, "Prazo inválido."); d.prazo = c.prazo; } }
  if (tem("logradouro") || nova) d.logradouro = limpar(c.logradouro, 200);
  if (tem("bairro") || nova) d.bairro = limpar(c.bairro, 80).replace(/\s+/g, " ");
  if (tem("numero_indicacao")) d.numero_indicacao = limpar(c.numero_indicacao, 30) || null;
  for (const k of ["latitude", "longitude"]) if (tem(k)) { const n = parseFloat(c[k]); d[k] = Number.isFinite(n) ? n : null; }
  return d;
}

/** Demanda registrada pela equipe (presencial, telefone, WhatsApp, reunião…). */
function criarDemandaPainel(c, usuario) {
  const d = camposDoPainel(c, { nova: true });
  const M = require("./municipes");
  let protocolo;
  const id = transacao(() => {
    let mun = null;
    if (c.municipe_id) { mun = M.buscar(c.municipe_id); if (!mun) throw new ErroHttp(422, "Munícipe não encontrado."); }
    else if (c.municipe_novo?.nome) {
      const dados = { ...c.municipe_novo, bairro: c.municipe_novo.bairro ?? d.bairro, endereco: c.municipe_novo.endereco ?? d.logradouro };
      const v = M.validar(dados);
      mun = M.duplicadoDe(v)?.municipe || M.criar(dados, usuario, { origem: ORIGENS[d.origem] ? d.origem : "presencial", forcar: true });
    }
    protocolo = proximoProtocolo();
    const r = db.prepare(`INSERT INTO demandas (protocolo, nome, whatsapp, email, bairro, logradouro, categoria, descricao, latitude, longitude,
                           consentimento_em, demo, titulo, municipe_id, tipo_id, orgao_id, origem, prioridade, etapa, responsavel_id, prazo, criado_por)
                          VALUES (?,?,?,?,?,?,?,?,?,?, strftime('%Y-%m-%dT%H:%M:%fZ','now'), ?,?,?,?,?,?,?, 'recebido', ?,?,?)`)
      .run(protocolo, mun?.nome || "Sem munícipe identificado", mun?.telefone || "", mun?.email || null, d.bairro || mun?.bairro || "Não informado",
           d.logradouro || mun?.endereco || "", d.categoria, d.descricao, d.latitude ?? null, d.longitude ?? null, modoDemonstracao() ? 1 : 0,
           d.titulo, mun?.id ?? null, d.tipo_id, d.orgao_id ?? null, d.origem || "presencial", d.prioridade || "media",
           d.responsavel_id ?? null, d.prazo ?? null, usuario.id);
    const id = Number(r.lastInsertRowid);
    if (d.latitude != null) db.prepare("UPDATE demandas SET geo_origem = 'manual' WHERE id = ?").run(id);
    registrar(id, { etapa: "recebido", nota: `Registrada no painel (${ORIGENS[d.origem || "presencial"]})`, usuario });
    for (const texto of Array.isArray(c.encaminhamentos) ? c.encaminhamentos.slice(0, 20) : [])
      if (limpar(texto, 200)) db.prepare("INSERT INTO demanda_encaminhamentos (demanda_id, texto) VALUES (?, ?)").run(id, limpar(texto, 200));
    enfileirar(id, "documento");
    enfileirar(id, "gabinete", { evento: "demanda_criada" });
    if (c.avisar_cidadao && ehCelular(mun?.telefone)) enfileirar(id, "whatsapp", { modelo: "confirmacao" });
    return id;
  });
  if (d.responsavel_id && d.responsavel_id !== usuario.id)
    require("./avisos").avisar(d.responsavel_id, { tipo: "atribuicao", titulo: `${usuario.nome} atribuiu a você a demanda ${protocolo}`, texto: d.titulo, link: `#/demandas/${protocolo}`, chave: `atribuicao:${id}:${d.responsavel_id}:${Date.now()}` });
  return buscarPorId(id);
}

const NOMES_CAMPOS = { titulo: "Título", descricao: "Descrição", tipo_id: "Tipo", orgao_id: "Órgão", origem: "Origem", prioridade: "Prioridade",
  responsavel_id: "Responsável", prazo: "Prazo", logradouro: "Endereço", bairro: "Bairro", numero_indicacao: "Nº da Indicação", latitude: "Ponto no mapa", longitude: "Ponto no mapa" };

function nomeDe(campo, valor) {
  if (valor === null || valor === undefined || valor === "") return "—";
  if (campo === "tipo_id") return db.prepare("SELECT nome FROM tipos_demanda WHERE id = ?").get(valor)?.nome ?? valor;
  if (campo === "orgao_id") return db.prepare("SELECT nome FROM orgaos WHERE id = ?").get(valor)?.nome ?? valor;
  if (campo === "responsavel_id") return db.prepare("SELECT nome FROM usuarios WHERE id = ?").get(valor)?.nome ?? valor;
  if (campo === "prioridade") return PRIORIDADES[valor]?.nome ?? valor;
  if (campo === "origem") return ORIGENS[valor] ?? valor;
  if (campo === "prazo") return valor.split("-").reverse().join("/");
  return String(valor).slice(0, 80);
}

/**
 * Edita a demanda: cada mudança vai para o histórico; mudar a etapa atualiza o status antigo,
 * dispara os avisos automáticos ao cidadão (se ligados) e o webhook do gabinete, como antes.
 */
function editarDemanda(id, c, usuario) {
  const atual = buscarPorId(id);
  if (!atual) throw new ErroHttp(404, "Demanda não encontrada.");
  const d = camposDoPainel(c);
  const nota = limpar(c.nota, 500) || null;
  const mudou = Object.keys(d).filter((k) => d[k] !== atual[k] && !(k === "categoria"));
  if (!mudou.length && !nota) return { antes: atual, depois: atual, mudancas: [] };
  const etapaNova = mudou.includes("etapa") ? d.etapa : null;
  transacao(() => {
    const sets = { ...d };
    // fase 7: origem do ponto no mapa; endereço mudou e o ponto era aproximado → localizar de novo
    if (d.latitude !== undefined && mudou.includes("latitude")) sets.geo_origem = d.latitude != null ? "manual" : null;
    else if (mudou.includes("logradouro") && atual.geo_origem === "geocodificado") Object.assign(sets, { latitude: null, longitude: null, geo_origem: null });
    if (etapaNova) {
      sets.status = ETAPAS[etapaNova].status;
      sets.resolvido_em = ETAPAS[etapaNova].aberta ? null : new Date().toISOString();
    }
    const cols = Object.keys(sets);
    if (cols.length) db.prepare(`UPDATE demandas SET ${cols.map((k) => `${k} = ?`).join(", ")}, atualizado_em = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`)
      .run(...cols.map((k) => sets[k]), atual.id);
    const etapa = etapaNova || atual.etapa;
    if (etapaNova) registrar(atual.id, { tipo: "etapa", etapa, nota, usuario });
    const outros = mudou.filter((k) => k !== "etapa" && k !== "longitude");
    if (outros.length) registrar(atual.id, { tipo: "edicao", etapa, usuario,
      nota: outros.map((k) => `${NOMES_CAMPOS[k] || k}: ${nomeDe(k, atual[k])} → ${nomeDe(k, d[k])}`).join("; ") });
    if (!etapaNova && nota) registrar(atual.id, { tipo: "nota", etapa, nota, usuario });

    if (etapaNova) {
      enfileirar(atual.id, "gabinete", { evento: "status_atualizado" });
      const status = ETAPAS[etapaNova].status;
      if (config.whatsapp.notificarMudancaStatus && STATUS[status].aviso && atual.whatsapp) {
        enfileirar(atual.id, "whatsapp", { modelo: "status", status });
        if (atual.email) enfileirar(atual.id, "email", { modelo: "status", status });
      }
    }
    const regerar = ["tipo_id", "logradouro", "bairro", "descricao", "numero_indicacao"].some((k) => mudou.includes(k)) || etapaNova === "encaminhado";
    if (regerar) enfileirar(atual.id, "documento");
  });
  const depois = buscarPorId(atual.id);
  const A = require("./avisos");
  if (mudou.includes("responsavel_id") && depois.responsavel_id && depois.responsavel_id !== usuario.id)
    A.avisar(depois.responsavel_id, { tipo: "atribuicao", titulo: `${usuario.nome} atribuiu a você a demanda ${depois.protocolo}`, texto: depois.titulo, link: `#/demandas/${depois.protocolo}`, chave: `atribuicao:${depois.id}:${depois.responsavel_id}:${Date.now()}` });
  else if (etapaNova && depois.responsavel_id && depois.responsavel_id !== usuario.id)
    A.avisar(depois.responsavel_id, { tipo: "etapa", titulo: `${depois.protocolo} passou para ${ETAPAS[etapaNova].nome}`, texto: depois.titulo, link: `#/demandas/${depois.protocolo}`, chave: `etapa:${depois.id}:${etapaNova}:${Date.now()}` });
  return { antes: atual, depois, mudancas: mudou };
}

/** Compatibilidade com a versão 1.1: { status, nota, numero_indicacao } com os códigos antigos. */
function mudarStatus(id, { status, nota, numero_indicacao }, usuario) {
  if (!STATUS[status]) throw new ErroHttp(422, "Status inválido.");
  return editarDemanda(id, { etapa: ETAPA_DO_STATUS[status], nota, ...(numero_indicacao ? { numero_indicacao } : {}) }, usuario).depois;
}

/* ------------------------------ Fotos (antes e depois) ------------------------------ */
async function adicionarFoto(id, arquivo, momento, usuario) {
  const d = buscarPorId(id);
  if (!d) throw new ErroHttp(404, "Demanda não encontrada.");
  if (db.prepare("SELECT COUNT(*) n FROM demanda_fotos WHERE demanda_id = ?").get(d.id).n >= 20) throw new ErroHttp(422, "Limite de 20 fotos por demanda.");
  const foto = await lerFoto(arquivo);
  if (!foto) throw new ErroHttp(422, "Escolha uma foto.");
  const quando = momento === "depois" ? "depois" : "antes";
  const rel = path.join("uploads", d.protocolo.split("-")[1], `${d.protocolo}-${quando}-${Date.now().toString(36)}${foto.ext}`);
  fs.mkdirSync(path.dirname(path.join(config.pastas.dados, rel)), { recursive: true });
  fs.writeFileSync(path.join(config.pastas.dados, rel), foto.buf, { mode: 0o640 });
  const fotoId = Number(db.prepare("INSERT INTO demanda_fotos (demanda_id, arquivo, momento, criado_por) VALUES (?,?,?,?)").run(d.id, rel, quando, usuario.id).lastInsertRowid);
  registrar(d.id, { tipo: "foto", etapa: d.etapa, nota: `Foto (${quando}) adicionada`, usuario });
  return fotoId;
}

function fotos(demanda) {
  const lista = db.prepare("SELECT id, momento, legenda, criado_em FROM demanda_fotos WHERE demanda_id = ? ORDER BY id").all(demanda.id).map((f) => ({ ...f }));
  if (demanda.foto_arquivo) lista.unshift({ id: "cidadao", momento: "antes", legenda: "Enviada pelo munícipe", criado_em: demanda.criado_em });
  return lista;
}

function removerFoto(id, fotoId, usuario) {
  const d = buscarPorId(id);
  const f = d && db.prepare("SELECT * FROM demanda_fotos WHERE id = ? AND demanda_id = ?").get(Number(fotoId), d.id);
  if (!f) throw new ErroHttp(404, "Foto não encontrada.");
  db.prepare("DELETE FROM demanda_fotos WHERE id = ?").run(f.id);
  fs.rmSync(path.join(config.pastas.dados, f.arquivo), { force: true });
  registrar(d.id, { tipo: "foto", etapa: d.etapa, nota: `Foto (${f.momento}) removida`, usuario });
}

/* ------------------------------ Encaminhamentos (checklist) ------------------------------ */
const encaminhamentos = (demandaId) => db.prepare(`SELECT e.id, e.texto, e.feito, e.feito_em, u.nome feito_por_nome FROM demanda_encaminhamentos e
  LEFT JOIN usuarios u ON u.id = e.feito_por WHERE e.demanda_id = ? ORDER BY e.ordem, e.id`).all(demandaId).map((x) => ({ ...x, feito: !!x.feito }));

function adicionarEncaminhamento(id, texto, usuario) {
  const d = buscarPorId(id); if (!d) throw new ErroHttp(404, "Demanda não encontrada.");
  const t = limpar(texto, 200); if (t.length < 3) throw new ErroHttp(422, "Descreva o passo.");
  const ordem = db.prepare("SELECT COALESCE(MAX(ordem), 0) + 1 o FROM demanda_encaminhamentos WHERE demanda_id = ?").get(d.id).o;
  db.prepare("INSERT INTO demanda_encaminhamentos (demanda_id, texto, ordem) VALUES (?,?,?)").run(d.id, t, ordem);
  registrar(d.id, { tipo: "encaminhamento", etapa: d.etapa, nota: `Passo adicionado: ${t}`, usuario });
  return encaminhamentos(d.id);
}

function marcarEncaminhamento(id, encId, feito, usuario) {
  const d = buscarPorId(id);
  const e = d && db.prepare("SELECT * FROM demanda_encaminhamentos WHERE id = ? AND demanda_id = ?").get(Number(encId), d.id);
  if (!e) throw new ErroHttp(404, "Passo não encontrado.");
  if (!!e.feito === !!feito) return encaminhamentos(d.id);
  db.prepare("UPDATE demanda_encaminhamentos SET feito = ?, feito_em = ?, feito_por = ? WHERE id = ?")
    .run(feito ? 1 : 0, feito ? new Date().toISOString() : null, feito ? usuario.id : null, e.id);
  registrar(d.id, { tipo: "encaminhamento", etapa: d.etapa, nota: `${feito ? "Concluído" : "Reaberto"}: ${e.texto}`, usuario });
  return encaminhamentos(d.id);
}

function removerEncaminhamento(id, encId, usuario) {
  const d = buscarPorId(id);
  const e = d && db.prepare("SELECT * FROM demanda_encaminhamentos WHERE id = ? AND demanda_id = ?").get(Number(encId), d.id);
  if (!e) throw new ErroHttp(404, "Passo não encontrado.");
  db.prepare("DELETE FROM demanda_encaminhamentos WHERE id = ?").run(e.id);
  registrar(d.id, { tipo: "encaminhamento", etapa: d.etapa, nota: `Passo removido: ${e.texto}`, usuario });
  return encaminhamentos(d.id);
}

/* ------------------------------ Mensagem ao cidadão ------------------------------ */
function prepararMensagem(id, { modelo, texto }, usuario) {
  const d = buscarPorId(id); if (!d) throw new ErroHttp(404, "Demanda não encontrada.");
  const { CanalMensagem } = require("./canal-mensagem");
  const corpo = limpar(texto, 1500) || require("./modelos-mensagem").montar(modelo || d.etapa, d);
  const envio = CanalMensagem.preparar(d.whatsapp, corpo);
  db.prepare("INSERT INTO demanda_mensagens (demanda_id, canal, modelo, texto, enviado_por) VALUES (?,?,?,?,?)").run(d.id, CanalMensagem.nome, modelo || null, corpo, usuario.id);
  registrar(d.id, { tipo: "mensagem", etapa: d.etapa, nota: `Aviso pelo WhatsApp: "${corpo.slice(0, 160)}${corpo.length > 160 ? "…" : ""}"`, usuario });
  return { ...envio, texto: corpo };
}

/** Converte linha do banco em objeto para a API. `completo` inclui dados pessoais (só no painel). */
function paraApi(d, completo = false) {
  const etapa = d.etapa || ETAPA_DO_STATUS[d.status] || "recebido";
  const hoje = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const base = {
    id: d.id, protocolo: d.protocolo, criado_em: d.criado_em, atualizado_em: d.atualizado_em,
    bairro: d.bairro, bairro_fora_lista: !!d.bairro_fora_lista, logradouro: d.logradouro,
    categoria: d.categoria, categoria_nome: CATEGORIAS[d.categoria]?.nome || d.categoria,
    status: d.status, status_nome: STATUS[d.status]?.nome || d.status, numero_indicacao: d.numero_indicacao,
    etapa, etapa_nome: ETAPAS[etapa]?.nome || etapa,
    tem_foto: !!d.foto_arquivo, tem_docx: !!d.documento_docx, tem_pdf: !!d.documento_pdf,
  };
  if (!completo) return base;
  return { ...base, nome: d.nome, whatsapp: d.whatsapp, email: d.email, descricao: d.descricao, latitude: d.latitude,
           longitude: d.longitude, id_externo: d.id_externo, texto_indicacao: d.texto_indicacao ? JSON.parse(d.texto_indicacao) : null,
           titulo: d.titulo, municipe_id: d.municipe_id, tipo_id: d.tipo_id, tipo_nome: d.tipo_nome, orgao_id: d.orgao_id, orgao_nome: d.orgao_nome,
           origem: d.origem, origem_nome: ORIGENS[d.origem] || d.origem, prioridade: d.prioridade, prioridade_nome: PRIORIDADES[d.prioridade]?.nome,
           responsavel_id: d.responsavel_id, responsavel_nome: d.responsavel_nome, prazo: d.prazo, resolvido_em: d.resolvido_em,
           atrasada: !!(d.prazo && d.prazo < hoje && ETAPAS[etapa]?.aberta), criado_por_nome: d.criado_por_nome, demo: !!d.demo };
}

/** Demanda com os nomes de tipo, órgão, responsável e autor (para o painel). */
function comNomes(id) {
  return db.prepare(`SELECT d.*, t.nome tipo_nome, o.nome orgao_nome, r.nome responsavel_nome, c.nome criado_por_nome FROM demandas d
    LEFT JOIN tipos_demanda t ON t.id = d.tipo_id LEFT JOIN orgaos o ON o.id = d.orgao_id
    LEFT JOIN usuarios r ON r.id = d.responsavel_id LEFT JOIN usuarios c ON c.id = d.criado_por WHERE d.id = ?`).get(Number(id));
}

module.exports = { criarDemanda, criarDemandaPainel, editarDemanda, proximoProtocolo, validar, normalizarWhatsapp, tipoImagem, lerFoto,
  buscarPorId, buscarPorProtocolo, comNomes, mudarStatus, registrar, paraApi, limpar,
  adicionarFoto, fotos, removerFoto, encaminhamentos, adicionarEncaminhamento, marcarEncaminhamento, removerEncaminhamento, prepararMensagem };
