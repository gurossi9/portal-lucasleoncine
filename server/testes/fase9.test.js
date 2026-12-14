"use strict";
/** Fase 9: Na Câmara — adaptador SISCAM (servidor falso com o mesmo HTML/CSV do site real), situação, histórico, presença, CSV. */
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { ambienteTemporario } = require("./ambiente");

const RECENTE = new Date(Date.now() - 2 * 864e5).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }); // dd/mm/aaaa
const ANO = Number(new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }).slice(0, 4));
const site = {
  falhar: false, pedidos: [],
  situacaoPL: "Tramitando",
  csv() {
    return "﻿Documento;Numero;Ano;Data;Ementa;Autoria;Situação;Protocolo;Classificacao\r\n" +
      `Indicação;501;${ANO};10/03/${ANO};"Indica poda de árvores na Rua A; Jardim B.";LUCAS LEONCINE;Tramitando;100/${ANO};\r\n` +
      `Projeto de Lei;7;${ANO};05/02/${ANO};Denomina a Praça C.;LUCAS LEONCINE;${this.situacaoPL};90/${ANO};\r\n` +
      `Moção;12;${ANO};01/04/${ANO};Moção de aplauso.;FULANO DE TAL, LUCAS LEONCINE;Aprovada;120/${ANO};\r\n` +
      `Requerimento;3;${ANO};02/04/${ANO};Requer informações.;LUCAS LEONCINE;Retirado;121/${ANO};\r\n`;
  },
};
const PERFIL = `<html><main><h3 class="page-header">Vereadores <small>- LUCAS LEONCINE - PSD - Partido Social Democr&#225;tico</small></h3>
  <p><strong>E-mail:</strong> <a href="mailto:lucas@camara.exemplo">lucas@camara.exemplo</a></p>
  <a href="/Vereadores/Proposituras/3691?documento=125">Indica&#231;&#245;es</a> <a href="/Vereadores/Proposituras/3691?documento=119">Projetos de Lei</a>
  <a href="/Vereadores/Proposituras/3691?documento=126">Mo&#231;&#245;es</a>
  <table><caption><h3>Legislaturas</h3></caption><tbody><tr><td><a href="#">19&#170; Legislatura</a></td><td>01/01/2025</td><td>31/12/2099</td><td>PSD</td><td>2621</td><td>Titular</td></tr></tbody></table>
  <table><caption><h3>Comissões</h3></caption><tbody>
    <tr><td>CJR - Comiss&#227;o de Justi&#231;a (2021-2022)</td><td>Presidente</td><td>01/01/2021</td><td>31/12/2022</td></tr>
    <tr><td>CMATC - Meio Ambiente (atual)</td><td>Membro</td><td>01/01/2025</td><td>31/12/2099</td></tr></tbody></table>
  <table><caption><h3>Mesas</h3></caption><tbody><tr><td><a href="#">Mesa Diretora</a></td><td>2&#186; Secret&#225;rio</td><td>01/01/2025</td><td>31/12/2099</td></tr></tbody></table></main></html>`;
const proposituras = (doc) => ({
  125: `<p><a href="/Documentos/Documento/9001" target="_self" title="Indica&#231;&#227;o N&#186; 501/${ANO}">Nº 501/${ANO}</a> - 10/03/${ANO} - Indica poda</p>`,
  119: `<p><a href="/Documentos/Documento/9002" target="_self" title="Projeto de Lei Nº 7/${ANO}">Nº 7/${ANO}</a> - 05/02/${ANO} - Denomina</p>`,
  126: `<p><a href="/Documentos/Documento/9003" target="_self" title="Mo&#231;&#227;o Nº 12/${ANO}">Nº 12/${ANO}</a></p>`,
}[doc] || "");
const sessaoLista = (id, nome, data) => `<div class="data-list-item"><h4>
    <a href="/Sessoes/Sessao/${id}">
        ${nome}
    </a>
</h4><div class="row"><p class="col-md-4"><strong>Data:</strong> ${data}</p><p class="col-md-4"><strong>Hora:</strong> 14:00</p></div></div>`;
const chamada = (presentes, ausentes) => `<main><h3><strong>Frequ&#234;ncias</strong></h3><div class="data-list"><div class="data-list-item"><h4>Chamada Regimental - 14:10</h4><div>
  <p><strong>Presentes (${presentes.length})</strong> - ${presentes.join(", ")} </p>${ausentes.length ? `<p><strong>Ausentes (${ausentes.length})</strong> - ${ausentes.join(", ")} </p>` : ""}
  </div></div></div><h3><strong>Vota&#231;&#245;es</strong></h3></main>`;

