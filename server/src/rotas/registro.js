"use strict";
/**
 * Registro de rotas. Toda rota do painel (/api/painel/...) declara o módulo e a ação exigidos;
 * a permissão é conferida aqui, no servidor, antes do código da rota. Registrar uma rota do
 * painel sem permissão derruba o servidor na partida (de propósito).
 */
const H = require("../http");
const { pode } = require("../permissoes");

const roteador = H.criarRoteador();
const ROTAS_PAINEL = [];
const METODOS = ["get", "post", "patch", "put", "delete"];

function publica(metodo, caminho, fn) {
  if (caminho.startsWith("/api/painel")) throw new Error(`Rota do painel registrada como pública: ${caminho}`);
  roteador[metodo](caminho, fn);
}

/** perm: ["modulo", "acao"] ou "logado" (qualquer pessoa da equipe; a rota filtra por conta própria). */
function painel(metodo, caminho, perm, fn) {
  if (!METODOS.includes(metodo)) throw new Error(`Método inválido: ${metodo}`);
  if (!caminho.startsWith("/api/painel/")) throw new Error(`Rota do painel fora de /api/painel: ${caminho}`);
  if (!(perm === "logado" || (Array.isArray(perm) && perm.length === 2))) throw new Error(`Rota ${metodo.toUpperCase()} ${caminho} sem permissão declarada`);
  ROTAS_PAINEL.push({ metodo: metodo.toUpperCase(), caminho, perm });
  roteador[metodo](caminho, async (req, res, p, usuario) => {
    if (perm !== "logado" && !pode(usuario, perm[0], perm[1])) throw new H.ErroHttp(403, "Você não tem permissão para isso.");
    return fn(req, res, p, usuario);
  });
}

module.exports = { roteador, publica, painel, ROTAS_PAINEL };
