"use strict";
/**
 * Fase 11: Assistente sem IA (IA desligada ou fora do ar). Entende as perguntas mais comuns por palavras-chave,
 * chama as MESMAS ferramentas (com as mesmas permissões) e escreve a resposta com os números reais.
 *   interpretar(texto) → [{nome, args}]       formatar(nome, resultado) → texto
 */
const { db } = require("../db");
const { CATEGORIAS, ETAPAS } = require("../catalogo");
const { chave } = require("./ferramentas");

const hojeSP = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
const soma = (dia, n) => new Date(Date.parse(dia + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const n = (v) => Number(v || 0).toLocaleString("pt-BR");
const brl = (v) => Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const br = (iso) => (iso ? String(iso).slice(0, 10).split("-").reverse().join("/") : "—");

/** Maior nome (de uma lista) que aparece no texto, comparando sem acento. */
function achar(k, nomes) {
  let melhor = null;
  for (const nome of nomes) {
    const c = chave(nome);
    if (c.length >= 4 && (` ${k} `).includes(` ${c} `) && (!melhor || c.length > chave(melhor).length)) melhor = nome;
  }
  return melhor;
}

function filtrosDoTexto(k) {
  const a = {};
  const assuntos = [...Object.values(CATEGORIAS).map((c) => c.nome), ...db.prepare("SELECT nome FROM tipos_demanda").all().map((t) => t.nome)];
  const assunto = achar(k, assuntos) || (/\bsaude\b/.test(k) ? "Saúde" : null);
  if (assunto) a.assunto = assunto;
  const bairros = db.prepare("SELECT DISTINCT bairro b FROM demandas UNION SELECT nome FROM bairros").all().map((r) => r.b).filter(Boolean);
  const bairro = achar(k, bairros);
  if (bairro) a.bairro = bairro;
  const hoje = hojeSP();
  const ano = k.match(/\b(20\d{2})\b/);
  if (ano) a.ano = Number(ano[1]);
  else if (/\beste ano\b|\bneste ano\b|\bno ano\b/.test(k)) a.ano = Number(hoje.slice(0, 4));
  else if (/\beste mes\b|\bneste mes\b/.test(k)) { a.de = hoje.slice(0, 8) + "01"; a.ate = hoje; }
  else if (/\besta semana\b|\bnesta semana\b/.test(k)) { a.de = soma(hoje, -6); a.ate = hoje; }
  else { const d = k.match(/\bultimos (\d{1,4}) dias\b/); if (d) { a.de = soma(hoje, -(Number(d[1]) - 1)); a.ate = hoje; } }
  if (/\bresolvid/.test(k)) a.etapa = "resolvido";
  else if (/\bem aberto\b|\babertas?\b|\bandamento\b|\bpendentes?\b/.test(k)) a.etapa = "abertas";
  return a;
}

const ETAPA_PALAVRA = [[/resolvid|conclu/, "resolvido"], [/nao atendid/, "nao_atendido"], [/encaminhad/, "encaminhado"], [/aguardando/, "aguardando"], [/analise/, "em_analise"], [/recebid/, "recebido"]];

function interpretar(texto) {
  const k = chave(texto);
  const prot = String(texto).match(/\b[A-Z]{2}-\d{4}-\d{6}\b/i)?.[0]?.toUpperCase();
  if (prot) {
    if (/respost|responder|mensagem|retorno/.test(k)) return [{ nome: "detalhar_demanda", args: { protocolo: prot }, resposta: true }];
    const et = ETAPA_PALAVRA.find(([re]) => re.test(k));
    if (et && /\b(marc|marq|mud|pass|coloc|mova|muda|atualiz|deix)/.test(k)) return [{ nome: "propor_mudar_etapa", args: { protocolo: prot, etapa: et[1] } }];
    return [{ nome: "detalhar_demanda", args: { protocolo: prot } }];
  }
  if (/parad|esquecid|sem movimento|sem andamento|atrasad|travad/.test(k)) {
    const d = k.match(/(\d{1,4}) dias/);
    return [{ nome: "demandas_paradas", args: { dias: d ? Number(d[1]) : 15, ...filtrosDoTexto(k) } }];
  }
  if (/emenda/.test(k)) { const f = filtrosDoTexto(k); return [{ nome: "emendas", args: { ano: f.ano, bairro: f.bairro } }]; }
  if (/camara|proposic|presenca|sessao|sessoes|projeto de lei|requerimento/.test(k)) return [{ nome: "na_camara", args: { ano: filtrosDoTexto(k).ano } }];
  if (/agenda|compromisso|reuniao|reunioes/.test(k)) {
    const hoje = hojeSP();
    const de = /amanha/.test(k) ? soma(hoje, 1) : hoje;
    const ate = /semana/.test(k) ? soma(hoje, 6) : de;
    return [{ nome: "agenda", args: { de, ate } }];
  }
  if (/municipe|cadastrad|cadastro|aniversari/.test(k)) return [{ nome: "numeros_municipes", args: { bairro: filtrosDoTexto(k).bairro } }];
  if (/prestacao|o que o mandato|resultado do mandato/.test(k)) return [{ nome: "prestacao_de_contas", args: { periodo: /mandato/.test(k) ? "mandato" : /30 dias|mes/.test(k) ? "30d" : "ano" } }];
  const f = filtrosDoTexto(k);
  if (/\b(quais|liste|lista|listar|mostre|mostrar|ver as)\b/.test(k)) return [{ nome: "listar_demandas", args: f }];
  if (/quant|demanda|pedido|numero|total|resolvid|aberto/.test(k) || f.assunto || f.bairro) return [{ nome: "contar_demandas", args: f }];
  return [];
}

const AJUDA = `Sem a IA ligada, eu entendo perguntas diretas. Experimente:
- "Quantas demandas de saúde no Jardim América este ano?"
- "O que está parado há mais de 30 dias?"
- "Resuma a demanda LL-2026-000123" ou "Sugira uma resposta para LL-2026-000123"
- "Marque LL-2026-000123 como resolvida"
- "Agenda de amanhã", "Emendas de 2026", "Números da Câmara"
- Ou envie um PDF ou planilha (abaixo-assinado) pelo clipe para lançar as demandas em lote.`;

function lista(itens) {
  return itens.map((i) => `- **${i.protocolo}** · ${i.assunto || "—"} · ${i.bairro} · ${i.etapa}${i.dias_sem_movimento != null ? ` · ${i.dias_sem_movimento} dia(s) sem movimento` : ""}${i.atrasada ? " · **prazo vencido**" : ""}`).join("\n");
}

function respostaModelo(d) {
  const etapa = String(d.etapa || "").toLowerCase();
  const fim = /resolvid/.test(etapa) ? "ficamos felizes em informar que o pedido foi resolvido. Obrigado por nos procurar!"
    : /nao atendid|não atendid/.test(etapa) ? "infelizmente o pedido não pôde ser atendido. Se quiser, podemos conversar sobre outros caminhos."
    : /encaminhad|aguardando/.test(etapa) ? `o pedido foi encaminhado${d.orgao ? ` para ${d.orgao}` : " ao órgão responsável"} e estamos acompanhando a resposta.`
    : "o pedido está em análise pela equipe do gabinete.";
  return `Olá, {nome}! Aqui é do gabinete do vereador. Sobre o seu pedido ${d.protocolo} (${d.assunto || "demanda"}, ${d.bairro}): ${fim} Qualquer novidade avisamos por aqui.`;
}

function formatar(nome, r, extra = {}) {
  if (r?.erro) return r.erro;
  switch (nome) {
    case "contar_demandas":
      if (!r.total) return `Não encontrei demandas (${r.filtros.join(" · ")}).`;
      return `**${n(r.total)} demanda${r.total > 1 ? "s" : ""}** (${r.filtros.join(" · ")}):\n- ${n(r.resolvidas)} resolvida(s)\n- ${n(r.em_andamento)} em andamento\n- ${n(r.nao_atendidas)} não atendida(s)`
        + (r.assunto_mais_comum && r.por_assunto.length > 1 ? `\n\nAssunto mais comum: **${r.assunto_mais_comum.assunto}** (${n(r.assunto_mais_comum.total)}).` : "")
        + (r.por_bairro.length > 1 ? `\nBairros com mais pedidos: ${r.por_bairro.slice(0, 3).map((b) => `${b.bairro} (${n(b.total)})`).join(", ")}.` : "")
        + (r.tempo_medio_resolver_dias != null ? `\nTempo médio para resolver: ${String(r.tempo_medio_resolver_dias).replace(".", ",")} dias.` : "");
    case "listar_demandas":
      return r.total ? `${n(r.total)} demanda(s) (${r.filtros.join(" · ") || "todas"}). ${r.total > r.mostrando ? `As ${r.mostrando} mais recentes:` : ""}\n${lista(r.itens)}` : "Nenhuma demanda com esses filtros.";
    case "demandas_paradas":
      return r.total ? `**${n(r.total)} demanda(s) em aberto sem movimento há ${r.dias_minimo}+ dias.** As mais paradas:\n${lista(r.itens)}` : `Nada parado há mais de ${r.dias_minimo} dias. 👍`;
    case "detalhar_demanda":
      if (extra.resposta) return `Sugestão de mensagem para o cidadão sobre **${r.protocolo}** (revise antes de enviar):`;
      return `**${r.protocolo}** · ${r.assunto} · ${r.bairro}\nEtapa: **${r.etapa}**${r.orgao ? ` · órgão: ${r.orgao}` : ""}${r.prazo ? ` · prazo ${br(r.prazo)}` : ""} · registrada em ${br(r.registrada_em)} · ${r.dias_sem_movimento} dia(s) sem movimento.\n\n${r.relato.length > 500 ? r.relato.slice(0, 500) + "…" : r.relato}`
        + (r.historico.length ? `\n\nÚltimos passos:\n${r.historico.slice(-4).map((h) => `- ${br(h.data)} · ${h.etapa}${h.nota ? ` — ${h.nota}` : ""}`).join("\n")}` : "")
        + (r.encaminhamentos.length ? `\n\nEncaminhamentos: ${r.encaminhamentos.filter((e) => e.feito).length} de ${r.encaminhamentos.length} feitos.` : "");
    case "propor_mudar_etapa":
      return `Preparei a ação: **${r.resumo}**. Confira e clique em Confirmar.`;
    case "numeros_municipes":
      return `**${n(r.total)} munícipe(s)** cadastrado(s) (${r.filtro}); ${n(r.novos_no_ano)} novo(s) este ano; ${n(r.aniversariantes_hoje)} aniversariante(s) hoje.`
        + (r.por_bairro.length ? `\nBairros com mais cadastros: ${r.por_bairro.map((b) => `${b.bairro} (${n(b.total)})`).join(", ")}.` : "");
    case "agenda":
      return r.total ? `**${n(r.total)} compromisso(s)** ${r.de === r.ate ? `em ${br(r.de)}` : `de ${br(r.de)} a ${br(r.ate)}`}:\n${r.itens.map((c) => `- ${br(c.data)}${c.hora ? ` ${c.hora}` : ""} · ${c.titulo} (${c.agenda})`).join("\n")}` : `Nenhum compromisso ${r.de === r.ate ? `em ${br(r.de)}` : "no período"}.`;
    case "na_camara":
      return `Na Câmara em ${r.ano}: **${n(r.proposicoes)} proposições** (${n(r.como_primeiro_autor)} como primeiro autor), ${n(r.aprovadas)} aprovadas e ${n(r.em_tramitacao)} em tramitação.`
        + (r.presenca_pct != null ? ` Presença: ${String(r.presenca_pct).replace(".", ",")}% em ${n(r.sessoes_com_chamada)} sessões.` : "");
    case "emendas": {
      const t = r.totais;
      return t.quantidade ? `**${n(t.quantidade)} emenda(s)**: ${brl(t.destinado)} destinados, ${brl(t.pago)} pagos (${String(t.pct_pago).replace(".", ",")}%), ${n(t.entregues)} entregue(s), ${n(t.bairros)} bairro(s).\n${r.itens.map((e) => `- ${e.rotulo} · ${e.objeto} · ${e.status}`).join("\n")}` : "Nenhuma emenda encontrada.";
    }
    case "prestacao_de_contas": {
      const i = r.indicadores;
      return `**${r.periodo.rotulo}**: ${n(i.resolvidas)} demandas resolvidas (${String(i.pct_resolvidas).replace(".", ",")}% das ${n(i.registradas)} registradas), ${n(i.municipes_atendidos)} munícipes atendidos, ${n(i.bairros_alcancados)} bairros, ${n(i.proposicoes)} proposições, ${n(i.compromissos)} compromissos cumpridos.`;
    }
    default: return JSON.stringify(r).slice(0, 500);
  }
}

module.exports = { interpretar, formatar, respostaModelo, filtrosDoTexto, AJUDA };
