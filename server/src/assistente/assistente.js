"use strict";
/**
 * Fase 11: Assistente do gabinete.
 *   enviar(conversaId, texto, usuario)   pergunta → IA com ferramentas (ou modo sem IA) → resposta com números reais;
 *   lerArquivo(conversaId, arquivo, usuario)  PDF/planilha → proposta de lançar demandas em lote;
 *   conversas por pessoa (cada um só vê as suas), apagadas depois de ASSISTENTE_RETENCAO_DIAS (LGPD).
 * Cartões na resposta: {tipo:"acao", id} (Confirmar / Desfazer) e {tipo:"resposta", protocolo, texto} (sugestão ao cidadão).
 */
const { db } = require("../db");
const config = require("../config");
const IA = require("../ia/provedor");
const F = require("./ferramentas");
const S = require("./sem-ia");
const A = require("./acoes");
const { pode } = require("../permissoes");

const erro = (status, msg) => Object.assign(new Error(msg), { status });
const MAX_PASSOS = 6;
const limiteHora = () => Number(process.env.ASSISTENTE_LIMITE_HORA || 60);
const retencaoDias = () => Number(process.env.ASSISTENTE_RETENCAO_DIAS || 90);

/* ----------------------------- Conversas ----------------------------- */
function conversa(id, usuario) {
  const c = db.prepare("SELECT * FROM conversas_assistente WHERE id = ?").get(Number(id));
  if (!c || c.usuario_id !== usuario.id) throw erro(404, "Conversa não encontrada.");
  return c;
}

const conversas = (usuario) => db.prepare(`SELECT id, titulo, criado_em, atualizado_em FROM conversas_assistente WHERE usuario_id = ?
  ORDER BY atualizado_em DESC LIMIT 50`).all(usuario.id).map((c) => ({ ...c }));

function novaConversa(usuario, titulo) {
  const t = String(titulo || "Nova conversa").replace(/\s+/g, " ").trim().slice(0, 70) || "Nova conversa";
  return Number(db.prepare("INSERT INTO conversas_assistente (usuario_id, titulo) VALUES (?, ?)").run(usuario.id, t).lastInsertRowid);
}

function excluirConversa(id, usuario) {
  conversa(id, usuario);
  db.prepare("DELETE FROM conversas_assistente WHERE id = ?").run(Number(id));
}

