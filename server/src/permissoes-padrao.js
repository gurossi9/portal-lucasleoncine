"use strict";
/**
 * Módulos, ações e a matriz de permissões inicial de cada perfil.
 * A matriz fica no banco (permissoes_perfil) e o Titular pode alterá-la em Equipe → Permissões.
 * Mudou a matriz padrão? Crie uma migração que insira as linhas novas (INSERT OR IGNORE).
 */
const ACOES = ["ver", "criar", "editar", "excluir", "exportar"];
const ACOES_NOME = { ver: "Ver", criar: "Criar", editar: "Editar", excluir: "Excluir", exportar: "Exportar" };

/** grupo = seção do menu lateral (null = não aparece no menu). fase = fase do plano em que o módulo chega. */
const MODULOS = {
  painel:     { nome: "Painel", grupo: "Atendimento", fase: 1 },
  assistente: { nome: "Assistente", grupo: "Atendimento", fase: 11 },
  demandas:   { nome: "Demandas", grupo: "Atendimento", fase: 1 },
  municipes:  { nome: "Munícipes", grupo: "Atendimento", fase: 2 },
  mapa:       { nome: "Mapa", grupo: "Atendimento", fase: 7 },
  agenda:     { nome: "Agenda", grupo: "Mandato", fase: 5 },
  planner:    { nome: "Planner", grupo: "Mandato", fase: 8 },
  documentos: { nome: "Documentos", grupo: "Mandato", fase: 4 },
  camara:     { nome: "Na Câmara", grupo: "Mandato", fase: 9 },
  eleicoes:   { nome: "Eleições", grupo: "Mandato", fase: 13, flag: "MODULO_ELEICOES" },
  prestacao:  { nome: "Prestação de contas", grupo: "Mandato", fase: 10 },
  equipe:     { nome: "Equipe", grupo: "Gestão", fase: 1 },
  mandato:    { nome: "Dados do mandato", grupo: "Gestão", fase: 3 },
  auditoria:  { nome: "Auditoria", grupo: null, fase: 1 },
  liderancas: { nome: "Lideranças", grupo: null, fase: 7 },
  emendas:    { nome: "Emendas", grupo: null, fase: 10 },
  posts:      { nome: "Posts e stories", grupo: "Mandato", fase: 12 },
  suporte:    { nome: "Suporte", grupo: null, fase: 13 },
};

const PERFIS = {
  titular:  { nome: "Titular" },
  chefe:    { nome: "Chefe de gabinete" },
  assessor: { nome: "Assessor" },
  recepcao: { nome: "Recepção" },
};

const tudo = () => [...ACOES];
const de = (lista, acoes) => Object.fromEntries(lista.map((m) => [m, [...acoes]]));

const PERMISSOES_PADRAO = {
  // O Titular sempre tem tudo (garantido também no código; não dá para se trancar fora).
  titular: Object.fromEntries(Object.keys(MODULOS).map((m) => [m, tudo()])),
  // Tudo, exceto mudar o Titular e editar a matriz de permissões (regras no código de usuários).
  chefe: Object.fromEntries(Object.keys(MODULOS).map((m) => [m, tudo()])),
  assessor: {
    ...de(["demandas", "municipes", "agenda", "planner", "documentos", "mapa"], ACOES),
    ...de(["liderancas", "posts"], ["ver", "criar", "editar"]),
    ...de(["painel", "camara", "prestacao", "emendas"], ["ver"]),
    ...de(["assistente", "suporte"], ["ver", "criar"]),
  },
  recepcao: {
    ...de(["demandas", "municipes"], ["ver", "criar"]),
    ...de(["painel", "agenda"], ["ver"]),
    ...de(["suporte"], ["ver", "criar"]),
  },
};

module.exports = { ACOES, ACOES_NOME, MODULOS, PERFIS, PERMISSOES_PADRAO };
