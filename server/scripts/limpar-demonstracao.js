"use strict";
/**
 * Apaga TODOS os dados de demonstração (demandas fictícias, arquivos delas, usuários e sessões
 * de demonstração) antes de começar o uso real. Dados reais (demo = 0) nunca são tocados.
 *
 * Passo a passo para o uso de verdade:
 *   1. No Render (ou no .env), apague a variável DADOS_DEMONSTRACAO (ou deixe = 0).
 *   2. Rode:  npm run limpar-demonstracao -- --confirmar
 *   3. Reinicie o serviço. Se não houver nenhum usuário real, o Titular é criado de novo
 *      a partir de PAINEL_USUARIO/PAINEL_SENHA e será obrigado a trocar a senha e ativar o 2FA.
 */
const fs = require("node:fs");
const path = require("node:path");
const config = require("../src/config");
const { db, transacao } = require("../src/db");

const confirmar = process.argv.includes("--confirmar");
if (config.dadosDemonstracao) {
  console.error("DADOS_DEMONSTRACAO ainda está ligado. Desligue a variável primeiro (senão as demandas fictícias voltam na próxima partida).");
  process.exit(1);
}

const demandas = db.prepare("SELECT id, protocolo, foto_arquivo, documento_docx, documento_pdf FROM demandas WHERE demo = 1").all();
const usuarios = db.prepare("SELECT id, login FROM usuarios WHERE demo = 1").all();
const fotosExtras = db.prepare("SELECT arquivo FROM demanda_fotos WHERE demanda_id IN (SELECT id FROM demandas WHERE demo = 1)").all().map((f) => f.arquivo);
const municipes = db.prepare("SELECT COUNT(*) n FROM municipes WHERE demo = 1").get().n;
const pedidos = db.prepare("SELECT COUNT(*) n FROM pedidos_agenda WHERE demo = 1").get().n;
const pedidosReais = db.prepare("SELECT COUNT(*) n FROM pedidos_agenda WHERE demo = 0").get().n;
const reais = db.prepare("SELECT COUNT(*) n FROM demandas WHERE demo = 0").get().n;
const compromissos = db.prepare("SELECT COUNT(*) n FROM compromissos WHERE demo = 1").get().n;
const liderancas = db.prepare("SELECT COUNT(*) n FROM liderancas WHERE demo = 1").get().n;
const paginas = db.prepare("SELECT COUNT(*) n FROM planner_paginas WHERE demo = 1").get().n;
const emendas = db.prepare("SELECT COUNT(*) n FROM emendas WHERE demo = 1").get().n;
const posts = db.prepare("SELECT COUNT(*) n FROM posts WHERE demo = 1").get().n;
const imagensPosts = db.prepare("SELECT arquivo FROM posts_imagens WHERE post_id IN (SELECT id FROM posts WHERE demo = 1)").all().map((i) => i.arquivo);
const documentos = db.prepare("SELECT id, arquivo_docx, arquivo_pdf FROM documentos WHERE demo = 1").all();
const tiposDocReais = new Set(db.prepare("SELECT DISTINCT tipo FROM documentos WHERE demo = 0").all().map((r) => r.tipo));

console.log(`Demandas de demonstração: ${demandas.length} · munícipes: ${municipes} · pedidos de agenda: ${pedidos} · documentos: ${documentos.length} · compromissos: ${compromissos} · lideranças: ${liderancas} · páginas do planner: ${paginas} · emendas: ${emendas} · artes (posts): ${posts} · usuários de demonstração: ${usuarios.length} (${usuarios.map((u) => u.login).join(", ") || "nenhum"})`);
console.log(`Demandas reais (não serão tocadas): ${reais}`);
if (!confirmar) { console.log("\nNada foi apagado. Para apagar, rode de novo com --confirmar."); process.exit(0); }

const dentroDosDados = (rel) => {
  if (!rel) return null;
  const abs = path.resolve(config.pastas.dados, rel);
  return abs.startsWith(path.resolve(config.pastas.dados) + path.sep) ? abs : null;
};

