"use strict";
/** Rotas do painel: demandas (quadro, lista, ficha, fotos, encaminhamentos, mensagens), resumo e Indicação. */
const path = require("node:path");
const config = require("../config");
const { db } = require("../db");
const H = require("../http");
const D = require("../demandas");
const E = require("../estatisticas");
const fila = require("../fila");
const { CATEGORIAS, STATUS, ETAPAS, PRIORIDADES, ORIGENS } = require("../catalogo");
const { textoPadrao, textoFinal } = require("../documentos/indicacao");
const ia = require("../documentos/redacao-ia");
const { pode } = require("../permissoes");
const { auditar } = require("../auditoria");
const { modelos } = require("../modelos-mensagem");
const { formatarTelefone, ehCelular } = require("../telefone");
const { painel } = require("./registro");

const consulta = (req) => Object.fromEntries(new URL(req.url, "http://x").searchParams);
const ipHash = (req) => H.hashIp(H.ipCliente(req));
/** Aceita o id numérico ou o protocolo (LL-2026-000123). */
const demandaOu404 = (ref) => {
  const d = /^\d+$/.test(String(ref)) ? D.buscarPorId(ref) : D.buscarPorProtocolo(ref);
  if (!d) throw new H.ErroHttp(404, "Demanda não encontrada.");
  return d;
};
const processarFila = () => setImmediate(() => fila.processar().catch(console.error));

painel("get", "/api/painel/catalogo", ["demandas", "ver"], (req, res) =>
  H.json(res, 200, {
    categorias: CATEGORIAS, status: STATUS, etapas: ETAPAS, prioridades: PRIORIDADES, origens: ORIGENS, ia: ia.ativa(),
    tipos: db.prepare("SELECT id, nome, categoria, orgao_id, ativo FROM tipos_demanda ORDER BY ativo DESC, ordem, nome").all().map((x) => ({ ...x, ativo: !!x.ativo })),
    orgaos: db.prepare("SELECT id, nome, sigla, ativo FROM orgaos ORDER BY ativo DESC, nome").all().map((x) => ({ ...x, ativo: !!x.ativo })),
    pessoas: db.prepare("SELECT id, nome FROM usuarios WHERE ativo = 1 ORDER BY nome").all().map((x) => ({ ...x })),
    modelos_mensagem: Object.fromEntries(Object.entries(modelos()).map(([k, v]) => [k, v.nome])),
    bairros: db.prepare("SELECT DISTINCT bairro FROM demandas ORDER BY bairro").all().map((x) => x.bairro),
  }));

painel("get", "/api/painel/resumo", ["painel", "ver"], (req, res) => H.json(res, 200, E.resumo(consulta(req))));

painel("get", "/api/painel/demandas/contadores", ["demandas", "ver"], (req, res) => H.json(res, 200, { ...E.contadores() }));

painel("get", "/api/painel/demandas/quadro", ["demandas", "ver"], (req, res) =>
  H.json(res, 200, { linhas: E.quadro(consulta(req)).map((d) => D.paraApi(d, true)) }));

painel("get", "/api/painel/demandas", ["demandas", "ver"], (req, res) => {
  const out = E.listar(consulta(req));
  H.json(res, 200, { ...out, linhas: out.linhas.map((d) => D.paraApi(d, true)) });
});

painel("post", "/api/painel/demandas", ["demandas", "criar"], async (req, res, p, usuario) => {
  const c = await H.lerJson(req);
  if (c.municipe_novo && !pode(usuario, "municipes", "criar")) throw new H.ErroHttp(403, "Você não tem permissão para cadastrar munícipes.");
  const d = D.criarDemandaPainel(c, usuario);
  auditar({ usuario, acao: "demanda.criar", tabela: "demandas", registro: d.protocolo,
    depois: { titulo: d.titulo, origem: d.origem, municipe_id: d.municipe_id, prioridade: d.prioridade, responsavel_id: d.responsavel_id }, ipHash: ipHash(req) });
  processarFila();
  H.json(res, 201, D.paraApi(D.comNomes(d.id), true));
});

