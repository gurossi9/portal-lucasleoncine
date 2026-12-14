"use strict";
const path = require("node:path");
const fs = require("node:fs");

const RAIZ = path.resolve(__dirname, "..");
const envPath = process.env.ARQUIVO_ENV || path.join(RAIZ, ".env");
if (fs.existsSync(envPath)) process.loadEnvFile(envPath);

const e = (k, padrao = "") => (process.env[k] ?? padrao).toString().trim();
const bool = (k, padrao = "0") => ["1", "true", "sim", "yes"].includes(e(k, padrao).toLowerCase());
const num = (k, padrao) => Number(e(k, String(padrao)));

const config = {
  raiz: RAIZ,
  // PORT é a variável usada por serviços de hospedagem (Render, Railway…); tem prioridade sobre PORTA.
  porta: Number(process.env.PORT) || num("PORTA", 3000),
  urlPublica: e("URL_PUBLICA", process.env.RENDER_EXTERNAL_URL || "http://localhost:3000").replace(/\/$/, ""),
  confiarProxy: bool("CONFIAR_PROXY"),
  ambiente: e("NODE_ENV", "development"),
  // Preenche o painel com demandas fictícias quando o banco está vazio (apresentações). Nunca ligue em uso real.
  dadosDemonstracao: bool("DADOS_DEMONSTRACAO"),
  // Módulos que ficam desligados até decisão do gabinete (MODULO_ELEICOES=1 liga).
  modulosLigados: { eleicoes: bool("MODULO_ELEICOES") },

  pastas: {
    publico: path.join(RAIZ, "..", "public"),
    painel: path.join(RAIZ, "..", "painel"),
    dados: path.resolve(RAIZ, e("PASTA_DADOS", "dados")),
    templates: path.join(RAIZ, "templates"),
    scripts: path.join(RAIZ, "scripts"),
  },

  vereador: {
    nome: e("VEREADOR_NOME", "Lucas Leoncine"),
    cargo: e("VEREADOR_CARGO", "Vereador"),
    camara: e("CAMARA_NOME", "Câmara Municipal de Americana"),
    cidade: e("CIDADE", "Americana"),
    uf: e("UF", "SP"),
    prefixoProtocolo: e("PREFIXO_PROTOCOLO", "LL"),
    whatsappGabinete: e("WHATSAPP_GABINETE", "5519999845200"),
  },

  painel: {
    usuario: e("PAINEL_USUARIO", "gabinete"),
    senha: e("PAINEL_SENHA", ""),
  },

  seguranca: {
    segredoIp: e("SEGREDO_IP", "troque-este-segredo"),
    // cifra os segredos do 2FA; sem SEGREDO_APP, usa o SEGREDO_IP (que o Render gera sozinho)
    segredoApp: e("SEGREDO_APP", e("SEGREDO_IP", "troque-este-segredo")),
    limiteEnviosPorIp: num("LIMITE_ENVIOS_POR_IP", 8),
    janelaLimiteMin: num("JANELA_LIMITE_MIN", 15),
    fotoMaxMB: num("FOTO_MAX_MB", 10),
  },

  gabinete: {
    webhookUrl: e("GABINETE_WEBHOOK_URL"),
    segredo: e("GABINETE_WEBHOOK_SEGREDO"),
    enviarFotoBase64: bool("GABINETE_ENVIAR_FOTO_BASE64"),
    timeoutMs: num("GABINETE_TIMEOUT_MS", 15000),
  },

  documento: {
    modelo: path.resolve(RAIZ, e("INDICACAO_MODELO", "templates/indicacao.docx")),
    gerarPdf: bool("INDICACAO_GERAR_PDF", "1"),
    python: e("PYTHON_BIN", "python3"),
    soffice: e("SOFFICE_BIN", "soffice"),
  },

  /** Mapa de localização na Indicação (padrão: satélite Esri; ver scripts/mapa_local.py). Desligue com MAPA_INDICACAO=0. */
  // Fase 10: início do mandato atual (período "Mandato" da prestação de contas)
  prestacao: { mandatoInicio: e("MANDATO_INICIO", "2025-01-01") },

  // Fase 9: Na Câmara. A Câmara de Americana publica no SISCAM (SINO Informática); "manual" = só importação por CSV.
  camara: {
    fonte: e("CAMARA_FONTE", "siscam"),
    siscamUrl: e("CAMARA_SISCAM_URL", "https://americana.siscam.com.br").replace(/\/+$/, ""),
    vereadorId: e("CAMARA_VEREADOR_ID", "3691"),          // id do vereador no SISCAM (/Vereadores/Vereador/3691)
    nomeParlamentar: e("CAMARA_NOME_PARLAMENTAR", "LUCAS LEONCINE"), // como aparece nas chamadas e autorias
    anoInicial: num("CAMARA_ANO_INICIAL", 2025),             // início da legislatura atual
    automatica: bool("CAMARA_IMPORTAR_AUTO", "1"),         // importação diária (também há o botão "Atualizar agora")
    intervaloMs: Math.max(num("CAMARA_INTERVALO_MS", 700), 0), // pausa entre páginas, para não sobrecarregar o site da Câmara
  },

  mapa: {
    ativo: bool("MAPA_INDICACAO", "1"),
    tiles: e("MAPA_TILES_URL"), // vazio = padrão do script (satélite)
    geocoder: e("MAPA_GEOCODER_URL", "https://nominatim.openstreetmap.org/search"),
    contato: e("MAPA_CONTATO", e("EMAIL_REMETENTE", "gabinete")),
    // Fase 7: pontos no mapa do painel a partir dos endereços (só o endereço vai para o serviço). 0 desliga.
    geocodificar: bool("MAPA_GEOCODIFICAR", "1"),
    intervaloMs: Math.max(num("MAPA_GEOCODER_INTERVALO_MS", 1100), 0), // política do Nominatim: no máximo 1 pedido/s
    // mapa de fundo do painel (precisa ser liberado no CSP; ver http.js)
    painelTiles: e("MAPA_PAINEL_TILES_URL", "https://tile.openstreetmap.org/{z}/{x}/{y}.png"),
    painelCredito: e("MAPA_PAINEL_CREDITO", "© colaboradores do OpenStreetMap"),
  },

  /** Redação da Indicação por IA (opcional). Sem chave, usa o texto padrão. */
  ia: {
    // anthropic | openai (qualquer API compatível com /chat/completions) | simulado (testes) | desligado
    provedor: e("IA_PROVEDOR", "desligado").toLowerCase(),
    chave: e("IA_CHAVE", e("ANTHROPIC_API_KEY", e("OPENAI_API_KEY"))),
    modelo: e("IA_MODELO", e("IA_PROVEDOR").toLowerCase() === "openai" ? "gpt-4o-mini" : "claude-sonnet-5-5"),
    url: e("IA_URL", e("IA_PROVEDOR").toLowerCase() === "openai" ? "https://api.openai.com/v1/chat/completions" : "https://api.anthropic.com/v1/messages"),
    timeoutMs: num("IA_TIMEOUT_MS", 60000),
    prompt: path.resolve(RAIZ, e("IA_PROMPT", "templates/prompt-indicacao.md")),
  },

  /** Google Agenda (OAuth 2.0, escopo só de eventos). Sem GOOGLE_CLIENT_ID, o botão "Conectar" fica desligado. */
  google: {
    clienteId: e("GOOGLE_CLIENT_ID"),
    segredo: e("GOOGLE_CLIENT_SECRET"),
    authUrl: e("GOOGLE_AUTH_URL", "https://accounts.google.com/o/oauth2/v2/auth"),
    tokenUrl: e("GOOGLE_TOKEN_URL", "https://oauth2.googleapis.com/token"),
    revokeUrl: e("GOOGLE_REVOKE_URL", "https://oauth2.googleapis.com/revoke"),
    apiUrl: e("GOOGLE_AGENDA_API_URL", "https://www.googleapis.com/calendar/v3"),
    escopo: "https://www.googleapis.com/auth/calendar.events",
    sincronizarMin: num("GOOGLE_SINCRONIZAR_MIN", 15),
  },

  whatsapp: {
    provedor: e("WHATSAPP_PROVEDOR", "desligado").toLowerCase(), // meta | zapi | evolution | desligado
    meta: {
      token: e("META_WA_TOKEN"),
      phoneNumberId: e("META_WA_PHONE_NUMBER_ID"),
      versao: e("META_WA_VERSAO", "v21.0"),
      idioma: e("META_WA_IDIOMA", "pt_BR"),
      templateConfirmacao: e("META_WA_TEMPLATE_CONFIRMACAO", "confirmacao_demanda"),
      templateStatus: e("META_WA_TEMPLATE_STATUS", "atualizacao_demanda"),
    },
    zapi: { instancia: e("ZAPI_INSTANCIA"), token: e("ZAPI_TOKEN"), clientToken: e("ZAPI_CLIENT_TOKEN") },
    evolution: { url: e("EVOLUTION_URL").replace(/\/$/, ""), instancia: e("EVOLUTION_INSTANCIA"), apiKey: e("EVOLUTION_API_KEY") },
    notificarMudancaStatus: bool("NOTIFICAR_MUDANCA_STATUS", "1"),
  },

  email: {
    provedor: e("EMAIL_PROVEDOR", "desligado").toLowerCase(), // brevo | resend | smtp | desligado
    remetente: e("EMAIL_REMETENTE", "gabinete@exemplo.com.br"),
    remetenteNome: e("EMAIL_REMETENTE_NOME", "Gabinete Vereador Lucas Leoncine"),
    apiKey: e("EMAIL_API_KEY"),
    smtp: { host: e("SMTP_HOST"), porta: num("SMTP_PORTA", 587), usuario: e("SMTP_USUARIO"), senha: e("SMTP_SENHA") },
    copiaGabinete: e("EMAIL_COPIA_GABINETE"), // recebe aviso de cada nova demanda
  },
};

fs.mkdirSync(config.pastas.dados, { recursive: true });
module.exports = config;