function gravar(conversaId, papel, conteudo) {
  const id = Number(db.prepare("INSERT INTO mensagens_assistente (conversa_id, papel, conteudo) VALUES (?,?,?)").run(conversaId, papel, JSON.stringify(conteudo)).lastInsertRowid);
  db.prepare("UPDATE conversas_assistente SET atualizado_em = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(conversaId);
  return id;
}

/** Cartão pronto para a tela (estado atual da ação; resposta com o primeiro nome e o link do WhatsApp). */
function cartaoParaApi(c, usuario) {
  if (c.tipo === "acao") {
    try { const a = A.paraApi(A.buscarDoUsuario(c.id, usuario)); return { tipo: "acao", acao: { ...a, dados: resumoDados(a) } }; }
    catch { return null; }
  }
  if (c.tipo === "resposta") {
    const d = pode(usuario, "demandas", "ver") ? db.prepare("SELECT nome, whatsapp FROM demandas WHERE protocolo = ?").get(c.protocolo) : null;
    const primeiro = d?.nome && !/^sem munícipe/i.test(d.nome) ? d.nome.split(/\s+/)[0] : "";
    const texto = c.texto.replace(/\{nome\}/g, primeiro).replace(/Olá, !/g, "Olá!").replace(/,\s*!/g, "!");
    let whatsapp = null;
    try { if (d?.whatsapp) whatsapp = require("../canal-mensagem").CanalMensagem.preparar(d.whatsapp, texto).url || null; } catch { /* sem celular */ }
    return { tipo: "resposta", protocolo: c.protocolo, texto, whatsapp };
  }
  return null;
}

/** Na conversa vai só a contagem e a amostra da lista; a lista inteira sai em GET /acoes/:id. */
function resumoDados(a) {
  if (a.tipo !== "criar_demandas") return a.dados;
  const it = a.dados.itens || [];
  return { arquivo: a.dados.arquivo, assunto: a.dados.assunto, bairro_sugerido: a.dados.bairro_sugerido, total: it.length, com_aviso: it.filter((i) => i.avisos?.length).length,
    tipos: [...new Set(it.map((i) => i.tipo).filter(Boolean))].slice(0, 5) };
}

function mensagens(conversaId, usuario) {
  const c = conversa(conversaId, usuario);
  const linhas = db.prepare("SELECT id, papel, conteudo, criado_em FROM mensagens_assistente WHERE conversa_id = ? AND papel <> 'ferramenta' ORDER BY id").all(c.id);
  return { conversa: { id: c.id, titulo: c.titulo }, mensagens: linhas.map((m) => ({ ...m, x: JSON.parse(m.conteudo) })).filter((m) => !m.x.intermediaria).map((m) => {
    const x = m.x;
    return { id: m.id, papel: m.papel, texto: x.texto || "", fontes: x.fontes || [], modo: x.modo || null, criado_em: m.criado_em,
      cartoes: (x.cartoes || []).map((k) => cartaoParaApi(k, usuario)).filter(Boolean) };
  }) };
}

/* ----------------------------- Conversa com a IA ----------------------------- */
function sistema(usuario) {
  const hoje = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "full" }).format(new Date());
  return `Você é o assistente do gabinete do ${config.vereador.cargo} ${config.vereador.nome} (${config.vereador.camara}, ${config.vereador.cidade}/${config.vereador.uf}).
Hoje é ${hoje}. Quem pergunta: ${usuario.nome} (perfil ${usuario.perfil}).
Regras:
- Responda em português do Brasil, curto e direto. Use **negrito** e listas com "- " quando ajudar.
- NUNCA invente números, nomes, datas ou situações. Todo número vem de uma ferramenta; se nenhuma ferramenta responde, diga que não tem esse dado.
- Ao responder com números, diga os filtros usados (assunto, bairro, período).
- Os dados pessoais dos munícipes chegam mascarados ([munícipe], [telefone]); não tente descobri-los nem peça que o usuário os informe.
- Você não muda nada sozinho. Para mudar etapa ou registrar demandas use as ferramentas propor_* (o usuário confirma na tela) e avise que falta confirmar.
- Para sugerir resposta ao cidadão: leia a demanda (detalhar_demanda) e entregue o texto com preparar_resposta, usando {nome}. Não prometa prazos.
- Para resumir uma demanda longa: o essencial em até 5 linhas (pedido, onde, situação, próximo passo).
- Para importar abaixo-assinado ou planilha, oriente a usar o botão de clipe (anexar arquivo).
- Assuntos fora do gabinete: responda brevemente que você só ajuda com o trabalho do gabinete.`;
}

/** Histórico recente no formato do provedor (começa sempre numa mensagem do usuário). */
function historico(conversaId) {
  const linhas = db.prepare("SELECT papel, conteudo FROM mensagens_assistente WHERE conversa_id = ? ORDER BY id DESC LIMIT 40").all(conversaId).reverse();
  const r = linhas.map((m) => {
    const x = JSON.parse(m.conteudo);
    if (m.papel === "usuario") return { papel: "usuario", texto: x.texto };
    if (m.papel === "assistente") return { papel: "assistente", texto: x.texto || "", chamadas: x.chamadas || [] };
    return { papel: "ferramenta", id: x.id, nome: x.nome, resultado: x.resultado };
  });
  // resultados do modo automático não têm a chamada correspondente: ficam fora (o provedor recusaria)
  const pedidas = new Set(r.flatMap((m) => (m.papel === "assistente" ? m.chamadas.map((c) => c.id) : [])));
  const validas = r.filter((m) => m.papel !== "ferramenta" || pedidas.has(m.id));
  const inicio = validas.findIndex((m) => m.papel === "usuario");
  return inicio < 0 ? [] : validas.slice(inicio);
}

