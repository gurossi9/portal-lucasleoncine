"use strict";
/** Fase 5: agenda (compromissos, prazos no calendário, pedido → compromisso) e Google Agenda com um servidor falso. */
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { ambienteTemporario } = require("./ambiente");

// ---- Google falso: OAuth + API de eventos ----
const google = { eventos: new Map(), seq: 0, tokens: 0, revogados: [], pedidos: [] };
const falso = http.createServer(async (req, res) => {
  let corpo = ""; for await (const p of req) corpo += p;
  const url = new URL(req.url, "http://x");
  google.pedidos.push(`${req.method} ${url.pathname}`);
  const json = (st, j) => { res.writeHead(st, { "Content-Type": "application/json" }); res.end(j === undefined ? "" : JSON.stringify(j)); };
  if (url.pathname === "/token") {
    const f = new URLSearchParams(corpo);
    if (f.get("grant_type") === "authorization_code" && f.get("code") !== "codigo-bom") return json(400, { error: "invalid_grant" });
    google.tokens++;
    return json(200, { access_token: `acesso-${google.tokens}`, expires_in: 3600, refresh_token: f.get("grant_type") === "authorization_code" ? "refresh-secreto-123" : undefined,
      scope: "https://www.googleapis.com/auth/calendar.events" });
  }
  if (url.pathname === "/revoke") { google.revogados.push(new URLSearchParams(corpo).get("token")); return json(200, {}); }
  if (!/^Bearer acesso-/.test(req.headers.authorization || "")) return json(401, { error: { message: "sem token" } });
  const m = url.pathname.match(/^\/calendars\/primary\/events(?:\/(.+))?$/);
  if (!m) return json(404, {});
  const agora = () => new Date(Date.now() + google.seq * 1000).toISOString();
  if (req.method === "GET") return json(200, { summary: "vereador@exemplo.com", items: [...google.eventos.values()] });
  if (req.method === "POST") { const id = `ev${++google.seq}`; const ev = { ...JSON.parse(corpo), id, status: "confirmed", updated: agora() }; google.eventos.set(id, ev); return json(200, ev); }
  const ev = google.eventos.get(decodeURIComponent(m[1]));
  if (!ev) return json(404, {});
  if (req.method === "PATCH") { google.seq++; Object.assign(ev, JSON.parse(corpo), { updated: agora() }); return json(200, ev); }
  if (req.method === "DELETE") { google.seq++; ev.status = "cancelled"; ev.updated = agora(); res.writeHead(204); return res.end(); }
});

let G, Cp, db, uid, eu, base, servidor;
test.before(async () => {
  await new Promise((ok) => falso.listen(0, "127.0.0.1", ok));
  const g = `http://127.0.0.1:${falso.address().port}`;
  ambienteTemporario({ GOOGLE_CLIENT_ID: "cliente-teste", GOOGLE_CLIENT_SECRET: "segredo-teste", GOOGLE_AUTH_URL: `${g}/auth`,
    GOOGLE_TOKEN_URL: `${g}/token`, GOOGLE_REVOKE_URL: `${g}/revoke`, GOOGLE_AGENDA_API_URL: g });
  ({ db } = require("../src/db"));
  const A = require("../src/auth");
  G = require("../src/integracoes/google-agenda");
  Cp = require("../src/compromissos");
  uid = Number(db.prepare("INSERT INTO usuarios (nome, login, senha_hash, perfil) VALUES ('Lucas', 'lucas', ?, 'titular')").run(A.hashSenha("senha-muito-boa-123")).lastInsertRowid);
  eu = { id: uid, nome: "Lucas", login: "lucas" };
  ({ servidor } = require("../src/index"));
  await new Promise((ok) => servidor.listen(0, "127.0.0.1", ok));
  base = `http://127.0.0.1:${servidor.address().port}`;
});
test.after(() => { servidor?.close(); falso.close(); });

