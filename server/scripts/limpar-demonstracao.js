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
const reais = db.prepare("SELECT COUNT(*) n FROM demandas WHERE demo = 0").get().n;

console.log(`Demandas de demonstração: ${demandas.length} · usuários de demonstração: ${usuarios.length} (${usuarios.map((u) => u.login).join(", ") || "nenhum"})`);
console.log(`Demandas reais (não serão tocadas): ${reais}`);
if (!confirmar) { console.log("\nNada foi apagado. Para apagar, rode de novo com --confirmar."); process.exit(0); }

const dentroDosDados = (rel) => {
  if (!rel) return null;
  const abs = path.resolve(config.pastas.dados, rel);
  return abs.startsWith(path.resolve(config.pastas.dados) + path.sep) ? abs : null;
};

transacao(() => {
  db.prepare("DELETE FROM demandas WHERE demo = 1").run(); // histórico e tarefas saem junto (ON DELETE CASCADE)
  db.prepare("DELETE FROM sessoes WHERE usuario_id IN (SELECT id FROM usuarios WHERE demo = 1)").run();
  db.prepare("UPDATE auditoria SET usuario_id = NULL WHERE usuario_id IN (SELECT id FROM usuarios WHERE demo = 1)").run();
  db.prepare("DELETE FROM usuarios WHERE demo = 1").run();
  // Sem nenhuma demanda real, a numeração recomeça: o primeiro protocolo real será LL-AAAA-000001.
  if (reais === 0) db.prepare("DELETE FROM numeracoes WHERE tipo = 'protocolo'").run();
  db.prepare("INSERT INTO auditoria (acao, detalhe) VALUES ('sistema.limpar_demonstracao', ?)")
    .run(`${demandas.length} demandas e ${usuarios.length} usuários de demonstração apagados`);
});

let arquivos = 0;
for (const d of demandas) for (const rel of [d.foto_arquivo, d.documento_docx, d.documento_pdf]) {
  const abs = dentroDosDados(rel);
  if (abs && fs.existsSync(abs)) { fs.rmSync(abs); arquivos++; }
}
console.log(`\nApagado: ${demandas.length} demandas, ${usuarios.length} usuários, ${arquivos} arquivos.${reais === 0 ? " Numeração de protocolos reiniciada." : ""}`);
console.log("Reinicie o serviço para começar o uso real.");
