"use strict";
/**
 * Fase 9: Na Câmara — proposições de autoria do vereador, situação oficial e presença em sessões.
 *
 * A origem dos dados é um adaptador FonteDadosCamara (hoje `fonte-siscam.js`, o sistema da Câmara de Americana) com
 *   perfil() · proposicoes({ano}) · idsDocumentos(tipos) · sessoes({ano}) · presenca(sessao)
 * Trocar de sistema = escrever outra fonte com a mesma interface. Sem fonte automática (CAMARA_FONTE=manual),
 * a importação é por CSV (o próprio CSV exportado do site da Câmara serve).
 *
 * Importação: automática uma vez por dia (o Render gratuito dorme e apaga o disco; por isso ela também roda ao
 * ligar o serviço) e pelo botão "Atualizar agora". Mudança de situação vira histórico (feed do Painel) e aviso.
 */
const { db, transacao } = require("../db");
const config = require("../config");
const C = require("../configuracoes");
const { lerPlanilha } = require("../planilha");

const SITUACOES = {
  protocolado: { nome: "Protocolado" },
  tramitacao: { nome: "Em tramitação" },
  pauta: { nome: "Em pauta" },
  aprovado: { nome: "Aprovado" },
  encaminhado: { nome: "Encaminhado ao Executivo" },
  rejeitado: { nome: "Rejeitado" },
  arquivado: { nome: "Arquivado" },
  retirado: { nome: "Retirado" },
};
const erro = (status, msg) => Object.assign(new Error(msg), { status });
const semAcento = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/\s+/g, " ").trim();
const agoraIso = () => new Date().toISOString();
const hojeSP = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
const anoAtual = () => Number(hojeSP().slice(0, 4));

/** Texto oficial da situação → categoria. A ordem importa ("Veto acatado" é derrota; "Retirado" vem antes de "Aprovado"). */
function categoria(texto) {
  const t = semAcento(texto);
  if (!t) return "tramitacao";
  if (/RETIRAD/.test(t)) return "retirado";
  if (/ARQUIVAD|PREJUDICAD/.test(t)) return "arquivado";
  if (/REJEITAD|VETO (TOTAL )?MANTIDO|VETO .*ACATADO|ACATADO PARECER (DE )?INCONSTITUCIONALIDADE|ACATADO PARECER CONTRARIO|NAO APROVAD/.test(t)) return "rejeitado";
  if (/APROVAD|PROMULGAD|SANCIONAD|TRANSFORMAD[OA] EM LEI|VETO DERRUBADO|DERRUBAD[OA] O VETO/.test(t)) return "aprovado";
  if (/ENCAMINHAD/.test(t)) return "encaminhado";
  if (/PAUTA|ORDEM DO DIA/.test(t)) return "pauta";
  if (/AGUARDANDO ASSINATURA|PROTOCOLAD/.test(t)) return "protocolado";
  return "tramitacao";
}
const chaveDe = (tipo, numero, ano) => `${semAcento(tipo).toLowerCase()}|${Number(numero)}|${Number(ano)}`;
const rotulo = (p) => `${p.tipo} nº ${p.numero}/${p.ano}`;

/** Fonte automática configurada (ou null = só CSV). */
function fonte() {
  if (config.camara.fonte === "siscam") return require("./fonte-siscam");
  return null;
}

/* ------------------------------ Gravação ------------------------------ */
// tipo da Câmara → tipo do módulo Documentos (para ligar a proposição ao documento feito no gabinete)
const TIPO_DOC = { INDICACAO: "indicacao", REQUERIMENTO: "requerimento", MOCAO: "mocao", "PROJETO DE LEI": "projeto_lei" };
function documentoLigado(p) {
  const tipo = TIPO_DOC[semAcento(p.tipo)];
  if (!tipo) return null;
  // só pelo número que a Câmara deu (campo "Número na Câmara" do documento): a numeração interna pode não coincidir
  return db.prepare(`SELECT id FROM documentos WHERE tipo = ? AND numero_camara IS NOT NULL AND (
      replace(numero_camara, ' ', '') = ? OR (replace(numero_camara, ' ', '') = ? AND ano = ?))`).get(tipo, `${p.numero}/${p.ano}`, String(p.numero), p.ano)?.id ?? null;
}