const falso = http.createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  site.pedidos.push(u.pathname + u.search);
  if (site.falhar) { res.writeHead(503); return res.end("fora do ar"); }
  const html = (s) => { res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }); res.end(s); };
  if (u.pathname === "/Vereadores/Vereador/3691") return html(PERFIL);
  if (u.pathname === "/Vereadores/Proposituras/3691") return html(`<main>${proposituras(u.searchParams.get("documento"))}</main>`);
  if (u.pathname === "/Documentos/Exportar") {
    if (u.searchParams.get("id") !== "74" || u.searchParams.get("AutoriaId") !== "3691") { res.writeHead(200, { "Content-Type": "text/csv" }); return res.end("Documento;Numero;Ano\r\n"); }
    res.writeHead(200, { "Content-Type": "text/csv" }); return res.end(Number(u.searchParams.get("AnoInicial")) === ANO ? site.csv() : "Documento;Numero;Ano;Data;Ementa;Autoria;Situação;Protocolo\r\n");
  }
  if (u.pathname === "/Sessoes/Pesquisa") {
    if (u.searchParams.get("pagina") !== "1" || Number(u.searchParams.get("ano")) !== ANO) return html("<main>nada</main>");
    return html(`<main>${sessaoLista(1, "1&#170; Sess&#227;o Ordin&#225;ria", `03/02/${ANO}`)}${sessaoLista(2, "2&#170; Sess&#227;o Ordin&#225;ria", `10/02/${ANO}`)}
      ${sessaoLista(3, "1&#170; Sess&#227;o Solene", RECENTE)}${sessaoLista(4, "99&#170; Sess&#227;o Ordin&#225;ria", `31/12/${ANO + 1}`)}</main>`);
  }
  if (u.pathname === "/Sessoes/Sessao/1") return html(chamada(["FULANO DE TAL", "LUCAS LEONCINE"], []));
  if (u.pathname === "/Sessoes/Sessao/2") return html(chamada(["FULANO DE TAL"], ["LUCAS LEONCINE"]));
  if (u.pathname === "/Sessoes/Sessao/3") return html("<main>Sessão solene, sem chamada</main>");
  res.writeHead(404); res.end();
});

let db, K, I;
const titular = { id: 1, nome: "Lucas", login: "lucas", perfil: "titular" };

test.before(async () => {
  await new Promise((ok) => falso.listen(0, "127.0.0.1", ok));
  ambienteTemporario({ CAMARA_SISCAM_URL: `http://127.0.0.1:${falso.address().port}`, CAMARA_INTERVALO_MS: "0", CAMARA_ANO_INICIAL: String(ANO) });
  ({ db } = require("../src/db"));
  K = require("../src/camara/camara");
  I = require("../src/inicio");
  db.prepare("INSERT INTO usuarios (id, nome, login, senha_hash, perfil) VALUES (1,'Lucas','lucas','x','titular'), (2,'Rita','rita','x','recepcao')").run();
});
test.after(() => falso.close());