const amanha = () => new Date(Date.now() + 864e5).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });

test("compromisso: validações, edição e cancelamento sem apagar a linha", () => {
  assert.throws(() => Cp.criar({ titulo: "x", inicio: "2026-12-20T10:00" }, eu), (e) => e.status === 422);
  assert.throws(() => Cp.criar({ titulo: "Reunião", inicio: "amanhã" }, eu), (e) => e.status === 422);
  assert.throws(() => Cp.criar({ titulo: "Reunião", inicio: "2026-12-20T10:00", fim: "2026-12-20T09:00" }, eu), (e) => e.status === 422);
  const c = Cp.criar({ titulo: "Reunião com a Saúde", inicio: "2026-12-20T10:00", tipo: "vereador" }, eu);
  assert.equal(c.responsavel_id, uid, "sem responsável informado, fica com quem criou");
  const { depois } = Cp.editar(c.id, { dia_inteiro: true }, eu);
  assert.equal(depois.inicio, "2026-12-20"); assert.equal(depois.dia_inteiro, true);
  Cp.cancelar(c.id);
  assert.ok(db.prepare("SELECT cancelado_em FROM compromissos WHERE id = ?").get(c.id).cancelado_em);
  assert.ok(!Cp.eventos({ de: "2026-12-01", ate: "2026-12-31" }).itens.some((e) => e.id === c.id));
});

test("calendário junta compromissos e prazos das demandas em aberto; filtros por pessoa e sem prazos", () => {
  db.prepare(`INSERT INTO demandas (protocolo, nome, whatsapp, bairro, logradouro, categoria, descricao, consentimento_em, prazo, etapa, responsavel_id)
    VALUES ('LL-2026-000050','Ana','5519999990000','Centro','Rua A, 1','limpeza','Lixo', datetime('now'), '2026-12-22', 'em_analise', ?)`).run(uid);
  db.prepare(`INSERT INTO demandas (protocolo, nome, whatsapp, bairro, logradouro, categoria, descricao, consentimento_em, prazo, etapa)
    VALUES ('LL-2026-000051','Bia','5519999990001','Centro','Rua B, 2','limpeza','Lixo', datetime('now'), '2026-12-23', 'resolvido')`).run();
  Cp.criar({ titulo: "Visita ao bairro", inicio: "2026-12-21T09:00", demanda_id: "LL-2026-000050" }, eu);
  const r = Cp.eventos({ de: "2026-12-20", ate: "2026-12-31" });
  assert.ok(r.itens.some((e) => e.categoria === "prazo" && e.demanda_protocolo === "LL-2026-000050"));
  assert.ok(!r.itens.some((e) => e.demanda_protocolo === "LL-2026-000051" && e.categoria === "prazo"), "resolvida não mostra prazo");
  assert.ok(!Cp.eventos({ de: "2026-12-20", ate: "2026-12-31", prazos: "0" }).itens.some((e) => e.categoria === "prazo"));
  assert.equal(Cp.eventos({ de: "2026-12-20", ate: "2026-12-31", pessoa: "vereador" }).itens.length, 0);
  const hist = db.prepare("SELECT nota FROM historico WHERE demanda_id = (SELECT id FROM demandas WHERE protocolo = 'LL-2026-000050')").all();
  assert.ok(hist.some((h) => /Compromisso marcado/.test(h.nota)), "fica no histórico da demanda");
});