/**
 * Grava/atualiza proposições. Mudança no texto da situação → histórico (+ aviso, se mudar a categoria).
 * Devolve { novas, atualizadas, mudancas: [{ id, rotulo, de, para }] }.
 */
function gravarProposicoes(lista, { fonte: nomeFonte }) {
  const nome = semAcento(config.camara.nomeParlamentar);
  const r = { novas: 0, atualizadas: 0, mudancas: [] };
  const busca = db.prepare("SELECT * FROM proposicoes_camara WHERE chave = ?");
  const ins = db.prepare(`INSERT INTO proposicoes_camara (chave, tipo, numero, ano, data, ementa, autoria, autor_principal, situacao_texto, situacao,
      situacao_desde, protocolo, fonte, fonte_id, url, documento_id) VALUES (:chave, :tipo, :numero, :ano, :data, :ementa, :autoria, :autor_principal,
      :situacao_texto, :situacao, :situacao_desde, :protocolo, :fonte, :fonte_id, :url, :documento_id)`);
  const hist = db.prepare("INSERT INTO proposicoes_camara_historico (proposicao_id, situacao_texto, situacao, anterior) VALUES (?,?,?,?)");
  transacao(() => {
    for (const p of lista) {
      const chave = chaveDe(p.tipo, p.numero, p.ano);
      const sit = categoria(p.situacao_texto);
      const autorPrincipal = p.autoria ? (semAcento(p.autoria).split(/\s*,\s*/)[0] === nome ? 1 : 0) : 1;
      const atual = busca.get(chave);
      if (!atual) {
        ins.run({ chave, tipo: p.tipo.slice(0, 80), numero: p.numero, ano: p.ano, data: p.data || null, ementa: (p.ementa || "").slice(0, 2000) || null,
          autoria: (p.autoria || "").slice(0, 500) || null, autor_principal: autorPrincipal, situacao_texto: (p.situacao_texto || "").slice(0, 200) || null,
          situacao: sit, situacao_desde: p.data || hojeSP(), protocolo: p.protocolo || null, fonte: nomeFonte, fonte_id: p.fonte_id || null,
          url: p.url || null, documento_id: documentoLigado(p) });
        r.novas++;
        continue;
      }
      const sets = {};
      if ((p.situacao_texto || null) && p.situacao_texto !== atual.situacao_texto) {
        Object.assign(sets, { situacao_texto: p.situacao_texto.slice(0, 200), situacao: sit, situacao_desde: agoraIso() });
        hist.run(atual.id, p.situacao_texto, sit, atual.situacao_texto);
        r.mudancas.push({ id: atual.id, rotulo: rotulo(atual), ementa: atual.ementa, de: atual.situacao, para: sit, texto: p.situacao_texto });
      }
      for (const k of ["ementa", "autoria", "protocolo", "data"]) if (p[k] && p[k] !== atual[k]) sets[k] = String(p[k]).slice(0, k === "ementa" ? 2000 : 500);
      if (p.autoria && autorPrincipal !== atual.autor_principal) sets.autor_principal = autorPrincipal;
      if (!atual.documento_id) { const d = documentoLigado(p); if (d) sets.documento_id = d; }
      if (Object.keys(sets).length) {
        db.prepare(`UPDATE proposicoes_camara SET ${Object.keys(sets).map((k) => `${k} = :${k}`).join(", ")}, atualizado_em = :agora WHERE id = :id`)
          .run({ ...sets, agora: agoraIso(), id: atual.id });
        r.atualizadas++;
      }
    }
  });
  return r;
}

