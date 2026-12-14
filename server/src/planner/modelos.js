"use strict";
/** Fase 8: modelos prontos do Planner (ata de reunião, pauta, plano de visita, lista de pedidos). */
const hoje = () => new Date().toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
const b = (tipo, texto = "", extra = {}) => ({ tipo, texto, ...extra });

const MODELOS = {
  ata: {
    nome: "Ata de reunião", descricao: "Participantes, pauta, o que foi discutido e encaminhamentos.",
    titulo: () => `Ata de reunião — ${hoje()}`,
    blocos: () => [
      b("paragrafo", "Data: __/__/____ às __h__ · Local: "),
      b("paragrafo", "Participantes: (digite @ para citar munícipes)"),
      b("titulo2", "Pauta"), b("numerada"),
      b("titulo2", "O que foi discutido"), b("paragrafo"),
      b("titulo2", "Encaminhamentos"), b("checklist", "", { feito: false }),
      b("paragrafo", "Cada encaminhamento pode virar demanda (botão no item)."),
      b("titulo2", "Próxima reunião"), b("paragrafo", "Data: __/__/____ (escreva a data e ela aparece na Agenda)"),
    ],
  },
  pauta: {
    nome: "Pauta", descricao: "Assuntos de uma reunião ou sessão, com responsáveis e documentos de apoio.",
    titulo: () => `Pauta — ${hoje()}`,
    blocos: () => [
      b("paragrafo", "Reunião de __/__/____ às __h__"),
      b("titulo2", "Objetivo"), b("paragrafo"),
      b("titulo2", "Assuntos"), b("numerada"),
      b("titulo2", "Responsáveis"), { tipo: "tabela", linhas: [["Assunto", "Responsável", "Prazo"], ["", "", ""]] },
      b("titulo2", "Documentos de apoio"), b("lista", "(digite # para citar um documento ou demanda)"),
    ],
  },
  visita: {
    nome: "Plano de visita", descricao: "Roteiro de visita a bairro: quem encontrar, o que levar e pedidos recebidos.",
    titulo: () => "Plano de visita — bairro",
    blocos: () => [
      b("paragrafo", "Data: __/__/____ às __h__ · Bairro: "),
      b("titulo2", "Objetivo"), b("paragrafo"),
      b("titulo2", "Roteiro"), b("numerada"),
      b("titulo2", "Pessoas a encontrar"), b("lista", "(digite @ para citar munícipes ou lideranças cadastradas)"),
      b("titulo2", "Levar"), b("checklist", "Material informativo", { feito: false }),
      b("titulo2", "Pedidos recebidos na visita"), b("checklist", "", { feito: false }),
    ],
  },
  pedidos: {
    nome: "Lista de pedidos", descricao: "Pedidos recolhidos (reunião, evento, rua) para triar e virar demanda.",
    titulo: () => `Lista de pedidos — ${hoje()}`,
    blocos: () => [
      b("paragrafo", "Origem dos pedidos (evento, reunião, visita): "),
      { tipo: "tabela", linhas: [["Pedido", "Quem pediu", "Bairro", "Situação"], ["", "", "", ""]] },
      b("titulo2", "Para virar demanda"), b("checklist", "", { feito: false }),
    ],
  },
};

module.exports = MODELOS;
