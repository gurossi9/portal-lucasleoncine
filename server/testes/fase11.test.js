"use strict";
/** Fase 11: Assistente — máscara de dados pessoais, ferramentas com permissão, modo sem IA, ciclo com IA (simulada),
 *  leitura de abaixo-assinado (PDF/planilha), ações com confirmar/desfazer. */
const test = require("node:test");
const assert = require("node:assert/strict");
const { ambienteTemporario } = require("./ambiente");
ambienteTemporario({ IA_PROVEDOR: "simulado", CAMARA_FONTE: "manual", MAPA_GEOCODIFICAR: "0" });
const { servidor } = require("../src/index");
const { db } = require("../src/db");
const Auth = require("../src/auth");
const U = require("../src/usuarios");
const F = require("../src/assistente/ferramentas");
const S = require("../src/assistente/sem-ia");
const Ac = require("../src/assistente/acoes");
const Arq = require("../src/assistente/arquivos");
const Ass = require("../src/assistente/assistente");
const IA = require("../src/ia/provedor");

let base, titular, assessor, recepcao;
const ano = Number(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date()).slice(0, 4));
let seq = 0;
function demanda({ bairro = "Jardim América", categoria = "saude", etapa = "em_analise", dias = 5, nome = "Joana Sigilosa", descricao = "Falta médico na UBS. Ligue 19 99876-5432 ou joana@exemplo.com" } = {}) {
  const protocolo = `LL-${ano}-${String(500 + ++seq).padStart(6, "0")}`;
  const tipo = db.prepare("SELECT id FROM tipos_demanda WHERE categoria = ? LIMIT 1").get(categoria)?.id ?? null;
  const id = Number(db.prepare(`INSERT INTO demandas (protocolo, nome, whatsapp, bairro, logradouro, categoria, descricao, consentimento_em, etapa, criado_em, titulo, tipo_id,
      resolvido_em) VALUES (?, ?, '5519998765432', ?, 'Rua Escondida, 77', ?, ?, datetime('now'), ?, ?, ?, ?, ?)`)
    .run(protocolo, nome, bairro, categoria, descricao, etapa, new Date(Date.now() - dias * 864e5).toISOString(), `Pedido de ${nome}`, tipo,
      etapa === "resolvido" ? new Date(Date.now() - 864e5).toISOString() : null).lastInsertRowid);
  db.prepare("INSERT INTO historico (demanda_id, status, nota, tipo, criado_em) VALUES (?, ?, 'Registrada', 'etapa', ?)").run(id, etapa, new Date(Date.now() - dias * 864e5).toISOString());
  return { id, protocolo };
}

test.before(async () => {
  const novo = (nome, login, perfil) => U.buscar(Number(db.prepare("INSERT INTO usuarios (nome, login, senha_hash, perfil, deve_trocar_senha, totp_ativo) VALUES (?,?,?,?,0,?)")
    .run(nome, login, Auth.hashSenha("senha-muito-boa-123"), perfil, perfil === "titular" ? 1 : 0).lastInsertRowid));
  titular = novo("Lucas", "lucas", "titular");
  assessor = novo("Caio", "caio", "assessor");
  recepcao = novo("Rita", "rita", "recepcao");
  for (const u of [titular, assessor, recepcao]) u.cookie = "sessao=" + Auth.criarSessao(u.id, {}).token;
  await new Promise((ok) => servidor.listen(0, "127.0.0.1", ok));
  base = `http://127.0.0.1:${servidor.address().port}`;
});
test.after(() => servidor.close());

test("máscara: telefone, e-mail, CPF e nome do munícipe saem do texto", () => {
  const t = F.mascarar("Joana Sigilosa (CPF 123.456.789-00) pediu; fone (19) 99876-5432, joana@ex.com.br. Rua 7 de Setembro, 1200.", ["Joana Sigilosa"]);
  assert.doesNotMatch(t, /Joana|Sigilosa|99876|123\.456|@/);
  assert.match(t, /\[munícipe\]/);
  assert.match(t, /\[telefone\]/);
  assert.match(t, /\[CPF\]/);
  assert.match(t, /Rua 7 de Setembro/, "números curtos (rua) continuam");
});