test("situação oficial → categoria", () => {
  const c = K.categoria;
  assert.equal(c("Tramitando"), "tramitacao");
  assert.equal(c("Aprovado em Segunda Discussão, em Regime de Urgência"), "aprovado");
  assert.equal(c("Aprovada"), "aprovado");
  assert.equal(c("Encaminhada"), "encaminhado");
  assert.equal(c("Retirado"), "retirado");
  assert.equal(c("Veto ao Substitutivo acatado"), "rejeitado");
  assert.equal(c("Acatado Parecer Inconstitucionalidade"), "rejeitado");
  assert.equal(c("Rejeitado em Primeira Discussão"), "rejeitado");
  assert.equal(c("Arquivado"), "arquivado");
  assert.equal(c("Incluído na Ordem do Dia"), "pauta");
  assert.equal(c("Aguardando Assinatura para Tramitação"), "protocolado");
  assert.equal(c(""), "tramitacao");
});

test("importação do SISCAM: perfil, proposições (autoria/coautoria), links, presença; nada de dado pessoal sai do portal", async () => {
  const r = await K.importar({ origem: "manual", usuario: titular });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(r.resumo.anos, [ANO], "primeira vez: desde CAMARA_ANO_INICIAL");
  assert.equal(r.resumo.novas, 4);
  assert.equal(r.resumo.links, 3, "ids dos documentos lidos da página de proposituras");
  const l = K.listar({ ano: ANO });
  assert.equal(l.total, 4);
  const pl = l.itens.find((p) => p.tipo === "Projeto de Lei");
  assert.equal(pl.url, `http://127.0.0.1:${falso.address().port}/Documentos/Documento/9002`);
  const mocao = l.itens.find((p) => p.tipo === "Moção");
  assert.equal(mocao.autor_principal, false, "coautoria: outro vereador é o primeiro autor");
  assert.equal(mocao.situacao, "aprovado");
  assert.ok(l.itens.find((p) => p.tipo === "Requerimento").url.includes("/Documentos/Pesquisa/74"), "sem id: link para a pesquisa na Câmara");
  assert.equal(l.itens.find((p) => p.tipo === "Indicação").ementa, "Indica poda de árvores na Rua A; Jardim B.", "CSV com ; entre aspas");

  const perfil = K.situacaoImportacao().perfil;
  assert.equal(perfil.partido, "PSD");
  assert.equal(perfil.legislatura, "19ª Legislatura");
  assert.deepEqual(perfil.comissoes.map((c) => c.descricao), ["CMATC - Meio Ambiente (atual)"], "só comissões vigentes");

  const pres = K.presencas(ANO);
  assert.equal(pres.length, 3, "sessão futura não entra");
  assert.deepEqual(pres.map((s) => s.presente).sort(), [false, null, true].sort());
  assert.equal(pres.find((s) => s.presente === null).sessao, "1ª Sessão Solene");
  const ind = K.indicadores(ANO);
  assert.equal(ind.proposicoes, 4);
  assert.equal(ind.autor_principal, 3);
  assert.equal(ind.aprovadas, 1);
  assert.equal(ind.sessoes, 2, "sessão sem chamada não conta");
  assert.equal(ind.pct_presenca, 50);
  // o que foi pedido ao site da Câmara: só caminhos públicos, nenhum dado do gabinete
  assert.ok(site.pedidos.every((p) => /^\/(Vereadores|Documentos\/Exportar|Sessoes)/.test(p)), site.pedidos.join("\n"));
});

