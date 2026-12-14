"use strict";
/**
 * Camada de IA com o provedor abstraído. Chave, modelo e endereço só em variáveis de ambiente
 * (IA_PROVEDOR, IA_CHAVE ou ANTHROPIC_API_KEY/OPENAI_API_KEY, IA_MODELO, IA_URL).
 *
 *   gerarTexto({ sistema, texto, maxTokens }) → { texto, provedor, modelo }
 *   conversar({ sistema, mensagens, ferramentas, maxTokens }) → { texto, chamadas:[{id,nome,args}], modelo }   (fase 11)
 *     mensagens no formato interno: {papel:"usuario",texto} | {papel:"assistente",texto,chamadas} | {papel:"ferramenta",id,nome,resultado}
 *     ferramentas: [{nome, descricao, parametros (JSON Schema)}]
 *
 * Provedores:
 *   anthropic  API de mensagens da Anthropic;
 *   openai     qualquer API compatível com /chat/completions (OpenAI, Azure, Groq, Ollama…);
 *   simulado   devolve a resposta de IA_SIMULADO_RESPOSTA (ou um JSON vazio): só para testes;
 *   desligado  (padrão) — quem chama usa o rascunho automático por modelo.
 */
const config = require("../config");

const PROVEDORES = {
  async anthropic({ sistema, texto, maxTokens }) {
    const r = await fetch(config.ia.url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-key": config.ia.chave, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: config.ia.modelo, max_tokens: maxTokens, system: sistema,
        messages: [{ role: "user", content: texto }] }),
      signal: AbortSignal.timeout(config.ia.timeoutMs),
    });
    const corpo = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`API ${r.status}: ${corpo?.error?.message || ""}`.slice(0, 300));
    return { texto: (corpo.content || []).filter((c) => c.type === "text").map((c) => c.text).join("\n"), modelo: corpo.model || config.ia.modelo };
  },

  async openai({ sistema, texto, maxTokens }) {
    const r = await fetch(config.ia.url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${config.ia.chave}` },
      body: JSON.stringify({ model: config.ia.modelo, max_tokens: maxTokens,
        messages: [{ role: "system", content: sistema }, { role: "user", content: texto }] }),
      signal: AbortSignal.timeout(config.ia.timeoutMs),
    });
    const corpo = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`API ${r.status}: ${corpo?.error?.message || ""}`.slice(0, 300));
    return { texto: corpo.choices?.[0]?.message?.content || "", modelo: corpo.model || config.ia.modelo };
  },

  async simulado() {
    return { texto: process.env.IA_SIMULADO_RESPOSTA || "{}", modelo: "simulado" };
  },
};

/* ----------------------------- Conversa com ferramentas (fase 11) ----------------------------- */
const json = (v) => (typeof v === "string" ? v : JSON.stringify(v));

function paraAnthropic(mensagens) {
  const r = [];
  for (const m of mensagens) {
    if (m.papel === "usuario") r.push({ role: "user", content: m.texto });
    else if (m.papel === "assistente") {
      const c = [];
      if (m.texto) c.push({ type: "text", text: m.texto });
      for (const ch of m.chamadas || []) c.push({ type: "tool_use", id: ch.id, name: ch.nome, input: ch.args || {} });
      r.push({ role: "assistant", content: c.length ? c : [{ type: "text", text: "…" }] });
    } else {
      const bloco = { type: "tool_result", tool_use_id: m.id, content: json(m.resultado) };
      const ult = r[r.length - 1];
      if (ult?.role === "user" && Array.isArray(ult.content) && ult.content[0]?.type === "tool_result") ult.content.push(bloco);
      else r.push({ role: "user", content: [bloco] });
    }
  }
  return r;
}

function paraOpenai(sistema, mensagens) {
  const r = [{ role: "system", content: sistema }];
  for (const m of mensagens) {
    if (m.papel === "usuario") r.push({ role: "user", content: m.texto });
    else if (m.papel === "assistente") r.push({ role: "assistant", content: m.texto || null,
      ...(m.chamadas?.length ? { tool_calls: m.chamadas.map((c) => ({ id: c.id, type: "function", function: { name: c.nome, arguments: JSON.stringify(c.args || {}) } })) } : {}) });
    else r.push({ role: "tool", tool_call_id: m.id, content: json(m.resultado) });
  }
  return r;
}

const CONVERSA = {
  async anthropic({ sistema, mensagens, ferramentas, maxTokens }) {
    const r = await fetch(config.ia.url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-key": config.ia.chave, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: config.ia.modelo, max_tokens: maxTokens, system: sistema, messages: paraAnthropic(mensagens),
        tools: ferramentas.map((f) => ({ name: f.nome, description: f.descricao, input_schema: f.parametros })) }),
      signal: AbortSignal.timeout(config.ia.timeoutMs),
    });
    const corpo = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`API ${r.status}: ${corpo?.error?.message || ""}`.slice(0, 300));
    const c = corpo.content || [];
    return { texto: c.filter((x) => x.type === "text").map((x) => x.text).join("\n"),
      chamadas: c.filter((x) => x.type === "tool_use").map((x) => ({ id: x.id, nome: x.name, args: x.input || {} })), modelo: corpo.model || config.ia.modelo };
  },

  async openai({ sistema, mensagens, ferramentas, maxTokens }) {
    const r = await fetch(config.ia.url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${config.ia.chave}` },
      body: JSON.stringify({ model: config.ia.modelo, max_tokens: maxTokens, messages: paraOpenai(sistema, mensagens),
        tools: ferramentas.map((f) => ({ type: "function", function: { name: f.nome, description: f.descricao, parameters: f.parametros } })) }),
      signal: AbortSignal.timeout(config.ia.timeoutMs),
    });
    const corpo = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`API ${r.status}: ${corpo?.error?.message || ""}`.slice(0, 300));
    const m = corpo.choices?.[0]?.message || {};
    const args = (s) => { try { return JSON.parse(s || "{}"); } catch { return {}; } };
    return { texto: m.content || "", chamadas: (m.tool_calls || []).map((t) => ({ id: t.id, nome: t.function?.name, args: args(t.function?.arguments) })),
      modelo: corpo.model || config.ia.modelo };
  },

  /** Testes: IA_SIMULADO_FERRAMENTA='{"nome":"…","args":{…}}' faz uma chamada; depois devolve o resultado da ferramenta como texto. */
  async simulado({ mensagens }) {
    const ult = mensagens[mensagens.length - 1];
    if (ult?.papel === "usuario" && process.env.IA_SIMULADO_FERRAMENTA) {
      const f = JSON.parse(process.env.IA_SIMULADO_FERRAMENTA);
      return { texto: "", chamadas: [{ id: "sim-" + Date.now(), nome: f.nome, args: f.args || {} }], modelo: "simulado" };
    }
    if (ult?.papel === "ferramenta") return { texto: `Consultei ${ult.nome}: ${json(ult.resultado)}`, chamadas: [], modelo: "simulado" };
    return { texto: process.env.IA_SIMULADO_RESPOSTA || "Olá!", chamadas: [], modelo: "simulado" };
  },
};

async function conversar({ sistema = "", mensagens, ferramentas = [], maxTokens = 1500 }) {
  if (!ativa()) throw new Error("IA desligada.");
  const r = await CONVERSA[config.ia.provedor]({ sistema, mensagens, ferramentas, maxTokens });
  return { ...r, provedor: config.ia.provedor };
}

function ativa() {
  const p = config.ia.provedor;
  if (p === "simulado") return true;
  return !!PROVEDORES[p] && !!config.ia.chave;
}

async function gerarTexto({ sistema = "", texto, maxTokens = 2500 }) {
  if (!ativa()) throw new Error("IA desligada.");
  const r = await PROVEDORES[config.ia.provedor]({ sistema, texto, maxTokens });
  return { ...r, provedor: config.ia.provedor };
}

/** Descrição segura para a interface (nunca a chave). */
const situacao = () => ({ ativa: ativa(), provedor: ativa() ? config.ia.provedor : null, modelo: ativa() ? config.ia.modelo : null });

module.exports = { ativa, gerarTexto, conversar, situacao, paraAnthropic, paraOpenai };
