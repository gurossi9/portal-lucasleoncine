"use strict";
/**
 * Camada de IA com o provedor abstraído. Chave, modelo e endereço só em variáveis de ambiente
 * (IA_PROVEDOR, IA_CHAVE ou ANTHROPIC_API_KEY/OPENAI_API_KEY, IA_MODELO, IA_URL).
 *
 *   gerarTexto({ sistema, texto, maxTokens }) → { texto, provedor, modelo }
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

module.exports = { ativa, gerarTexto, situacao };
