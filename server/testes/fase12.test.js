"use strict";
/** Fase 12: Posts e stories — projeto da arte (sanitização, versão), alertas de promoção pessoal, aniversário em 1 clique,
 *  arte a partir de demanda resolvida (sem dado pessoal), legenda (IA simulada e automática), fotos, vídeo e permissões. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { ambienteTemporario } = require("./ambiente");
const pasta = ambienteTemporario({ IA_PROVEDOR: "simulado", CAMARA_FONTE: "manual", MAPA_GEOCODIFICAR: "0" });
const { servidor } = require("../src/index");
const { db } = require("../src/db");
const Auth = require("../src/auth");
const U = require("../src/usuarios");
const P = require("../src/posts");

let base, titular, assessor, recepcao;
const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
const PNG = Buffer.from("89504e470d0a1a0a0000000d4948445200000001000000010806000000" + "1f15c4890000000d49444154789c6300010000000500010d0a2db40000000049454e44ae426082", "hex");

test.before(async () => {
  const novo = (nome, login, perfil) => U.buscar(Number(db.prepare("INSERT INTO usuarios (nome, login, senha_hash, perfil, deve_trocar_senha, totp_ativo) VALUES (?,?,?,?,0,?)")
    .run(nome, login, Auth.hashSenha("senha-muito-boa-123"), perfil, perfil === "titular" ? 1 : 0).lastInsertRowid));
  titular = novo("Lucas", "lucas", "titular"); assessor = novo("Caio", "caio", "assessor"); recepcao = novo("Rita", "rita", "recepcao");
  for (const u of [titular, assessor, recepcao]) u.cookie = "sessao=" + Auth.criarSessao(u.id, {}).token;
  await new Promise((ok) => servidor.listen(0, "127.0.0.1", ok));
  base = `http://127.0.0.1:${servidor.address().port}`;
});
test.after(() => servidor.close());

const req = (u, metodo, url, corpo) => fetch(base + url, { method: metodo, headers: { Cookie: u.cookie, Origin: base, ...(corpo && !(corpo instanceof FormData) ? { "Content-Type": "application/json" } : {}) },
  body: corpo instanceof FormData ? corpo : corpo ? JSON.stringify(corpo) : undefined });

test("projeto da arte: só imagens do próprio painel, JSON limpo, versão contra edição simultânea", () => {
  const d = P.sanitizar({ campos: { titulo: "Oi\u0007" }, imagens: { foto: { src: "https://mal.example/x.png" }, antes: { src: "/api/painel/demandas/3/fotos/cidadao" } },
    "chave ruim!": 1, elementos: { texto: { dx: 10, dy: Infinity, s: 1.2 } }, fn: () => 1 });
  assert.equal(d.campos.titulo, "Oi");
  assert.deepEqual(d.imagens.foto, {}, "endereço externo some");
  assert.equal(d.imagens.antes.src, "/api/painel/demandas/3/fotos/cidadao");
  assert.equal(d["chave ruim!"], undefined);
  assert.equal(d.elementos.texto.dy, 0);
  assert.equal(d.fn, null);

  const p = P.criar({ modelo: "recado", dados: { campos: { titulo: "Aviso" } } }, titular);
  assert.equal(p.titulo, "Aviso");
  assert.equal(p.formato, "feed");
  P.editar(p.id, { status: "publicado", versao: 1 }, titular);
  assert.ok(P.buscar(p.id).publicado_em);
  assert.throws(() => P.editar(p.id, { titulo: "Outro", versao: 1 }, titular), (e) => e.status === 409);
  assert.throws(() => P.criar({ modelo: "inventado" }, titular), (e) => e.status === 422);
  assert.throws(() => P.criar({ modelo: "recado", formato: "reels" }, titular), (e) => e.status === 422);
});

test("alerta de promoção pessoal/campanha no texto", () => {
  assert.deepEqual(P.alertas("Rua asfaltada no Jardim América."), []);
  const a = P.alertas("Eu fiz acontecer! Vote 15, o candidato do partido.");
  for (const t of ["pedido de voto", "candidatura", "partido"]) assert.ok(a.includes(t), t);
  assert.ok(a.some((x) => /primeira pessoa/.test(x)));
  const p = P.paraApi(P.criar({ modelo: "recado", dados: { campos: { texto: "Graças ao vereador a praça ficou pronta" } } }, titular), { completo: true });
  assert.ok(p.alertas.some((x) => /graças ao vereador/.test(x)));
});

test("aniversário: lista do dia, arte em 1 clique com o primeiro nome (sem tratamento) e WhatsApp pela interface CanalMensagem", () => {
  const mmdd = hoje.slice(5);
  const id = Number(db.prepare("INSERT INTO municipes (nome, telefone, bairro, nascimento) VALUES ('Dona Maria das Dores', '5519988887777', 'Centro', ?)").run(`1960-${mmdd}`).lastInsertRowid);
  db.prepare("INSERT INTO municipes (nome, nascimento) VALUES ('Outro Dia', '1970-01-01')").run();
  db.prepare("INSERT INTO municipes (nome, nascimento, anonimizado_em) VALUES ('Anônimo', ?, datetime('now'))").run(`1980-${mmdd}`);
  const lista = P.aniversariantes();
  assert.deepEqual(lista.map((a) => a.nome), ["Dona Maria das Dores"]);
  assert.equal(lista[0].idade, Number(hoje.slice(0, 4)) - 1960);
  const r = P.doAniversario(id, assessor);
  assert.equal(r.post.dados.campos.nome, "Maria");
  assert.equal(r.post.municipe_id, id);
  assert.match(r.whatsapp.url, /^https:\/\/wa\.me\/5519988887777\?text=Feliz%20anivers%C3%A1rio%2C%20Maria/);
  assert.equal(P.aniversariantes()[0].post_id, r.post.id, "já tem arte este ano");
});

test("arte a partir de demanda: só resolvida; leva assunto, rua e bairro e as fotos de antes/depois, nunca nome/telefone/número", () => {
  const ins = (etapa) => Number(db.prepare(`INSERT INTO demandas (protocolo, nome, whatsapp, bairro, logradouro, categoria, descricao, consentimento_em, etapa)
    VALUES (?, 'José Sigiloso', '5519977776666', 'Jardim América', 'Rua das Flores, 123', 'tapa_buraco', 'Buraco perto da casa do José', datetime('now'), ?)`)
    .run(`LL-2026-00${String(Math.random()).slice(2, 6)}`, etapa).lastInsertRowid);
  assert.throws(() => P.daDemanda(ins("em_analise"), titular), (e) => e.status === 422);
  const id = ins("resolvido");
  db.prepare("INSERT INTO demanda_fotos (demanda_id, arquivo, momento) VALUES (?, 'x/a.jpg', 'antes'), (?, 'x/b.jpg', 'depois')").run(id, id);
  const auto = P.daDemanda(id, titular);
  assert.equal(auto.modelo, "solicitacao_atendida", "padrão sem Indicação: solicitação atendida");
  assert.equal(auto.formato, "story");
  assert.deepEqual(auto.dados.campos, { rua: "Rua das Flores", bairro: "Jardim América", servico: auto.dados.campos.servico });
  assert.ok(auto.dados.imagens.foto.src && auto.dados.imagens.foto2.src);
  assert.equal(auto.dados.imagens.vereador.src, "/assets/vereador.jpg");
  assert.doesNotMatch(JSON.stringify(auto), /José|Sigiloso|77776666|123/);
  const doc = db.prepare("INSERT INTO documentos (tipo, ano, assunto) VALUES ('indicacao', 2026, 'x')").run().lastInsertRowid;
  db.prepare("INSERT INTO documento_demandas (documento_id, demanda_id) VALUES (?, ?)").run(doc, id);
  assert.equal(P.daDemanda(id, titular).modelo, "indicacao_atendida", "virou Indicação: indicação atendida");
  const leg = P.legendaAutomatica("solicitacao_atendida", { rua: "Av. Rafael Vitta", bairro: "Vila Jones", servico: "Roçagem" });
  assert.match(leg.legenda, /^Solicitação atendida: roçagem na Av\. Rafael Vitta, Vila Jones\./);
  assert.ok(leg.hashtags.includes("#vilajones"));
  const p = P.daDemanda(id, titular, "antes_depois");
  assert.equal(p.modelo, "antes_depois");
  assert.match(p.dados.imagens.antes.src, new RegExp(`^/api/painel/demandas/${id}/fotos/\\d+$`));
  assert.ok(p.dados.imagens.depois.src);
  assert.equal(p.dados.campos.local, "Rua das Flores — Jardim América");
  const json = JSON.stringify(p);
  assert.doesNotMatch(json, /José|Sigiloso|77776666|123/);
  assert.equal(p.fotos_demanda.length, 2);
});

test("legenda: IA (simulada) devolve legenda e hashtags normalizadas; aniversário nunca vai para a IA; automática sem repetir o local", async () => {
  process.env.IA_SIMULADO_RESPOSTA = JSON.stringify({ legenda: "Praça revitalizada no Centro.", hashtags: ["#Americana", "praçaviva", "#a"] });
  const r = await P.legenda({ modelo: "acao", campos: { titulo: "Praça revitalizada" } });
  assert.equal(r.modo, "ia");
  assert.equal(r.legenda, "Praça revitalizada no Centro.");
  assert.deepEqual(r.hashtags, ["#Americana", "#pracaviva"]);
  const a = await P.legenda({ modelo: "aniversario", campos: { nome: "Maria" } });
  assert.equal(a.modo, "automatico");
  assert.match(a.legenda, /Feliz aniversário, Maria!/);
  process.env.IA_SIMULADO_RESPOSTA = "isto não é json";
  const f = await P.legenda({ modelo: "evento", campos: { titulo: "Mutirão", data: "20/12", local: "Praça" } });
  assert.equal(f.modo, "automatico");
  assert.ok(f.aviso);
  delete process.env.IA_SIMULADO_RESPOSTA;
  const auto = P.legendaAutomatica("acao", { titulo: "Tapa-buracos na Rua das Flores", local: "Rua das Flores — Jardim América" });
  assert.doesNotMatch(auto.legenda, /em Rua das Flores/);
  assert.ok(auto.hashtags.includes("#jardimamerica"));
});

test("rotas: permissões, fotos da arte, exclusão apaga arquivos, demonstração separada", async () => {
  let r = await req(recepcao, "GET", "/api/painel/posts");
  assert.equal(r.status, 403);
  r = await req(assessor, "POST", "/api/painel/posts", { modelo: "numero", formato: "story", dados: { campos: { numero: "87%" } } });
  assert.equal(r.status, 201);
  const p = await r.json();
  const fd = new FormData(); fd.append("foto", new Blob([PNG], { type: "image/png" }), "f.png");
  r = await req(assessor, "POST", `/api/painel/posts/${p.id}/imagens`, fd);
  assert.equal(r.status, 201);
  const img = await r.json();
  r = await req(assessor, "GET", img.src);
  assert.equal(r.status, 200);
  assert.equal(Buffer.from(await r.arrayBuffer()).length, PNG.length);
  const arquivo = path.join(pasta, db.prepare("SELECT arquivo FROM posts_imagens WHERE id = ?").get(img.id).arquivo);
  assert.ok(fs.existsSync(arquivo));
  r = await req(assessor, "DELETE", `/api/painel/posts/${p.id}`);
  assert.equal(r.status, 403, "assessor não exclui");
  r = await req(titular, "DELETE", `/api/painel/posts/${p.id}`);
  assert.equal(r.status, 200);
  assert.ok(!fs.existsSync(arquivo));
  assert.ok(db.prepare("SELECT 1 FROM auditoria WHERE acao = 'posts.excluir'").get());

  // aniversariantes exige Munícipes; demanda exige Demandas
  r = await req(assessor, "GET", "/api/painel/posts/aniversariantes");
  assert.equal(r.status, 200);
  // arte de demonstração não aparece fora do modo demonstração
  db.prepare("INSERT INTO posts (titulo, modelo, dados, demo) VALUES ('Exemplo', 'recado', '{}', 1)").run();
  r = await req(titular, "GET", "/api/painel/posts");
  const lista = await r.json();
  assert.ok(!lista.posts.some((x) => x.titulo === "Exemplo"));
  assert.equal(lista.modelos.length, 10);
});

test("vídeo: WebM → MP4 pelo ffmpeg quando existe; recusa o que não é WebM", { skip: spawnSync("ffmpeg", ["-version"]).status !== 0 && "sem ffmpeg" }, async () => {
  const tmp = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "webm-"));
  const webm = path.join(tmp, "v.webm");
  spawnSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=c=blue:s=108x192:d=1", "-c:v", "libvpx", webm]);
  const fd = new FormData(); fd.append("video", new Blob([fs.readFileSync(webm)], { type: "video/webm" }), "v.webm");
  let r = await req(assessor, "POST", "/api/painel/posts/video", fd);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("content-type"), "video/mp4");
  const mp4 = Buffer.from(await r.arrayBuffer());
  assert.equal(mp4.slice(4, 8).toString(), "ftyp");
  const fd2 = new FormData(); fd2.append("video", new Blob([PNG]), "x.webm");
  r = await req(assessor, "POST", "/api/painel/posts/video", fd2);
  assert.equal(r.status, 415);
  fs.rmSync(tmp, { recursive: true, force: true });
});