test("ferramentas: contagem com assunto/bairro/ano, sem dado pessoal; permissão por perfil", () => {
  demanda({ etapa: "resolvido" }); demanda(); demanda({ categoria: "iluminacao" }); demanda({ bairro: "Centro" });
  const r = F.executar("contar_demandas", { assunto: "saúde", bairro: "jardim america", ano }, { usuario: titular });
  assert.equal(r.total, 2);
  assert.equal(r.resolvidas, 1);
  assert.equal(r.em_andamento, 1);
  assert.equal(r.assunto_mais_comum.total, 2);
  assert.ok(r.filtros.some((f) => /Saúde/.test(f)) && r.filtros.some((f) => /Jardim América/.test(f)));

  const d = F.executar("detalhar_demanda", { protocolo: `LL-${ano}-000501` }, { usuario: titular });
  const json = JSON.stringify(d);
  assert.doesNotMatch(json, /Joana|Sigilosa|99876|5519998765432|exemplo\.com|Escondida/);
  assert.equal(d.etapa, "Resolvido");

  const l = F.executar("listar_demandas", { bairro: "Jardim América" }, { usuario: titular });
  assert.equal(l.total, 3);
  assert.doesNotMatch(JSON.stringify(l), /Joana|Sigilosa/);

  // recepção não vê emendas nem Câmara; a ferramenta nem é oferecida e, se pedida, é recusada
  assert.ok(!F.disponiveis(recepcao).some((f) => f.nome === "emendas"));
  assert.match(F.executar("emendas", {}, { usuario: recepcao }).erro, /permissão/);
  // assessor vê demandas mas não pode... (assessor tem demandas completas); recepção não pode propor mudança de etapa
  assert.match(F.executar("propor_mudar_etapa", { protocolo: `LL-${ano}-000502`, etapa: "resolvido" }, { usuario: recepcao }).erro, /permissão/);
  assert.match(F.executar("inexistente", {}, { usuario: titular }).erro, /desconhecida/);
});

test("paradas: demandas abertas sem movimento há N dias", () => {
  demanda({ dias: 40, bairro: "Vila Velha" });
  const r = F.executar("demandas_paradas", { dias: 30 }, { usuario: titular });
  assert.equal(r.total, 1);
  assert.equal(r.itens[0].bairro, "Vila Velha");
  assert.ok(r.itens[0].dias_sem_movimento >= 40);
});

test("modo sem IA: entende as perguntas diretas", () => {
  const p = (t) => S.interpretar(t)[0];
  assert.deepEqual(p("Quantas demandas de saúde no Jardim América este ano?"), { nome: "contar_demandas", args: { assunto: "Saúde", bairro: "Jardim América", ano } });
  assert.equal(p("o que está parado há mais de 30 dias?").args.dias, 30);
  assert.deepEqual(p(`Marque LL-${ano}-000502 como resolvida`), { nome: "propor_mudar_etapa", args: { protocolo: `LL-${ano}-000502`, etapa: "resolvido" } });
  assert.equal(p(`sugira uma resposta para ll-${ano}-000502`).resposta, true);
  assert.equal(p("agenda de amanhã").nome, "agenda");
  assert.equal(S.interpretar("bom dia").length, 0);
  const txt = S.formatar("contar_demandas", F.executar("contar_demandas", { assunto: "Saúde", bairro: "Jardim América" }, { usuario: titular }));
  assert.match(txt, /\*\*2 demandas\*\*/);
});

test("IA (simulada): chama a ferramenta, guarda a consulta e responde com o resultado; histórico válido para o provedor", async () => {
  process.env.IA_SIMULADO_FERRAMENTA = JSON.stringify({ nome: "contar_demandas", args: { assunto: "saúde" } });
  const r = await Ass.enviar(null, "quantas de saúde?", titular);
  assert.equal(r.novas.length, 2);
  const resp = r.novas[1];
  assert.match(resp.texto, /Consultei contar_demandas: .*"total":2/);
  assert.deepEqual(resp.fontes, ["contar_demandas"]);
  assert.equal(resp.modo, "ia");
  const h = Ass.historico(r.conversa.id);
  assert.deepEqual(h.map((m) => m.papel), ["usuario", "assistente", "ferramenta", "assistente"]);
  const an = IA.paraAnthropic(h);
  assert.equal(an[1].content[0].type, "tool_use");
  assert.equal(an[2].content[0].type, "tool_result");
  assert.equal(an[2].content[0].tool_use_id, an[1].content[0].id);
  const oa = IA.paraOpenai("s", h);
  assert.equal(oa[2].tool_calls[0].function.name, "contar_demandas");
  assert.equal(oa[3].role, "tool");

  // outra pessoa não vê a conversa
  assert.throws(() => Ass.mensagens(r.conversa.id, assessor), (e) => e.status === 404);

  // IA falhou → responde pelo modo automático, e o histórico segue válido (sem resultado órfão)
  process.env.IA_SIMULADO_FERRAMENTA = "{quebrado";
  const r2 = await Ass.enviar(r.conversa.id, "Quantas demandas no Centro?", titular);
  assert.match(r2.novas.at(-1).texto, /modo automático[\s\S]*\*\*1 demanda\*\*/);
  const h2 = Ass.historico(r.conversa.id);
  const ids = new Set(h2.flatMap((m) => (m.chamadas || []).map((c) => c.id)));
  assert.ok(h2.filter((m) => m.papel === "ferramenta").every((m) => ids.has(m.id)));
  delete process.env.IA_SIMULADO_FERRAMENTA;
});