test("pedido de agenda vira compromisso uma vez só e passa a agendado", () => {
  const p = db.prepare(`INSERT INTO pedidos_agenda (protocolo, nome, telefone, tipo, assunto, situacao, consentimento_em)
    VALUES ('AG-2026-000001','Rita','5519988887777','reuniao','Conversar sobre a creche','novo', datetime('now'))`).run();
  assert.throws(() => Cp.doPedido(p.lastInsertRowid, {}, eu), (e) => e.status === 422, "precisa de data");
  const c = Cp.doPedido(p.lastInsertRowid, { inicio: "2026-12-28T15:00" }, eu);
  assert.equal(c.pedido_protocolo, "AG-2026-000001"); assert.equal(c.tipo, "vereador"); assert.equal(c.origem, "pedido");
  const ped = db.prepare("SELECT * FROM pedidos_agenda WHERE id = ?").get(p.lastInsertRowid);
  assert.equal(ped.situacao, "agendado"); assert.equal(ped.compromisso_id, c.id); assert.equal(ped.data_agendada, "2026-12-28T15:00");
  assert.throws(() => Cp.doPedido(p.lastInsertRowid, { inicio: "2026-12-29T15:00" }, eu), (e) => e.status === 409);
});

test("conectar Google: estado do OAuth conferido, só escopo de eventos e token guardado cifrado", async () => {
  const url = new URL(G.urlConectar(uid));
  assert.equal(url.searchParams.get("scope"), "https://www.googleapis.com/auth/calendar.events");
  assert.equal(url.searchParams.get("access_type"), "offline");
  await assert.rejects(G.concluir(uid, "codigo-bom", "estado-falso"), /expirado/);
  await assert.rejects(G.concluir(uid + 99, "codigo-bom", new URL(G.urlConectar(uid)).searchParams.get("state")), /expirado/, "estado de outra pessoa");
  const novo = Cp.criar({ titulo: "Audiência pública", inicio: `${amanha()}T19:00`, tipo: "vereador" }, eu);
  google.eventos.set("externo1", { id: "externo1", status: "confirmed", summary: "Dentista", start: { dateTime: `${amanha()}T11:00:00-03:00` },
    end: { dateTime: `${amanha()}T12:00:00-03:00` }, updated: new Date().toISOString() });
  const r = await G.concluir(uid, "codigo-bom", url.searchParams.get("state"));
  assert.ok(r.enviados >= 1 && r.recebidos === 1, JSON.stringify(r));
  const linha = db.prepare("SELECT * FROM google_conexoes WHERE usuario_id = ?").get(uid);
  assert.ok(!linha.refresh_cifrado.includes("refresh-secreto-123") && !JSON.stringify(linha).includes("acesso-"), "tokens cifrados");
  assert.equal(linha.conta, "vereador@exemplo.com");
  const enviado = db.prepare("SELECT * FROM compromissos WHERE id = ?").get(novo.id);
  assert.ok(enviado.google_evento_id && enviado.google_sinc_em);
  assert.equal(google.eventos.get(enviado.google_evento_id).start.timeZone, "America/Sao_Paulo");
  const veio = db.prepare("SELECT * FROM compromissos WHERE google_evento_id = 'externo1'").get();
  assert.equal(veio.inicio, `${amanha()}T11:00`); assert.equal(veio.origem, "google"); assert.equal(veio.responsavel_id, uid);
  const fora = db.prepare("SELECT google_evento_id FROM compromissos WHERE inicio LIKE '2026-12-20%'").get();
  assert.ok(!fora || !fora.google_evento_id, "cancelados não vão");
});

test("sincronização nos dois sentidos: edição local vai, edição no Google vem, cancelamento apaga lá", async () => {
  const c = db.prepare("SELECT * FROM compromissos WHERE titulo = 'Audiência pública'").get();
  Cp.editar(c.id, { local: "Câmara Municipal" }, eu);
  await G.sincronizar(uid);
  assert.equal(google.eventos.get(c.google_evento_id).location, "Câmara Municipal");

  const ext = google.eventos.get("externo1");
  google.seq += 5; ext.summary = "Dentista (remarcado)"; ext.start = { dateTime: `${amanha()}T16:00:00-03:00` };
  ext.end = { dateTime: `${amanha()}T17:00:00-03:00` }; ext.updated = new Date(Date.now() + 60e3).toISOString();
  const r = await G.sincronizar(uid);
  assert.equal(r.atualizados, 1);
  const local = db.prepare("SELECT * FROM compromissos WHERE google_evento_id = 'externo1'").get();
  assert.equal(local.titulo, "Dentista (remarcado)"); assert.equal(local.inicio, `${amanha()}T16:00`);

  Cp.cancelar(c.id);
  await G.sincronizar(uid);
  assert.equal(google.eventos.get(c.google_evento_id).status, "cancelled");
  assert.equal(db.prepare("SELECT google_evento_id FROM compromissos WHERE id = ?").get(c.id).google_evento_id, null);

  ext.status = "cancelled"; ext.updated = new Date(Date.now() + 120e3).toISOString();
  await G.sincronizar(uid);
  assert.ok(db.prepare("SELECT cancelado_em FROM compromissos WHERE google_evento_id = 'externo1'").get().cancelado_em, "cancelado no Google some do portal");
});

