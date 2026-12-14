"use strict";
/** Fase 6: tela de início do painel (indicadores, feed, "Na Câmara") e resumo do dia. */
const H = require("../http");
const I = require("../inicio");
const { painel } = require("./registro");

painel("get", "/api/painel/inicio", ["painel", "ver"], (req, res, p, usuario) => H.json(res, 200, I.dados(usuario)));

painel("get", "/api/painel/inicio/resumo", ["painel", "ver"], async (req, res) => H.json(res, 200, await I.resumoDoDia()));

// "Atualizar": gera de novo (com intervalo mínimo de 60 s entre gerações).
painel("post", "/api/painel/inicio/resumo", ["painel", "ver"], async (req, res) => H.json(res, 200, await I.resumoDoDia({ forcar: true })));