painel("get", "/api/painel/relatorio.csv", ["demandas", "exportar"], (req, res, p, usuario) => {
  const q = consulta(req);
  auditar({ usuario, acao: "demandas.exportar", tabela: "demandas", detalhe: `CSV com filtros ${JSON.stringify(q)}`, ipHash: ipHash(req) });
  const hoje = new Date().toISOString().slice(0, 10);
  res.writeHead(200, { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="demandas-${hoje}.csv"`, "Cache-Control": "no-store" });
  res.end(E.csv(q));
});

painel("get", "/api/painel/demandas/:id", ["demandas", "ver"], (req, res, p, usuario) => {
  const d = demandaOu404(p.id);
  const out = { ...D.paraApi(D.comNomes(d.id), true), historico: E.historico(d.id), tarefas: E.tarefas(d.id),
    fotos: D.fotos(d), encaminhamentos: D.encaminhamentos(d.id), whatsapp_formatado: formatarTelefone(d.whatsapp), tem_whatsapp: ehCelular(d.whatsapp),
    mensagens: db.prepare("SELECT m.criado_em, m.texto, u.nome enviado_por FROM demanda_mensagens m LEFT JOIN usuarios u ON u.id = m.enviado_por WHERE m.demanda_id = ? ORDER BY m.id DESC LIMIT 20").all(d.id).map((x) => ({ ...x })) };
  if (d.municipe_id && pode(usuario, "municipes", "ver")) {
    const m = db.prepare("SELECT id, nome, telefone, email, endereco, bairro, nascimento FROM municipes WHERE id = ?").get(d.municipe_id);
    if (m) out.municipe = { ...m, telefone_formatado: formatarTelefone(m.telefone),
      outras: db.prepare("SELECT protocolo, titulo, etapa, criado_em FROM demandas WHERE municipe_id = ? AND id <> ? ORDER BY id DESC LIMIT 10").all(d.municipe_id, d.id)
        .map((x) => ({ ...x, etapa_nome: ETAPAS[x.etapa]?.nome || x.etapa })) };
  }
  if (pode(usuario, "documentos", "ver")) Object.assign(out, { texto_padrao: textoPadrao(d), indicacao: textoFinal(d) });
  else Object.assign(out, { tem_docx: false, tem_pdf: false }); // documento oficial fica fora para quem não pode vê-lo
  H.json(res, 200, out);
});

/** Edita etapa, prioridade, responsável, prazo, tipo, órgão… (ou, como na versão 1.1, { status, numero_indicacao, nota }). */
painel("patch", "/api/painel/demandas/:id", ["demandas", "editar"], async (req, res, p, usuario) => {
  const corpo = await H.lerJson(req);
  const alvo = demandaOu404(p.id);
  let r;
  if (corpo.status !== undefined && corpo.etapa === undefined) {
    const antes = alvo;
    const depois = D.mudarStatus(alvo.id, corpo, usuario);
    r = { antes, depois, mudancas: antes.status !== depois.status ? ["etapa"] : [] };
  } else r = D.editarDemanda(alvo.id, corpo, usuario);
  if (r.mudancas.length || corpo.nota) {
    const pick = (o) => Object.fromEntries([...r.mudancas, "etapa"].map((k) => [k, o[k]]));
    auditar({ usuario, acao: r.mudancas.includes("etapa") ? "demanda.situacao" : "demanda.editar", tabela: "demandas", registro: r.depois.protocolo,
      antes: pick(r.antes), depois: pick(r.depois), detalhe: corpo.nota ? String(corpo.nota).slice(0, 200) : null, ipHash: ipHash(req) });
  }
  processarFila();
  H.json(res, 200, D.paraApi(D.comNomes(r.depois.id), true));
});

/* ---------------- Fotos ---------------- */
painel("post", "/api/painel/demandas/:id/fotos", ["demandas", "editar"], async (req, res, p, usuario) => {
  const d = demandaOu404(p.id);
  const fd = await H.lerFormulario(req, (config.seguranca.fotoMaxMB + 1) * 1024 * 1024);
  const id = await D.adicionarFoto(d.id, fd.get("foto"), fd.get("momento"), usuario);
  H.json(res, 201, { id, fotos: D.fotos(D.buscarPorId(d.id)) });
});
painel("get", "/api/painel/demandas/:id/fotos/:foto", ["demandas", "ver"], (req, res, p) => {
  const d = demandaOu404(p.id);
  const rel = p.foto === "cidadao" ? d.foto_arquivo : db.prepare("SELECT arquivo FROM demanda_fotos WHERE id = ? AND demanda_id = ?").get(Number(p.foto), d.id)?.arquivo;
  if (!rel) throw new H.ErroHttp(404, "Foto não encontrada.");
  H.enviarArquivo(res, path.join(config.pastas.dados, rel));
});
painel("delete", "/api/painel/demandas/:id/fotos/:foto", ["demandas", "excluir"], (req, res, p, usuario) => {
  const d = demandaOu404(p.id);
  D.removerFoto(d.id, p.foto, usuario);
  auditar({ usuario, acao: "demanda.foto_removida", tabela: "demandas", registro: d.protocolo, ipHash: ipHash(req) });
  H.json(res, 200, { fotos: D.fotos(D.buscarPorId(d.id)) });
});

/* ---------------- Encaminhamentos (checklist) ---------------- */
painel("post", "/api/painel/demandas/:id/encaminhamentos", ["demandas", "editar"], async (req, res, p, usuario) => {
  const c = await H.lerJson(req);
  H.json(res, 201, { encaminhamentos: D.adicionarEncaminhamento(demandaOu404(p.id).id, c.texto, usuario) });
});
painel("patch", "/api/painel/demandas/:id/encaminhamentos/:enc", ["demandas", "editar"], async (req, res, p, usuario) => {
  const c = await H.lerJson(req);
  H.json(res, 200, { encaminhamentos: D.marcarEncaminhamento(demandaOu404(p.id).id, p.enc, !!c.feito, usuario) });
});
painel("delete", "/api/painel/demandas/:id/encaminhamentos/:enc", ["demandas", "editar"], (req, res, p, usuario) =>
  H.json(res, 200, { encaminhamentos: D.removerEncaminhamento(demandaOu404(p.id).id, p.enc, usuario) }));

/* ---------------- Avisar o cidadão (wa.me) ---------------- */
painel("post", "/api/painel/demandas/:id/mensagem", ["demandas", "editar"], async (req, res, p, usuario) => {
  const c = await H.lerJson(req);
  const d = demandaOu404(p.id);
  const r = D.prepararMensagem(d.id, { modelo: c.modelo, texto: c.texto }, usuario);
  auditar({ usuario, acao: "demanda.mensagem", tabela: "demandas", registro: d.protocolo, detalhe: c.modelo || "livre", ipHash: ipHash(req) });
  H.json(res, 200, r);
});
painel("get", "/api/painel/demandas/:id/mensagem", ["demandas", "editar"], (req, res, p) => {
  const d = demandaOu404(p.id);
  H.json(res, 200, { texto: require("../modelos-mensagem").montar(consulta(req).modelo || d.etapa, d) });
});

/* ---------------- Indicação (versão 1.1) ---------------- */
/** Salva ajustes no texto da Indicação (ementa e corpo) e regenera o documento. Corpo vazio = volta ao texto automático. */
painel("post", "/api/painel/demandas/:id/indicacao", ["documentos", "editar"], async (req, res, p, usuario) => {
  const d = demandaOu404(p.id);
  const c = await H.lerJson(req);
  const ajustes = {};
  for (const k of ["ementa", "corpo"]) if (typeof c[k] === "string" && c[k].trim()) ajustes[k] = D.limpar(c[k], 4000);
  if (ajustes.ementa && !/^Indica\s/.test(ajustes.ementa)) throw new H.ErroHttp(422, "A ementa deve começar com \"Indica\".");
  db.prepare("UPDATE demandas SET texto_indicacao = ? WHERE id = ?").run(Object.keys(ajustes).length ? JSON.stringify(ajustes) : null, d.id);
  auditar({ usuario, acao: "indicacao.texto", tabela: "demandas", registro: d.protocolo,
    antes: d.texto_indicacao ? JSON.parse(d.texto_indicacao) : null, depois: Object.keys(ajustes).length ? ajustes : null });
  D.registrar(d.id, { tipo: "documento", etapa: d.etapa, nota: Object.keys(ajustes).length ? "Texto da Indicação ajustado" : "Indicação voltou ao texto automático", usuario });
  db.prepare("INSERT INTO tarefas (demanda_id, tipo) VALUES (?, 'documento')").run(d.id);
  await fila.processar();
  H.json(res, 200, D.paraApi(D.buscarPorId(d.id), true));
});

/** Descarta ajustes e a redação anterior e pede uma nova redação à IA. */
painel("post", "/api/painel/demandas/:id/indicacao/ia", ["documentos", "editar"], async (req, res, p, usuario) => {
  const d = demandaOu404(p.id);
  if (!ia.ativa()) throw new H.ErroHttp(409, "A redação por IA está desligada (IA_PROVEDOR no .env).");
  db.prepare("UPDATE demandas SET indicacao_ia = NULL, texto_indicacao = NULL WHERE id = ?").run(d.id);
  auditar({ usuario, acao: "indicacao.ia", tabela: "demandas", registro: d.protocolo });
  db.prepare("INSERT INTO tarefas (demanda_id, tipo) VALUES (?, 'documento')").run(d.id);
  await fila.processar();
  H.json(res, 200, D.paraApi(D.buscarPorId(d.id), true));
});

painel("post", "/api/painel/demandas/:id/reenviar", ["demandas", "editar"], async (req, res, p) => {
  const n = fila.reenviar(Number(demandaOu404(p.id).id));
  await fila.processar();
  H.json(res, 200, { reagendadas: n });
});

const arquivoDaDemanda = (campo) => (req, res, p) => {
  const d = demandaOu404(p.id); if (!d[campo]) throw new H.ErroHttp(404, "Arquivo ainda não disponível.");
  const abs = path.join(config.pastas.dados, d[campo]);
  H.enviarArquivo(res, abs, { download: campo === "foto_arquivo" ? null : path.basename(abs) });
};
painel("get", "/api/painel/demandas/:id/foto", ["demandas", "ver"], arquivoDaDemanda("foto_arquivo"));
painel("get", "/api/painel/demandas/:id/indicacao.docx", ["documentos", "ver"], arquivoDaDemanda("documento_docx"));
painel("get", "/api/painel/demandas/:id/indicacao.pdf", ["documentos", "ver"], arquivoDaDemanda("documento_pdf"));