function gravarPresencas(lista, { fonte: nomeFonte }) {
  let n = 0;
  const up = db.prepare(`INSERT INTO presencas_camara (chave, sessao, tipo, data, hora, presente, justificada, fonte, url)
    VALUES (:chave, :sessao, :tipo, :data, :hora, :presente, :justificada, :fonte, :url)
    ON CONFLICT(chave) DO UPDATE SET sessao = excluded.sessao, tipo = excluded.tipo, data = excluded.data, hora = excluded.hora,
      presente = excluded.presente, justificada = excluded.justificada, url = COALESCE(excluded.url, url), importado_em = strftime('%Y-%m-%dT%H:%M:%fZ','now')`);
  transacao(() => {
    for (const s of lista) {
      up.run({ chave: String(s.chave).slice(0, 120), sessao: String(s.sessao).slice(0, 200), tipo: s.tipo || null, data: s.data, hora: s.hora || null,
        presente: s.presente == null ? null : s.presente ? 1 : 0, justificada: s.justificada ? 1 : 0, fonte: nomeFonte, url: s.url || null });
      n++;
    }
  });
  return n;
}

/** Mudança de categoria → aviso no sino para quem vê o módulo. */
function avisarMudancas(mudancas) {
  const A = require("../avisos");
  for (const m of mudancas.filter((x) => x.de !== x.para).slice(0, 20)) {
    A.avisarQuemPode("camara", "ver", { tipo: "camara", titulo: `${m.rotulo}: ${SITUACOES[m.para].nome}`, texto: m.ementa ? m.ementa.slice(0, 140) : m.texto,
      link: "#/camara", chave: `camara-${m.id}-${m.para}` });
  }
}

/* ------------------------------ Importação ------------------------------ */
let emAndamento = null;

/** Importa da fonte automática. anos: padrão = desde CAMARA_ANO_INICIAL na 1ª vez; depois, ano atual e anterior. */
async function importar({ origem = "manual", usuario = null, anos } = {}) {
  const F = fonte();
  if (!F) throw erro(409, "Importação automática desligada (CAMARA_FONTE=manual). Use a importação por CSV.");
  if (emAndamento) throw erro(409, "Já há uma atualização em andamento. Aguarde alguns minutos.");
  const reg = Number(db.prepare("INSERT INTO camara_importacoes (fonte, origem, usuario_id) VALUES (?,?,?)").run(F.nome, origem, usuario?.id ?? null).lastInsertRowid);
  const resumo = { anos: [], novas: 0, atualizadas: 0, mudancas: 0, sessoes: 0, perfil: false, links: 0, avisos: [] };
  emAndamento = (async () => {
    let ok = false, falha = null;
    try {
      const primeira = !db.prepare("SELECT 1 FROM proposicoes_camara WHERE fonte = ? LIMIT 1").get(F.nome);
      const inicio = Math.min(config.camara.anoInicial, anoAtual());
      const lista = anos || (primeira ? Array.from({ length: anoAtual() - inicio + 1 }, (_, i) => inicio + i) : [Math.max(inicio, anoAtual() - 1), anoAtual()]);
      resumo.anos = [...new Set(lista)];
      try { C.gravar("camara_perfil", { ...(await F.perfil()), atualizado_em: agoraIso() }); resumo.perfil = true; }
      catch (e) { resumo.avisos.push(`Perfil: ${e.message}`); }
      const mudancas = [];
      for (const ano of resumo.anos) {
        const r = gravarProposicoes(await F.proposicoes({ ano }), { fonte: F.nome });
        resumo.novas += r.novas; resumo.atualizadas += r.atualizadas; mudancas.push(...r.mudancas);
      }
      resumo.mudancas = mudancas.length;
      ok = true; // proposições são o essencial; o resto, se falhar, fica como aviso
      if (!primeira) avisarMudancas(mudancas);
      // links diretos para a página de cada documento na Câmara
      try {
        const semId = db.prepare("SELECT DISTINCT tipo FROM proposicoes_camara WHERE fonte = ? AND fonte_id IS NULL").all(F.nome).map((x) => x.tipo);
        if (semId.length && F.idsDocumentos) {
          const ids = await F.idsDocumentos(semId);
          const up = db.prepare("UPDATE proposicoes_camara SET fonte_id = ?, url = ? WHERE id = ?");
          transacao(() => {
            for (const p of db.prepare("SELECT id, tipo, numero, ano FROM proposicoes_camara WHERE fonte = ? AND fonte_id IS NULL").all(F.nome)) {
              const id = ids.get(`${semAcento(p.tipo)}|${p.numero}|${p.ano}`);
              if (id) { up.run(id, F.urlDocumento(id), p.id); resumo.links++; }
            }
          });
        }
      } catch (e) { resumo.avisos.push(`Links dos documentos: ${e.message}`); }
      // presença: só sessões já realizadas; chamada já lida não é baixada de novo
      try {
        const hoje = hojeSP(), limiteReler = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
        const ja = db.prepare("SELECT presente, data FROM presencas_camara WHERE chave = ?");
        for (const ano of resumo.anos) {
          const lote = [];
          for (const s of await F.sessoes({ ano })) {
            if (s.data > hoje) continue;
            const salvo = ja.get(`${F.nome}:${s.id}`);
            if (salvo && (salvo.presente != null || salvo.data < limiteReler)) continue;
            const p = await F.presenca(s);
            lote.push({ chave: `${F.nome}:${s.id}`, sessao: s.sessao, tipo: s.tipo, data: s.data, hora: s.hora, url: s.url, presente: p?.presente ?? null, justificada: p?.justificada });
          }
          resumo.sessoes += gravarPresencas(lote, { fonte: F.nome });
        }
      } catch (e) { resumo.avisos.push(`Presença: ${e.message}`); }
    } catch (e) { falha = e.message; console.error("[câmara] importação falhou:", e.message); }
    db.prepare("UPDATE camara_importacoes SET concluido_em = ?, ok = ?, resumo = ?, erro = ? WHERE id = ?").run(agoraIso(), ok ? 1 : 0, JSON.stringify(resumo), falha, reg);
    if (ok) console.log(`[câmara] importação ${origem}: ${resumo.novas} novas, ${resumo.mudancas} mudanças de situação, ${resumo.sessoes} sessões${resumo.avisos.length ? " · " + resumo.avisos.join(" · ") : ""}`);
    return { ok, resumo, erro: falha };
  })();
  try { return await emAndamento; } finally { emAndamento = null; }
}

