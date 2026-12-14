"use strict";
/** Fase 13: Eleições (estrutura desligada por padrão), Suporte (chamados, avisos, e-mail opcional) e CanalMensagem único. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { ambienteTemporario } = require("./ambiente");
ambienteTemporario({ CAMARA_FONTE: "manual", MAPA_GEOCODIFICAR: "0", EMAIL_PROVEDOR: "brevo", SUPORTE_EMAIL: "suporte@exemplo.org" });
const { servidor } = require("../src/index");
const { db } = require("../src/db");
const config = require("../src/config");
const Auth = require("../src/auth");
const U = require("../src/usuarios");
const S = require("../src/suporte");
const Canal = require("../src/canal-mensagem");
const { permissoesDoUsuario } = require("../src/permissoes");

let base, titular, assessor, recepcao;
test.before(async () => {
  const novo = (nome, login, perfil) => U.buscar(Number(db.prepare("INSERT INTO usuarios (nome, login, senha_hash, perfil, deve_trocar_senha, totp_ativo) VALUES (?,?,?,?,0,?)")
    .run(nome, login, Auth.hashSenha("senha-muito-boa-123"), perfil, perfil === "titular" ? 1 : 0).lastInsertRowid));
  titular = novo("Lucas", "lucas", "titular"); assessor = novo("Caio", "caio", "assessor"); recepcao = novo("Rita", "rita", "recepcao");
  for (const u of [titular, assessor, recepcao]) u.cookie = "sessao=" + Auth.criarSessao(u.id, {}).token;
  await new Promise((ok) => servidor.listen(0, "127.0.0.1", ok));
  base = `http://127.0.0.1:${servidor.address().port}`;
});
test.after(() => servidor.close());
const req = (u, metodo, url, corpo) => fetch(base + url, { method: metodo, headers: { Cookie: u.cookie, Origin: base, "Content-Type": "application/json" },
  body: corpo ? JSON.stringify(corpo) : undefined });

test("Eleições: desligado por padrão (nem o Titular acessa, não aparece no menu); ligado, só a estrutura sem funções", async () => {
  assert.equal(config.modulosLigados.eleicoes, false);
  assert.equal(permissoesDoUsuario(titular).eleicoes, undefined);
  let r = await req(titular, "GET", "/api/painel/eleicoes");
  assert.equal(r.status, 403);
  config.modulosLigados.eleicoes = true;
  try {
    r = await req(titular, "GET", "/api/painel/eleicoes");
    assert.equal(r.status, 200);
    const e = await r.json();
    assert.deepEqual(e.funcoes, []);
    r = await req(recepcao, "GET", "/api/painel/eleicoes");
    assert.equal(r.status, 403, "recepção não tem Eleições nem ligado");
  } finally { config.modulosLigados.eleicoes = false; }
});

test("Suporte: qualquer perfil abre; cada um vê os seus; Titular vê todos, responde e avisa o autor; e-mail opcional", async () => {
  const enviados = [];
  const c = await S.abrir({ tipo: "problema", assunto: "PDF não baixa", mensagem: "Cliquei em Exportar PDF e nada.", pagina: "#/demandas/LL-2026-000123" }, recepcao,
    { enviarEmail: async (m) => { enviados.push(m); return { id: "x" }; } });
  assert.equal(c.status, "aberto");
  assert.equal(c.pagina, "#/demandas/…", "protocolo não vai para o chamado");
  assert.equal(enviados.length, 1);
  assert.equal(enviados[0].para, "suporte@exemplo.org");
  assert.match(enviados[0].assunto, /Problema: PDF não baixa/);
  assert.ok(db.prepare("SELECT 1 FROM avisos WHERE usuario_id = ? AND tipo = 'suporte'").get(titular.id), "quem atende recebe aviso");
  await assert.rejects(S.abrir({ assunto: "x", mensagem: "curta" }, recepcao), (e) => e.status === 422);

  // outra pessoa sem atender não vê
  assert.throws(() => S.buscar(c.id, assessor), (e) => e.status === 404);
  assert.equal(S.listar(assessor).length, 0);
  assert.equal(S.listar(titular).length, 1);

  // e-mail falhando não impede o chamado
  const c2 = await S.abrir({ assunto: "Sugestão de tela", mensagem: "Seria bom filtrar por mês." , tipo: "sugestao" }, assessor,
    { enviarEmail: async () => { throw new Error("fora do ar"); } });
  assert.equal(c2.email_enviado, false);

  // rotas: recepção cria, não responde; Titular responde e o autor é avisado
  let r = await req(recepcao, "POST", "/api/painel/suporte", { tipo: "duvida", assunto: "Como anexar foto?", mensagem: "Onde fica o botão de foto na demanda?" });
  assert.equal(r.status, 201);
  r = await req(recepcao, "PATCH", `/api/painel/suporte/${c.id}`, { resposta: "eu mesma" });
  assert.equal(r.status, 403);
  r = await req(titular, "PATCH", `/api/painel/suporte/${c.id}`, { resposta: "Corrigido: era o bloqueador de pop-up.", status: "aberto" });
  assert.equal(r.status, 200);
  const resp = await r.json();
  assert.equal(resp.status, "respondido");
  assert.equal(resp.respondido_por_nome, "Lucas");
  assert.ok(db.prepare("SELECT 1 FROM avisos WHERE usuario_id = ? AND link = ?").get(recepcao.id, `#/suporte/${c.id}`));
  r = await req(recepcao, "GET", "/api/painel/suporte");
  const lista = await r.json();
  assert.equal(lista.atende, false);
  assert.equal(lista.chamados.length, 2);
  assert.ok(db.prepare("SELECT 1 FROM auditoria WHERE acao = 'suporte.responder'").get());

  // limite: 5 chamados em 10 minutos
  for (let i = 0; i < 3; i++) await S.abrir({ assunto: `Teste ${i}`, mensagem: "mensagem de teste" }, recepcao, { enviarEmail: async () => ({}) });
  await assert.rejects(S.abrir({ assunto: "Mais um", mensagem: "mensagem de teste" }, recepcao), (e) => e.status === 429);
});

test("CanalMensagem: único ponto que monta link de WhatsApp; canal ainda não pronto cai no wa.me", () => {
  assert.equal(Canal.escolher("oficial").nome, "wa.me");
  assert.equal(Canal.escolher("inexistente").nome, "wa.me");
  assert.equal(Canal.CanalMensagem.conversa("5519988887777"), "https://wa.me/5519988887777");
  assert.equal(Canal.CanalMensagem.conversa("1934612233"), null, "fixo não tem WhatsApp");
  assert.throws(() => Canal.CanalMensagem.preparar("1934612233", "oi"), (e) => e.status === 422);
  // nenhum outro arquivo do servidor ou do painel monta "wa.me/" por conta própria
  const raiz = path.join(__dirname, "..", "..");
  const arquivos = [];
  const andar = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, f.name);
    if (f.isDirectory() && !["node_modules", "vendor", "dados", "testes"].includes(f.name)) andar(p);
    else if (f.name.endsWith(".js")) arquivos.push(p);
  } };
  andar(path.join(raiz, "server", "src")); andar(path.join(raiz, "painel"));
  const fora = arquivos.filter((a) => !a.endsWith("canal-mensagem.js") && /wa\.me\/\$\{|["'`]https:\/\/wa\.me\//.test(fs.readFileSync(a, "utf8")));
  assert.deepEqual(fora, []);
});