test("abaixo-assinado em PDF (texto com layout): colunas pela posição, células quebradas, RG ignorado", () => {
  const texto = `ABAIXO-ASSINADO
Nós, moradores do Jardim América, pedimos uma lombada na Rua das Flores.

Nome              RG                Endereço           Telefone          Assinatura

Maria Aparecida   12.345.678-9      Rua das Flores,    (19) 99876-5432
da Silva                            10

José Pereira      23.456.789-0      Rua das Flores, 22 (19) 98765-4321
\f
Nome              RG                Endereço           Telefone          Assinatura
Ana Souza         34.567.890-1      Rua Ipê, 5         19 3461-2233
`;
  const r = Arq.doTextoPdf(texto);
  assert.deepEqual(r.itens.map((i) => i.nome), ["Maria Aparecida da Silva", "José Pereira", "Ana Souza"]);
  assert.equal(r.itens[0].endereco, "Rua das Flores, 10");
  assert.equal(r.itens[2].telefone, "19 3461-2233");
  assert.ok(!JSON.stringify(r.itens).includes("12.345.678"), "RG não é guardado");
  assert.match(r.texto_comum, /lombada/);
  // sem tabela: uma pessoa por linha com telefone
  const r2 = Arq.doTextoPdf("Pedimos poda de árvores.\n1. Carlos Lima (19) 99999-1111\n2. Beatriz Alves 19 98888-2222\nobrigado");
  assert.deepEqual(r2.itens.map((i) => i.nome), ["Carlos Lima", "Beatriz Alves"]);
});

test("lote: propor → confirmar (com seleção) → desfazer apaga só o que não foi mexido", () => {
  const ctx = { usuario: assessor };
  const p = Ac.propor("criar_demandas", { assunto: "iluminação", bairro_sugerido: "Jardim América", itens: [
    { nome: "Carlos Lima", telefone: "(19) 99999-1111", descricao: "Poste apagado na rua" },
    { nome: "Beatriz Alves", telefone: "telefone ruim", bairro: "Centro", descricao: "Poste piscando" },
    { nome: "Não Incluir", descricao: "Este fica de fora" },
  ] }, ctx);
  assert.ok(p.proposta_id);
  assert.doesNotMatch(JSON.stringify(p), /Carlos|Beatriz/, "para a IA vai só o resumo");
  const antes = db.prepare("SELECT COUNT(*) n FROM demandas").get().n;
  assert.throws(() => Ac.confirmar(p.proposta_id, titular), (e) => e.status === 404, "só quem propôs confirma");
  const a = Ac.confirmar(p.proposta_id, assessor, { selecionados: [1, 2] });
  assert.equal(a.status, "executada");
  assert.equal(a.resultado.criadas.length, 2);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM demandas").get().n, antes + 2);
  const [d1, d2] = a.resultado.criadas.map((c) => db.prepare("SELECT * FROM demandas WHERE id = ?").get(c.id));
  assert.equal(d1.bairro, "Jardim América", "bairro sugerido vale para quem não informou");
  assert.equal(d1.categoria, "iluminacao");
  assert.equal(d1.origem, "presencial");
  assert.ok(d1.municipe_id && d2.municipe_id, "munícipes criados (telefone ruim: cadastrado sem telefone)");
  assert.equal(db.prepare("SELECT telefone FROM municipes WHERE id = ?").get(d2.municipe_id).telefone, null);
  assert.throws(() => Ac.confirmar(p.proposta_id, assessor), (e) => e.status === 409, "não lança em dobro");

  // alguém mexe na segunda demanda → desfazer mantém essa
  require("../src/demandas").editarDemanda(d2.id, { etapa: "em_analise" }, titular);
  const u = Ac.desfazer(p.proposta_id, assessor);
  assert.equal(u.status, "desfeita");
  assert.deepEqual(u.resultado.desfeito.apagadas, [d1.protocolo]);
  assert.deepEqual(u.resultado.desfeito.mantidas, [d2.protocolo]);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM municipes WHERE id = ?").get(d1.municipe_id).n, 0, "munícipe criado só para ela sai junto");
  assert.equal(db.prepare("SELECT COUNT(*) n FROM municipes WHERE id = ?").get(d2.municipe_id).n, 1);
  assert.throws(() => Ac.desfazer(p.proposta_id, assessor), (e) => e.status === 409);
});