/** Importação manual por CSV: proposições (formato da exportação da Câmara) ou presenças (Data;Sessão;Presente). */
function importarCsv(buf, nomeArquivo, usuario) {
  const linhas = lerPlanilha(buf, nomeArquivo);
  if (linhas.length < 2) throw erro(422, "A planilha está vazia.");
  const cab = linhas[0].map(semAcento);
  const col = (...nomes) => cab.findIndex((c) => nomes.includes(c));
  const dataIso = (v) => { const s = String(v || "").trim(); const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s); return m ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null; };
  const corpo = linhas.slice(1);
  let resumo;
  const iTipo = col("DOCUMENTO", "TIPO"), iNum = col("NUMERO", "Nº", "N"), iAno = col("ANO");
  const iSessao = col("SESSAO"), iPres = col("PRESENTE", "PRESENCA", "SITUACAO");
  if (iTipo >= 0 && iNum >= 0 && iAno >= 0) {
    const i = { data: col("DATA"), ementa: col("EMENTA", "ASSUNTO"), autoria: col("AUTORIA", "AUTOR"), sit: col("SITUACAO"), prot: col("PROTOCOLO") };
    const lista = corpo.map((l) => ({ tipo: String(l[iTipo] || "").trim(), numero: Number(String(l[iNum]).replace(/\D/g, "")), ano: Number(l[iAno]),
      data: i.data >= 0 ? dataIso(l[i.data]) : null, ementa: i.ementa >= 0 ? String(l[i.ementa] || "").trim() : null,
      autoria: i.autoria >= 0 ? String(l[i.autoria] || "").trim() : null, situacao_texto: i.sit >= 0 ? String(l[i.sit] || "").trim() : null,
      protocolo: i.prot >= 0 ? String(l[i.prot] || "").trim() || null : null })).filter((p) => p.tipo && p.numero > 0 && p.ano > 1990);
    if (!lista.length) throw erro(422, "Nenhuma proposição válida (precisa de Documento/Tipo, Número e Ano).");
    const r = gravarProposicoes(lista, { fonte: "csv" });
    avisarMudancas(r.mudancas);
    resumo = { tipo: "proposicoes", linhas: lista.length, novas: r.novas, atualizadas: r.atualizadas, mudancas: r.mudancas.length };
  } else if (iSessao >= 0 && iPres >= 0 && col("DATA") >= 0) {
    const iData = col("DATA"), iTipoS = col("TIPO");
    const lista = corpo.map((l) => {
      const v = semAcento(l[iPres]);
      const data = dataIso(l[iData]);
      return { chave: `csv:${data}|${semAcento(l[iSessao]).toLowerCase()}`, sessao: String(l[iSessao] || "").trim(), tipo: iTipoS >= 0 ? String(l[iTipoS] || "").trim() || null : null, data,
        presente: /^(SIM|S|PRESENTE|1|X)$/.test(v) ? 1 : /^(NAO|N|AUSENTE|0|FALTA|JUSTIFICADA|JUSTIFICADO)/.test(v) ? 0 : null, justificada: /JUSTIFICAD/.test(v) ? 1 : 0 };
    }).filter((s) => s.data && s.sessao);
    if (!lista.length) throw erro(422, "Nenhuma sessão válida (precisa de Data, Sessão e Presente).");
    resumo = { tipo: "presencas", linhas: lista.length, sessoes: gravarPresencas(lista, { fonte: "csv" }) };
  } else {
    throw erro(422, "Formato não reconhecido. Proposições: colunas Documento (ou Tipo), Número, Ano, Data, Ementa, Situação. Presenças: Data, Sessão, Presente (Sim/Não).");
  }
  db.prepare("INSERT INTO camara_importacoes (fonte, origem, concluido_em, ok, resumo, usuario_id) VALUES ('csv','csv',?,1,?,?)").run(agoraIso(), JSON.stringify(resumo), usuario?.id ?? null);
  return resumo;
}

