"use strict";
/**
 * Portal de Demandas — servidor HTTP (Node.js >= 22.5, sem dependências externas).
 *
 * Público:  GET  /                      formulário (pasta public/)
 *           POST /api/demandas          recebe a demanda → protocolo
 *           GET  /api/protocolo/:p      consulta pública (exige 4 últimos dígitos do WhatsApp)
 * Login:    /api/auth/*                 entrar, 2º passo, sair, trocar senha, 2FA
 * Gabinete: GET  /painel/               painel (as telas pedem login; os dados vêm da API)
 *           /api/painel/*               cada rota exige módulo + ação (src/rotas/registro.js)
 */
const http = require("node:http");
const config = require("./config");
const { db } = require("./db");
const H = require("./http");
const A = require("./auth");
const fila = require("./fila");
const ia = require("./documentos/redacao-ia");
const { roteador, ROTAS_PAINEL } = require("./rotas/registro");

require("./rotas/publico");
require("./rotas/auth");
require("./rotas/demandas");
require("./rotas/equipe");
require("./rotas/municipes");
require("./rotas/cadastros");
require("./rotas/agenda");
require("./rotas/mandato");
require("./rotas/documentos");
require("./rotas/inicio");
require("./rotas/mapa");
require("./rotas/planner");
require("./rotas/camara");
require("./rotas/emendas");
require("./rotas/assistente");
require("./rotas/posts");
require("./rotas/suporte");

const servidor = http.createServer(async (req, res) => {
  H.cabecalhosSeguranca(res);
  const caminho = new URL(req.url, "http://x").pathname;
  try {
    if (caminho.startsWith("/api/")) H.verificarOrigem(req);

    let usuario = null;
    if (caminho.startsWith("/api/painel")) {
      usuario = A.usuarioDaSessao(H.lerCookies(req)[A.COOKIE]);
      if (!usuario) throw new H.ErroHttp(401, "Sua sessão terminou. Entre de novo.");
      if (usuario.pendencias.length) {
        const e = new H.ErroHttp(403, "Conclua a configuração da sua conta antes de usar o painel.");
        e.pendencias = usuario.pendencias; throw e;
      }
    }

    const rota = roteador.resolver(req.method, caminho);
    if (rota) return await rota.fn(req, res, rota.params, usuario);

    if (req.method === "GET" || req.method === "HEAD") {
      if (caminho === "/painel") { res.writeHead(301, { Location: "/painel/" }); return res.end(); }
      if (caminho.startsWith("/painel/") && H.servirEstatico(config.pastas.painel, req, res, "/painel")) return;
      if (!caminho.startsWith("/api/") && !caminho.startsWith("/painel/") && H.servirEstatico(config.pastas.publico, req, res)) return;
    }
    throw new H.ErroHttp(404, "Não encontrado.");
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500) console.error(`[erro] ${req.method} ${caminho}`, err);
    if (!res.headersSent) H.json(res, status, { erro: status >= 500 ? "Erro interno. Tente novamente em instantes." : err.message,
      campos: err.campos, pendencias: err.pendencias, existente: err.existente });
    else res.end();
  }
});

/** Prepara o banco (demonstração e primeiro usuário) e liga a fila. */
function iniciar() {
  require("./usuarios").garantirUsuariosIniciais();
  require("./demonstracao").popularSeVazio();
  fila.iniciar();
  fila.processar().catch(console.error);
  require("./integracoes/google-agenda").iniciarAgendador();
  require("./mapa/mapa").garantirBairros();
  require("./mapa/geocodificador").iniciarGeocodificador();
  require("./camara/camara").iniciarAgendador();
  require("./assistente/assistente").iniciarLimpeza();
}

if (require.main === module) {
  iniciar();
  servidor.listen(config.porta, () => {
    console.log(`Portal de Demandas no ar em ${config.urlPublica} (porta ${config.porta})`);
    console.log(`WhatsApp: ${config.whatsapp.provedor} · E-mail: ${config.email.provedor} · Webhook gabinete: ${config.gabinete.webhookUrl ? "ativo" : "desligado"}`);
    console.log(`Indicação: redação ${ia.ativa() ? `por IA (${config.ia.modelo})` : "padrão"} · mapa ${config.mapa.ativo ? "ligado" : "desligado"}`);
    console.log(`Mapa: endereços → pontos ${config.mapa.geocodificar ? "ligado" : "desligado (MAPA_GEOCODIFICAR=0)"}`);
    console.log(`Google Agenda: ${require("./integracoes/google-agenda").ativo() ? "configurado" : "desligado (GOOGLE_CLIENT_ID)"}`);
  });
  const encerrar = () => servidor.close(() => { db.close(); process.exit(0); });
  process.on("SIGTERM", encerrar); process.on("SIGINT", encerrar);
}

module.exports = { servidor, iniciar, ROTAS_PAINEL };