transacao(() => {
  db.prepare("DELETE FROM planner_paginas WHERE demo = 1").run(); // vínculos e datas saem junto (ON DELETE CASCADE)
  // páginas reais que citavam algo de demonstração perdem só o vínculo (o texto fica como está)
  for (const [tipo, tabela] of [["municipe", "municipes"], ["demanda", "demandas"], ["documento", "documentos"]])
    db.prepare(`DELETE FROM planner_vinculos WHERE tipo = ? AND ref_id IN (SELECT id FROM ${tabela} WHERE demo = 1)`).run(tipo);
  db.prepare("DELETE FROM compromissos WHERE demo = 1").run();
  db.prepare("DELETE FROM documentos WHERE demo = 1").run(); // vínculos com demandas saem junto
  db.prepare("DELETE FROM demandas WHERE demo = 1").run(); // histórico, tarefas, fotos, passos e mensagens saem junto (ON DELETE CASCADE)
  db.prepare("DELETE FROM pedidos_agenda WHERE demo = 1").run();
  // lideranças de demonstração: munícipes reais que elas "trouxeram" (não deveria haver) só perdem o vínculo
  db.prepare("UPDATE municipes SET indicado_por_lideranca_id = NULL WHERE indicado_por_lideranca_id IN (SELECT id FROM liderancas WHERE demo = 1)").run();
  db.prepare("DELETE FROM liderancas WHERE demo = 1").run();
  db.prepare("DELETE FROM posts WHERE demo = 1").run(); // fotos enviadas saem junto (ON DELETE CASCADE); os arquivos, abaixo
  db.prepare("DELETE FROM emendas WHERE demo = 1").run(); // histórico sai junto (ON DELETE CASCADE)
  db.prepare("UPDATE liderancas SET municipe_id = NULL WHERE municipe_id IN (SELECT id FROM municipes WHERE demo = 1)").run();
  db.prepare("DELETE FROM municipes WHERE demo = 1").run();
  db.prepare("DELETE FROM sessoes WHERE usuario_id IN (SELECT id FROM usuarios WHERE demo = 1)").run();
  db.prepare("UPDATE auditoria SET usuario_id = NULL WHERE usuario_id IN (SELECT id FROM usuarios WHERE demo = 1)").run();
  db.prepare("DELETE FROM usuarios WHERE demo = 1").run();
  // Sem nenhuma demanda real, a numeração recomeça: o primeiro protocolo real será LL-AAAA-000001.
  if (reais === 0) db.prepare("DELETE FROM numeracoes WHERE tipo = 'protocolo'").run();
  if (pedidosReais === 0) db.prepare("DELETE FROM numeracoes WHERE tipo = 'pedido_agenda'").run();
  for (const t of ["indicacao", "requerimento", "mocao", "projeto_lei", "oficio"])
    if (!tiposDocReais.has(t)) db.prepare("DELETE FROM numeracoes WHERE tipo = ?").run(`doc_${t}`);
  db.prepare("INSERT INTO auditoria (acao, detalhe) VALUES ('sistema.limpar_demonstracao', ?)")
    .run(`${demandas.length} demandas, ${municipes} munícipes, ${pedidos} pedidos de agenda, ${documentos.length} documentos, ${compromissos} compromissos e ${usuarios.length} usuários de demonstração apagados`);
});

let arquivos = 0;
for (const rel of [...demandas.flatMap((d) => [d.foto_arquivo, d.documento_docx, d.documento_pdf]), ...fotosExtras, ...imagensPosts,
  ...documentos.flatMap((d) => [d.arquivo_docx, d.arquivo_pdf])]) {
  const abs = dentroDosDados(rel);
  if (abs && fs.existsSync(abs)) { fs.rmSync(abs); arquivos++; }
}
console.log(`\nApagado: ${demandas.length} demandas, ${municipes} munícipes, ${pedidos} pedidos de agenda, ${documentos.length} documentos, ${compromissos} compromissos, ${usuarios.length} usuários, ${arquivos} arquivos.${reais === 0 ? " Numeração de protocolos reiniciada." : ""}`);
console.log("Reinicie o serviço para começar o uso real.");