/* ------------------------------ Leitura ------------------------------ */
function paraApi(p) {
  const F = fonte();
  const doc = p.documento_id ? db.prepare("SELECT id, tipo, numero, ano, status FROM documentos WHERE id = ?").get(p.documento_id) : null;
  return {
    id: p.id, tipo: p.tipo, numero: p.numero, ano: p.ano, rotulo: rotulo(p), data: p.data, ementa: p.ementa, autoria: p.autoria,
    autor_principal: !!p.autor_principal, situacao: p.situacao, situacao_nome: SITUACOES[p.situacao]?.nome || p.situacao,
    situacao_texto: p.situacao_texto, situacao_desde: p.situacao_desde, protocolo: p.protocolo,
    url: p.url || (F && p.fonte === F.nome && F.urlPesquisa ? F.urlPesquisa(p) : null),
    documento: doc ? { id: doc.id, rotulo: require("../documentos/documentos").rotulo(doc) } : null,
  };
}

function filtros(q = {}) {
  const onde = [], args = [];
  if (/^\d{4}$/.test(q.ano || "")) { onde.push("p.ano = ?"); args.push(Number(q.ano)); }
  if (q.tipo) { onde.push("p.tipo = ?"); args.push(String(q.tipo)); }
  if (q.situacao && SITUACOES[q.situacao]) { onde.push("p.situacao = ?"); args.push(q.situacao); }
  if (q.autoria === "principal") onde.push("p.autor_principal = 1");
  if (q.autoria === "coautoria") onde.push("p.autor_principal = 0");
  if (q.busca) {
    const b = String(q.busca).trim().slice(0, 80);
    const m = /^(\d{1,6})(?:\/(\d{4}))?$/.exec(b);
    if (m) { onde.push(m[2] ? "(p.numero = ? AND p.ano = ?)" : "p.numero = ?"); args.push(Number(m[1]), ...(m[2] ? [Number(m[2])] : [])); }
    else { onde.push("(p.ementa LIKE ? OR p.situacao_texto LIKE ? OR p.protocolo LIKE ?)"); args.push(`%${b}%`, `%${b}%`, `%${b}%`); }
  }
  return { sql: onde.length ? "WHERE " + onde.join(" AND ") : "", args };
}