test("segunda importação: só ano atual e anterior, mudança de situação vira histórico, aviso e feed; chamada já lida não é baixada de novo", async () => {
  site.situacaoPL = "Aprovado em Segunda Discussão";
  site.pedidos = [];
  const r = await K.importar({ origem: "automatica" });
  assert.equal(r.ok, true);
  assert.deepEqual(r.resumo.anos, [ANO], "ano anterior < CAMARA_ANO_INICIAL fica de fora");
  assert.equal(r.resumo.novas, 0);
  assert.equal(r.resumo.mudancas, 1);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM proposicoes_camara").get().n, 4, "sem duplicar");
  const h = db.prepare("SELECT * FROM proposicoes_camara_historico").all();
  assert.equal(h.length, 1);
  assert.equal(h[0].anterior, "Tramitando");
  assert.equal(h[0].situacao, "aprovado");
  const aviso = db.prepare("SELECT * FROM avisos WHERE usuario_id = 1 AND tipo = 'camara'").all();
  assert.equal(aviso.length, 1);
  assert.match(aviso[0].titulo, /Projeto de Lei nº 7\/\d{4}: Aprovado/);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM avisos WHERE usuario_id = 2").get().n, 0, "recepção não vê o módulo, não recebe aviso");
  assert.ok(!site.pedidos.some((p) => /Sessoes\/Sessao\/[12]$/.test(p)), "sessões com chamada já importada não são relidas");
  assert.ok(site.pedidos.some((p) => /Sessoes\/Sessao\/3$/.test(p)), "sessão recente sem chamada é conferida de novo");
  assert.ok(!site.pedidos.some((p) => /Proposituras/.test(p) && /documento=119/.test(p)), "ids já conhecidos não são baixados de novo");

  const ini = I.dados(titular);
  assert.equal(ini.na_camara.fonte, "camara");
  assert.ok(ini.na_camara.itens.length >= 4);
  assert.ok(ini.feed.some((f) => /Projeto de Lei nº 7\/\d{4}: Aprovado/.test(f.titulo)), "mudança aparece no feed do Painel");
  assert.equal(I.dados({ id: 2, perfil: "recepcao" }).na_camara, null);
});

test("falha do site da Câmara fica registrada; atualização simultânea é recusada", async () => {
  site.falhar = true;
  const r = await K.importar({ origem: "manual" });
  assert.equal(r.ok, false);
  assert.match(K.situacaoImportacao().ultima.erro, /503/);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM proposicoes_camara").get().n, 4, "dados anteriores intactos");
  site.falhar = false;
  const a = K.importar({ origem: "manual" });
  await assert.rejects(K.importar({ origem: "manual" }), (e) => e.status === 409);
  await a;
});

test("importação por CSV: proposições (formato da Câmara) e presenças; ligação com documento do gabinete pelo número na Câmara", () => {
  const doc = Number(db.prepare("INSERT INTO documentos (tipo, ano, assunto, numero_camara, status) VALUES ('indicacao', ?, 'Poda', ?, 'protocolado')").run(ANO, `880/${ANO}`).lastInsertRowid);
  const r = K.importarCsv(Buffer.from(`Documento;Numero;Ano;Data;Ementa;Autoria;Situação\nIndicação;880;${ANO};01/05/${ANO};Indica poda;LUCAS LEONCINE;Encaminhada\nIndicação;501;${ANO};10/03/${ANO};Indica poda de árvores;LUCAS LEONCINE;Encaminhada\n`), "props.csv", titular);
  assert.deepEqual([r.tipo, r.novas, r.atualizadas, r.mudancas], ["proposicoes", 1, 1, 1]);
  const p = K.listar({ busca: `880/${ANO}` }).itens[0];
  assert.equal(p.documento.id, doc, "ligada ao documento do gabinete");
  assert.equal(p.situacao, "encaminhado");
  const pr = K.importarCsv(Buffer.from(`Data;Sessão;Tipo;Presente\n03/03/${ANO};5ª Sessão Ordinária;Ordinária;Sim\n10/03/${ANO};6ª Sessão Ordinária;Ordinária;Justificada\n`), "pres.csv", titular);
  assert.deepEqual([pr.tipo, pr.sessoes], ["presencas", 2]);
  const j = K.presencas(ANO).find((s) => s.sessao === "6ª Sessão Ordinária");
  assert.deepEqual([j.presente, j.justificada], [false, true]);
  assert.throws(() => K.importarCsv(Buffer.from("Nome;Telefone\nA;1\n"), "x.csv", titular), (e) => e.status === 422);
  assert.match(K.csv({ ano: ANO }), /Projeto de Lei;7;/);
});