test("compromisso que passa para outra pessoa sai da agenda Google de quem tinha", async () => {
  const A = require("../src/auth");
  const outro = Number(db.prepare("INSERT INTO usuarios (nome, login, senha_hash, perfil) VALUES ('Caio', 'caio', ?, 'assessor')").run(A.hashSenha("senha-muito-boa-123")).lastInsertRowid);
  const c = Cp.criar({ titulo: "Reunião com lideranças", inicio: `${amanha()}T08:00` }, eu);
  await G.sincronizar(uid);
  const ev = db.prepare("SELECT google_evento_id FROM compromissos WHERE id = ?").get(c.id).google_evento_id;
  assert.ok(ev);
  Cp.editar(c.id, { responsavel_id: outro }, eu);
  await G.sincronizar(uid);
  assert.equal(google.eventos.get(ev).status, "cancelled");
  assert.equal(db.prepare("SELECT google_usuario_id FROM compromissos WHERE id = ?").get(c.id).google_usuario_id, null);
  assert.ok(db.prepare("SELECT 1 FROM avisos WHERE usuario_id = ? AND chave LIKE 'compromisso:%'").get(outro), "novo responsável avisado");
});

test("desconectar revoga, apaga os tokens e mantém os compromissos", async () => {
  const antes = db.prepare("SELECT COUNT(*) n FROM compromissos WHERE cancelado_em IS NULL").get().n;
  assert.equal(await G.desconectar(uid), true);
  assert.deepEqual(google.revogados, ["refresh-secreto-123"]);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM google_conexoes").get().n, 0);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM compromissos WHERE cancelado_em IS NULL").get().n, antes);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM compromissos WHERE google_evento_id IS NOT NULL").get().n, 0);
  assert.equal(G.situacao(uid).conectado, false);
});

test("rotas: sem sessão 401; o retorno do Google sem sessão não conecta ninguém", async () => {
  for (const [m, u] of [["GET", "/api/painel/agenda/eventos?de=2026-12-01&ate=2026-12-31"], ["GET", "/api/painel/agenda/google/retorno?code=codigo-bom&state=x"],
    ["POST", "/api/painel/agenda/compromissos"]]) {
    const r = await fetch(base + u, { method: m, redirect: "manual", headers: { Origin: base } });
    assert.equal(r.status, 401, `${m} ${u}`);
  }
});

test("janela de sincronização: 30 dias para trás e cerca de 6 meses à frente", () => {
  const { de, ate } = G.janela();
  const dias = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
  const hoje = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  assert.equal(dias(de, hoje), 30); assert.ok(dias(hoje, ate) >= 180 && dias(hoje, ate) <= 186);
  assert.deepEqual(G.deGoogle({ start: { date: "2026-12-24" }, end: { date: "2026-12-26" } }), { dia_inteiro: 1, inicio: "2026-12-24", fim: "2026-12-25" });
  assert.deepEqual(G.paraGoogle({ id: 1, titulo: "x", inicio: "2026-12-24", dia_inteiro: 1 }).end, { date: "2026-12-25" });
});
