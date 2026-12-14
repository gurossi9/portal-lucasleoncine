"use strict";
/** Dados do mandato: identificação do gabinete, links e QR Code públicos, modelos de mensagem do WhatsApp. */
const config = require("../config");
const H = require("../http");
const C = require("../configuracoes");
const { PADRAO, modelos } = require("../modelos-mensagem");
const { ETAPAS } = require("../catalogo");
const { auditar } = require("../auditoria");
const { painel } = require("./registro");

const limpar = (v, max) => String(v ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim().slice(0, max);
const CAMPOS_GABINETE = { partido: 40, legislatura: 40, endereco: 200, telefone: 40, email: 120, horario: 120, instagram: 200 };

const gabinete = () => ({ nome: config.vereador.nome, cargo: config.vereador.cargo, ...C.ler("gabinete", {}) });

painel("get", "/api/painel/mandato", ["mandato", "ver"], (req, res) => {
  const m = modelos();
  H.json(res, 200, {
    gabinete: gabinete(),
    links: { formulario: `${config.urlPublica}/`, acompanhamento: `${config.urlPublica}/acompanhar.html`, agenda: `${config.urlPublica}/agenda.html` },
    etapas: Object.entries(ETAPAS).map(([id, e]) => ({ id, nome: e.nome, publico: e.publico })),
    modelos: Object.entries(PADRAO).map(([id, v]) => ({ id, nome: v.nome, texto: m[id].texto, padrao: v.texto, alterado: m[id].texto !== v.texto })),
    variaveis: ["{nome}", "{protocolo}", "{titulo}", "{etapa}", "{numero_indicacao}", "{link}", "{gabinete}"],
  });
});

painel("patch", "/api/painel/mandato/gabinete", ["mandato", "editar"], async (req, res, p, usuario) => {
  const c = await H.lerJson(req);
  const antes = C.ler("gabinete", {});
  const novo = { ...antes };
  for (const [k, max] of Object.entries(CAMPOS_GABINETE)) if (c[k] !== undefined) novo[k] = limpar(c[k], max);
  C.gravar("gabinete", novo, usuario.id);
  auditar({ usuario, acao: "mandato.gabinete", tabela: "configuracoes", registro: "gabinete", antes, depois: novo });
  H.json(res, 200, { gabinete: gabinete() });
});

painel("patch", "/api/painel/mandato/modelos", ["mandato", "editar"], async (req, res, p, usuario) => {
  const c = await H.lerJson(req);
  const antes = C.ler("modelos_mensagem", {}) || {};
  const novo = { ...antes };
  for (const id of Object.keys(PADRAO)) if (c[id] !== undefined) {
    const t = limpar(c[id], 1000);
    if (!t || t === PADRAO[id].texto) delete novo[id]; else novo[id] = t; // vazio = volta ao padrão
  }
  C.gravar("modelos_mensagem", novo, usuario.id);
  auditar({ usuario, acao: "mandato.modelos", tabela: "configuracoes", registro: "modelos_mensagem", antes, depois: novo });
  H.json(res, 200, { ok: true });
});