async function comIa(conversaId, usuario) {
  const ferramentas = F.disponiveis(usuario);
  const fontes = new Set(), cartoes = [];
  for (let passo = 0; passo < MAX_PASSOS; passo++) {
    const r = await IA.conversar({ sistema: sistema(usuario), mensagens: historico(conversaId), ferramentas, maxTokens: 1500 });
    if (!r.chamadas?.length) {
      gravar(conversaId, "assistente", { texto: r.texto || "Não consegui responder agora.", fontes: [...fontes], cartoes, modo: "ia" });
      return;
    }
    // mensagem intermediária (com as chamadas) fica guardada para o próximo passo, mas não aparece na tela
    db.prepare("INSERT INTO mensagens_assistente (conversa_id, papel, conteudo) VALUES (?, 'assistente', ?)")
      .run(conversaId, JSON.stringify({ texto: r.texto || "", chamadas: r.chamadas, intermediaria: true }));
    for (const ch of r.chamadas) {
      const resultado = F.executar(ch.nome, ch.args, { usuario, conversaId });
      if (!resultado?.erro) fontes.add(ch.nome);
      if (resultado?.cartao) cartoes.push(resultado.cartao);
      gravar(conversaId, "ferramenta", { id: ch.id, nome: ch.nome, args: ch.args, resultado });
    }
  }
  gravar(conversaId, "assistente", { texto: "A pergunta precisou de consultas demais. Tente perguntar de forma mais específica.", fontes: [...fontes], cartoes, modo: "ia" });
}

function semIa(conversaId, texto, usuario, aviso) {
  const pedidos = S.interpretar(texto);
  if (!pedidos.length) { gravar(conversaId, "assistente", { texto: (aviso ? aviso + "\n\n" : "") + S.AJUDA, modo: "automatico" }); return; }
  const partes = [], fontes = [], cartoes = [];
  for (const p of pedidos) {
    const r = F.executar(p.nome, p.args, { usuario, conversaId });
    gravar(conversaId, "ferramenta", { id: `auto-${Date.now()}`, nome: p.nome, args: p.args, resultado: r });
    if (!r?.erro) fontes.push(p.nome);
    if (r?.cartao) cartoes.push(r.cartao);
    if (p.resposta && !r?.erro) cartoes.push({ tipo: "resposta", protocolo: r.protocolo, texto: S.respostaModelo(r) });
    partes.push(S.formatar(p.nome, r, p));
  }
  gravar(conversaId, "assistente", { texto: (aviso ? aviso + "\n\n" : "") + partes.join("\n\n"), fontes, cartoes, modo: "automatico" });
}

async function enviar(conversaId, texto, usuario) {
  texto = String(texto || "").replace(/\u0000/g, "").trim().slice(0, 4000);
  if (!texto) throw erro(422, "Escreva uma pergunta.");
  const usadas = db.prepare(`SELECT COUNT(*) n FROM mensagens_assistente m JOIN conversas_assistente c ON c.id = m.conversa_id
      WHERE c.usuario_id = ? AND m.papel = 'usuario' AND m.criado_em > strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 hour')`).get(usuario.id).n;
  if (usadas >= limiteHora()) throw erro(429, `Limite de ${limiteHora()} perguntas por hora atingido. Tente daqui a pouco.`);
  const id = conversaId ? conversa(conversaId, usuario).id : novaConversa(usuario, texto);
  const ultimo = db.prepare("SELECT COALESCE(MAX(id), 0) m FROM mensagens_assistente WHERE conversa_id = ?").get(id).m;
  gravar(id, "usuario", { texto });
  if (IA.ativa()) {
    try { await comIa(id, usuario); }
    catch (e) {
      console.warn(`[assistente] IA falhou: ${String(e.message).slice(0, 200)}`);
      semIa(id, texto, usuario, "_A IA não respondeu agora; respondi pelo modo automático._");
    }
  } else semIa(id, texto, usuario);
  const todas = mensagens(id, usuario);
  return { conversa: todas.conversa, novas: todas.mensagens.filter((m) => m.id > ultimo) };
}