test("mudar etapa: confirmar e desfazer; desfazer recusado se a demanda mudou depois", () => {
  const { protocolo, id } = demanda({ bairro: "Centro" });
  const p = F.executar("propor_mudar_etapa", { protocolo, etapa: "encaminhado", nota: "Ofício enviado" }, { usuario: titular });
  assert.ok(p.proposta_id);
  assert.equal(db.prepare("SELECT etapa FROM demandas WHERE id = ?").get(id).etapa, "em_analise", "proposta não muda nada");
  Ac.confirmar(p.proposta_id, titular);
  assert.equal(db.prepare("SELECT etapa FROM demandas WHERE id = ?").get(id).etapa, "encaminhado");
  assert.match(db.prepare("SELECT nota FROM historico WHERE demanda_id = ? ORDER BY id DESC").get(id).nota, /Ofício enviado.*Assistente/);
  Ac.desfazer(p.proposta_id, titular);
  assert.equal(db.prepare("SELECT etapa FROM demandas WHERE id = ?").get(id).etapa, "em_analise");

  const p2 = F.executar("propor_mudar_etapa", { protocolo, etapa: "resolvido" }, { usuario: titular });
  Ac.confirmar(p2.proposta_id, titular);
  require("../src/demandas").editarDemanda(id, { etapa: "aguardando" }, titular);
  assert.throws(() => Ac.desfazer(p2.proposta_id, titular), /já mudou/);
  assert.match(F.executar("propor_mudar_etapa", { protocolo, etapa: "aguardando" }, { usuario: titular }).erro, /já está/);
});

test("rotas: pergunta, arquivo CSV → prévia → confirmar; recepção sem acesso; retenção", async () => {
  const h = (u) => ({ Cookie: u.cookie, Origin: base });
  let r = await fetch(`${base}/api/painel/assistente`, { headers: h(recepcao) });
  assert.equal(r.status, 403);
  r = await fetch(`${base}/api/painel/assistente`, { headers: h(assessor) });
  const ini = await r.json();
  assert.equal(ini.ia.ativa, true);
  assert.ok(ini.sugestoes.length);

  const fd = new FormData();
  fd.append("arquivo", new Blob(["Nome;Telefone;Bairro;Pedido\nPaulo Teste;19 97777-0000;Centro;Buraco na rua\nLia Teste;;Centro;Calçada quebrada\n"]), "pedidos.csv");
  r = await fetch(`${base}/api/painel/assistente/arquivo`, { method: "POST", headers: h(assessor), body: fd });
  assert.equal(r.status, 200);
  const a = await r.json();
  assert.equal(a.total, 2);
  const acao = a.novas.at(-1).cartoes[0].acao;
  assert.equal(acao.dados.total, 2);
  assert.equal(acao.dados.itens, undefined, "a conversa leva só a contagem");
  r = await fetch(`${base}/api/painel/assistente/acoes/${acao.id}`, { headers: h(titular) });
  assert.equal(r.status, 404, "ação de outra pessoa");
  r = await fetch(`${base}/api/painel/assistente/acoes/${acao.id}/confirmar`, { method: "POST", headers: { ...h(assessor), "Content-Type": "application/json" }, body: "{}" });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).resultado.criadas.length, 2);
  assert.ok(db.prepare("SELECT 1 FROM auditoria WHERE acao = 'assistente.confirmar' AND registro_id = ?").get(String(acao.id)));
  assert.ok(db.prepare("SELECT 1 FROM auditoria WHERE acao = 'assistente.arquivo'").get());

  // retenção: conversa antiga é apagada
  db.prepare("UPDATE conversas_assistente SET atualizado_em = '2000-01-01T00:00:00Z' WHERE id = ?").run(a.conversa.id);
  assert.ok(Ass.limparAntigas() >= 1);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM mensagens_assistente WHERE conversa_id = ?").get(a.conversa.id).n, 0);
});

test("limite de perguntas por hora", async () => {
  process.env.ASSISTENTE_LIMITE_HORA = "1";
  try {
    await assert.rejects(Ass.enviar(null, "quantas demandas?", titular), (e) => e.status === 429);
  } finally { delete process.env.ASSISTENTE_LIMITE_HORA; }
});