function listar(q = {}) {
  const f = filtros(q);
  const limite = Math.min(Math.max(Number(q.limite) || 50, 1), 200);
  const pagina = Math.max(Number(q.pagina) || 1, 1);
  const total = db.prepare(`SELECT COUNT(*) n FROM proposicoes_camara p ${f.sql}`).get(...f.args).n;
  const itens = db.prepare(`SELECT p.* FROM proposicoes_camara p ${f.sql} ORDER BY p.data DESC, p.numero DESC LIMIT ? OFFSET ?`)
    .all(...f.args, limite, (pagina - 1) * limite).map(paraApi);
  const contagem = Object.fromEntries(db.prepare(`SELECT p.situacao, COUNT(*) n FROM proposicoes_camara p ${filtros({ ...q, situacao: null }).sql} GROUP BY p.situacao`)
    .all(...filtros({ ...q, situacao: null }).args).map((r) => [r.situacao, r.n]));
  return { itens, total, pagina, limite, contagem };
}

function csv(q) {
  const f = filtros(q);
  const linhas = db.prepare(`SELECT p.* FROM proposicoes_camara p ${f.sql} ORDER BY p.data DESC, p.numero DESC`).all(...f.args);
  const esc = (v) => { const s = v == null ? "" : String(v); return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const col = ["Tipo", "Número", "Ano", "Data", "Ementa", "Autoria", "Situação", "Situação oficial", "Protocolo", "Link"];
  const corpo = linhas.map((p) => { const a = paraApi(p); return [a.tipo, a.numero, a.ano, a.data ? a.data.split("-").reverse().join("/") : "", a.ementa, a.autoria,
    a.situacao_nome, a.situacao_texto, a.protocolo, a.url].map(esc).join(";"); });
  return "﻿" + [col.join(";"), ...corpo].join("\r\n");
}

function presencas(ano) {
  const a = /^\d{4}$/.test(String(ano || "")) ? Number(ano) : anoAtual();
  return db.prepare("SELECT * FROM presencas_camara WHERE substr(data, 1, 4) = ? ORDER BY data DESC, hora DESC").all(String(a)).map((s) => ({
    id: s.id, sessao: s.sessao, tipo: s.tipo, data: s.data, hora: s.hora, presente: s.presente == null ? null : !!s.presente, justificada: !!s.justificada, url: s.url,
  }));
}

/** Indicadores de um ano: proposições, aprovadas, % de presença (só sessões com chamada publicada). */
function indicadores(ano) {
  const a = /^\d{4}$/.test(String(ano || "")) ? Number(ano) : anoAtual();
  const props = db.prepare("SELECT tipo, situacao, autor_principal FROM proposicoes_camara WHERE ano = ?").all(a);
  const por = (campo) => Object.entries(props.reduce((m, p) => ((m[p[campo]] = (m[p[campo]] || 0) + 1), m), {})).sort((x, y) => y[1] - x[1]);
  const pres = db.prepare("SELECT COUNT(*) total, SUM(presente) presentes, SUM(CASE WHEN presente = 0 AND justificada = 1 THEN 1 ELSE 0 END) justificadas FROM presencas_camara WHERE substr(data,1,4) = ? AND presente IS NOT NULL").get(String(a));
  return {
    ano: a,
    proposicoes: props.length,
    autor_principal: props.filter((p) => p.autor_principal).length,
    aprovadas: props.filter((p) => p.situacao === "aprovado").length,
    encaminhadas: props.filter((p) => p.situacao === "encaminhado").length,
    em_tramitacao: props.filter((p) => ["protocolado", "tramitacao", "pauta"].includes(p.situacao)).length,
    por_tipo: por("tipo").map(([tipo, n]) => ({ tipo, n })),
    por_situacao: por("situacao").map(([situacao, n]) => ({ situacao, nome: SITUACOES[situacao]?.nome || situacao, n })),
    sessoes: pres.total, presentes: pres.presentes || 0, justificadas: pres.justificadas || 0,
    pct_presenca: pres.total ? Math.round((1000 * (pres.presentes || 0)) / pres.total) / 10 : null,
  };
}

function anos() {
  const r = db.prepare("SELECT DISTINCT ano FROM proposicoes_camara UNION SELECT DISTINCT CAST(substr(data,1,4) AS INTEGER) FROM presencas_camara ORDER BY 1 DESC").all().map((x) => Object.values(x)[0]);
  return r.length ? r : [anoAtual()];
}

function situacaoImportacao() {
  const ultima = db.prepare("SELECT * FROM camara_importacoes ORDER BY id DESC LIMIT 1").get();
  const ultimaOk = db.prepare("SELECT concluido_em FROM camara_importacoes WHERE ok = 1 ORDER BY id DESC LIMIT 1").get();
  const F = fonte();
  return {
    fonte: F ? F.nome : "manual", automatica: !!F && config.camara.automatica, em_andamento: !!emAndamento,
    perfil: C.ler("camara_perfil", null),
    ultima: ultima ? { origem: ultima.origem, iniciado_em: ultima.iniciado_em, concluido_em: ultima.concluido_em, ok: ultima.ok == null ? null : !!ultima.ok,
      erro: ultima.erro, resumo: ultima.resumo ? JSON.parse(ultima.resumo) : null } : null,
    ultima_ok_em: ultimaOk?.concluido_em || null,
  };
}

/**
 * Card do Painel: primeiro o que mudou de situação nos últimos 30 dias; depois as proposições mais recentes que não são
 * indicações (as indicações são muitas por semana e tomariam o card inteiro).
 */
function ultimas(limite = 5) {
  const desde = new Date(Date.now() - 30 * 864e5).toISOString();
  return db.prepare(`SELECT p.*, (SELECT MAX(h.em) FROM proposicoes_camara_historico h WHERE h.proposicao_id = p.id) mudou_em FROM proposicoes_camara p
    ORDER BY (mudou_em IS NOT NULL AND mudou_em >= ?) DESC, (p.tipo <> 'Indicação') DESC, coalesce(mudou_em, p.data, '') DESC, p.numero DESC LIMIT ?`)
    .all(desde, limite).map(paraApi);
}
/** Mudanças de situação recentes para o feed do Painel. */
function feed(limite = 10) {
  return db.prepare(`SELECT h.em, h.situacao, h.situacao_texto, p.* FROM proposicoes_camara_historico h JOIN proposicoes_camara p ON p.id = h.proposicao_id
    ORDER BY h.em DESC LIMIT ?`).all(limite).map((x) => ({ em: x.em, tipo: x.situacao === "aprovado" ? "aprovada" : "proposicao",
    titulo: `${rotulo(x)}: ${SITUACOES[x.situacao]?.nome || x.situacao}`, texto: x.ementa || x.situacao_texto || "", link: "#/camara" }));
}

/* ------------------------------ Agendador ------------------------------ */
/** Uma vez por dia (e ao ligar, se a última foi há mais de 20 h). O botão "Atualizar agora" usa importar() direto. */
function iniciarAgendador() {
  if (!fonte() || !config.camara.automatica) return;
  const verificar = () => {
    const u = db.prepare("SELECT concluido_em FROM camara_importacoes WHERE ok = 1 AND fonte <> 'csv' ORDER BY id DESC LIMIT 1").get();
    if (emAndamento || (u && Date.now() - Date.parse(u.concluido_em) < 20 * 3600e3)) return;
    importar({ origem: "automatica" }).catch((e) => console.error("[câmara]", e.message));
  };
  setTimeout(verificar, 45e3).unref();
  setInterval(verificar, 3600e3).unref();
}

module.exports = { SITUACOES, categoria, chaveDe, fonte, gravarProposicoes, gravarPresencas, importar, importarCsv, listar, csv, presencas,
  indicadores, anos, situacaoImportacao, ultimas, feed, iniciarAgendador, paraApi };