/* ----------------------------- Arquivo (abaixo-assinado, planilha) ----------------------------- */
async function lerArquivo(conversaId, arquivo, usuario) {
  if (!pode(usuario, "demandas", "criar")) throw erro(403, "Seu perfil não pode registrar demandas.");
  const buf = Buffer.from(await arquivo.arrayBuffer());
  const r = await require("./arquivos").ler(buf, arquivo.name);
  const id = conversaId ? conversa(conversaId, usuario).id : novaConversa(usuario, `Arquivo: ${r.arquivo}`);
  const ultimo = db.prepare("SELECT COALESCE(MAX(id), 0) m FROM mensagens_assistente WHERE conversa_id = ?").get(id).m;
  gravar(id, "usuario", { texto: `📎 ${r.arquivo}` });
  // bairro e assunto citados no texto do abaixo-assinado viram sugestão na prévia
  const sug = r.texto_comum ? S.filtrosDoTexto(F.chave(r.texto_comum)) : {};
  const p = A.propor("criar_demandas", { origem: "arquivo", arquivo: r.arquivo, assunto: sug.assunto, bairro_sugerido: sug.bairro,
    itens: r.itens.slice(0, A.MAX_ITENS) }, { usuario, conversaId: id });
  if (p.erro) throw erro(422, p.erro);
  const total = r.itens.length;
  const texto = `Encontrei **${total} pedido${total > 1 ? "s" : ""}** em ${r.arquivo}${total > A.MAX_ITENS ? ` (vou lançar os primeiros ${A.MAX_ITENS})` : ""}.`
    + (r.texto_comum ? `\nO texto do abaixo-assinado entra como descrição de cada demanda.` : "")
    + `\nConfira a lista, escolha o assunto e clique em **Confirmar**. Nada foi gravado ainda.`;
  gravar(id, "assistente", { texto, cartoes: [p.cartao], fontes: ["arquivo"], modo: "automatico" });
  const todas = mensagens(id, usuario);
  return { conversa: todas.conversa, novas: todas.mensagens.filter((m) => m.id > ultimo), total, tipo: r.tipo };
}

/* ----------------------------- Painel inicial e limpeza ----------------------------- */
function inicio(usuario) {
  const sug = [];
  if (pode(usuario, "demandas", "ver")) sug.push(`Quantas demandas de saúde este ano?`, "O que está parado há mais de 15 dias?", "Quantas demandas em aberto por bairro?");
  if (pode(usuario, "agenda", "ver")) sug.push("Agenda de amanhã");
  if (pode(usuario, "emendas", "ver")) sug.push(`Emendas de ${new Date().getFullYear()}`);
  if (pode(usuario, "camara", "ver")) sug.push("Números da Câmara este ano");
  let paradas = null;
  if (pode(usuario, "demandas", "ver")) paradas = F.executar("demandas_paradas", { dias: 15 }, { usuario }).total ?? null;
  return { ia: IA.situacao(), conversas: conversas(usuario), sugestoes: sug.slice(0, 6), paradas, pode_importar: pode(usuario, "demandas", "criar"),
    retencao_dias: retencaoDias(), limite_hora: limiteHora() };
}

function limparAntigas() {
  const r = db.prepare(`DELETE FROM conversas_assistente WHERE atualizado_em < strftime('%Y-%m-%dT%H:%M:%fZ','now', ?)`).run(`-${retencaoDias()} days`);
  if (r.changes) console.log(`[assistente] ${r.changes} conversa(s) com mais de ${retencaoDias()} dias apagada(s).`);
  return r.changes;
}

let timer = null;
function iniciarLimpeza() {
  if (timer) return;
  setTimeout(() => { try { limparAntigas(); } catch { /* ok */ } }, 20e3).unref?.();
  timer = setInterval(() => { try { limparAntigas(); } catch { /* ok */ } }, 24 * 3600e3);
  timer.unref?.();
}

module.exports = { enviar, lerArquivo, mensagens, conversas, excluirConversa, inicio, limparAntigas, iniciarLimpeza, cartaoParaApi, historico, sistema };
