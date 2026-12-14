"use strict";
/** Checagem de permissões (matriz perfil × módulo × ação guardada em permissoes_perfil). */
const config = require("./config");
const { db, transacao } = require("./db");
const { ACOES, MODULOS, PERFIS } = require("./permissoes-padrao");

let cache = null;
function matriz() {
  if (!cache) cache = new Set(db.prepare("SELECT perfil, modulo, acao FROM permissoes_perfil").all()
    .map((x) => `${x.perfil}|${x.modulo}|${x.acao}`));
  return cache;
}

/** Módulo desligado por configuração (ex.: Eleições) não aparece nem responde para ninguém. */
const moduloLigado = (modulo) => !MODULOS[modulo]?.flag || !!config.modulosLigados[modulo];

function pode(usuario, modulo, acao) {
  if (!usuario || !MODULOS[modulo] || !ACOES.includes(acao) || !moduloLigado(modulo)) return false;
  if (usuario.perfil === "titular") return true; // o titular nunca fica trancado fora
  return matriz().has(`${usuario.perfil}|${modulo}|${acao}`);
}

/** { modulo: [acoes] } do usuário, para o painel montar menu e botões. */
function permissoesDoUsuario(usuario) {
  const out = {};
  for (const m of Object.keys(MODULOS)) {
    const acoes = ACOES.filter((a) => pode(usuario, m, a));
    if (acoes.length) out[m] = acoes;
  }
  return out;
}

/** Matriz completa (para a tela Equipe → Permissões). */
function matrizCompleta() {
  const out = {};
  for (const perfil of Object.keys(PERFIS)) {
    out[perfil] = {};
    for (const m of Object.keys(MODULOS)) out[perfil][m] = ACOES.filter((a) => perfil === "titular" || matriz().has(`${perfil}|${m}|${a}`));
  }
  return out;
}

/** Substitui a matriz de um perfil (o titular não é editável). Retorna { antes, depois }. */
function salvarPerfil(perfil, modulos) {
  if (!PERFIS[perfil] || perfil === "titular") throw Object.assign(new Error("Perfil inválido."), { status: 422 });
  const antes = matrizCompleta()[perfil];
  transacao(() => {
    db.prepare("DELETE FROM permissoes_perfil WHERE perfil = ?").run(perfil);
    const ins = db.prepare("INSERT INTO permissoes_perfil (perfil, modulo, acao) VALUES (?, ?, ?)");
    for (const [m, acoes] of Object.entries(modulos || {})) {
      if (!MODULOS[m] || !Array.isArray(acoes)) continue;
      for (const a of new Set(acoes)) if (ACOES.includes(a)) ins.run(perfil, m, a);
    }
  });
  cache = null;
  return { antes, depois: matrizCompleta()[perfil] };
}

module.exports = { pode, permissoesDoUsuario, matrizCompleta, salvarPerfil, moduloLigado };
