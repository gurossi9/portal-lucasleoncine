"use strict";
/** Fase 7: mapa do mandato e lideranças. */
const H = require("../http");
const C = require("../configuracoes");
const M = require("../mapa/mapa");
const G = require("../mapa/geocodificador");
const L = require("../liderancas");
const { auditar } = require("../auditoria");
const { painel } = require("./registro");

const consulta = (req) => Object.fromEntries(new URL(req.url, "http://x").searchParams);
const ipHash = (req) => H.hashIp(H.ipCliente(req));
const CAMPOS_LID = ["nome", "municipe_id", "telefone", "email", "endereco", "bairro", "regioes", "latitude", "longitude", "observacoes", "ativo"];
const resumo = (l) => Object.fromEntries(CAMPOS_LID.map((k) => [k, l[k]]));

/* ----------------------------- Mapa ----------------------------- */
painel("get", "/api/painel/mapa", ["mapa", "ver"], (req, res, p, usuario) => H.json(res, 200, M.dados(usuario, consulta(req))));
painel("get", "/api/painel/mapa/bairros.geojson", ["mapa", "ver"], (req, res) => H.json(res, 200, M.bairrosGeojson()));
painel("get", "/api/painel/mapa/municipio.geojson", ["mapa", "ver"], (req, res) => H.json(res, 200, M.municipioGeojson()));

painel("patch", "/api/painel/mapa/config", ["mapa", "editar"], async (req, res, p, usuario) => {
  const c = await H.lerJson(req);
  const dias = parseInt(c.dias_sem_demanda);
  if (!(dias >= 7 && dias <= 3650)) throw new H.ErroHttp(422, "Informe um período entre 7 e 3650 dias.");
  const antes = M.configMapa();
  C.gravar("mapa", { ...antes, dias_sem_demanda: dias }, usuario.id);
  auditar({ usuario, acao: "mapa.config", tabela: "configuracoes", registro: "mapa", antes, depois: { dias_sem_demanda: dias }, ipHash: ipHash(req) });
  H.json(res, 200, M.configMapa());
});

painel("post", "/api/painel/mapa/bairros/importar", ["mapa", "editar"], async (req, res, p, usuario) => {
  const geo = await H.lerJson(req, 12 * 1024 * 1024);
  const r = M.importarBairros(geo);
  auditar({ usuario, acao: "mapa.importar_bairros", tabela: "bairros", detalhe: `${r.atualizados} atualizados, ${r.novos} novos, ${r.ignorados.length} ignorados`, ipHash: ipHash(req) });
  H.json(res, 200, r);
});

painel("delete", "/api/painel/mapa/bairros/poligonos", ["mapa", "excluir"], (req, res, p, usuario) => {
  const n = M.apagarPoligonos();
  auditar({ usuario, acao: "mapa.apagar_poligonos", tabela: "bairros", detalhe: `${n} polígonos`, ipHash: ipHash(req) });
  H.json(res, 200, { apagados: n });
});

// Localiza já (até 10 endereços; o restante segue em segundo plano a cada 10 minutos).
painel("post", "/api/painel/mapa/geocodificar", ["mapa", "editar"], async (req, res) => {
  const r = await G.processar(10);
  H.json(res, 200, { ...r, pendentes: G.pendentes(300).length });
});

/* ----------------------------- Lideranças ----------------------------- */
const lidOu404 = (id) => { const l = L.ficha(id); if (!l) throw new H.ErroHttp(404, "Liderança não encontrada."); return l; };

painel("get", "/api/painel/liderancas", ["liderancas", "ver"], (req, res) => H.json(res, 200, { itens: L.listar(consulta(req)) }));

painel("get", "/api/painel/liderancas.csv", ["liderancas", "exportar"], (req, res, p, usuario) => {
  const itens = L.listar({ ...consulta(req), ativos: "todos" });
  const esc = (v) => { const s = v == null ? "" : String(v); return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const linhas = itens.map((l) => [l.nome, l.telefone_formatado, l.email, l.endereco, l.bairro, l.regioes.join(", "), l.trazidos, l.demandas, l.ativo ? "Sim" : "Não"].map(esc).join(";"));
  auditar({ usuario, acao: "liderancas.exportar", tabela: "liderancas", detalhe: `${itens.length} lideranças`, ipHash: ipHash(req) });
  res.writeHead(200, { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="liderancas-${new Date().toISOString().slice(0, 10)}.csv"`, "Cache-Control": "no-store" });
  res.end("﻿" + ["Nome;Telefone;E-mail;Endereço;Bairro;Regiões;Pessoas trazidas;Demandas;Ativa", ...linhas].join("\r\n"));
});

painel("get", "/api/painel/liderancas/:id", ["liderancas", "ver"], (req, res, p) => H.json(res, 200, lidOu404(p.id)));

painel("post", "/api/painel/liderancas", ["liderancas", "criar"], async (req, res, p, usuario) => {
  const l = L.criar(await H.lerJson(req), usuario);
  auditar({ usuario, acao: "lideranca.criar", tabela: "liderancas", registro: String(l.id), depois: resumo(l), ipHash: ipHash(req) });
  H.json(res, 201, L.ficha(l.id));
});

painel("patch", "/api/painel/liderancas/:id", ["liderancas", "editar"], async (req, res, p, usuario) => {
  const { antes, depois } = L.editar(p.id, await H.lerJson(req));
  const campos = CAMPOS_LID.filter((k) => antes[k] !== depois[k]);
  if (campos.length) auditar({ usuario, acao: "lideranca.editar", tabela: "liderancas", registro: String(antes.id),
    antes: Object.fromEntries(campos.map((k) => [k, antes[k]])), depois: Object.fromEntries(campos.map((k) => [k, depois[k]])), ipHash: ipHash(req) });
  H.json(res, 200, L.ficha(antes.id));
});

painel("delete", "/api/painel/liderancas/:id", ["liderancas", "excluir"], (req, res, p, usuario) => {
  const antes = L.excluir(p.id);
  auditar({ usuario, acao: "lideranca.excluir", tabela: "liderancas", registro: String(antes.id), antes: resumo(antes), ipHash: ipHash(req) });
  H.json(res, 200, { ok: true });
});

// quem a liderança trouxe ao gabinete
painel("post", "/api/painel/liderancas/:id/municipes", ["liderancas", "editar"], async (req, res, p, usuario) => {
  const c = await H.lerJson(req);
  lidOu404(p.id);
  const r = L.vincularMunicipe(c.municipe_id, p.id);
  auditar({ usuario, acao: "lideranca.vincular", tabela: "municipes", registro: String(r.municipe.id),
    antes: { indicado_por_lideranca_id: r.antes }, depois: { indicado_por_lideranca_id: r.depois }, ipHash: ipHash(req) });
  H.json(res, 200, L.ficha(p.id));
});

painel("delete", "/api/painel/liderancas/:id/municipes/:mid", ["liderancas", "editar"], (req, res, p, usuario) => {
  lidOu404(p.id);
  const m = require("../db").db.prepare("SELECT indicado_por_lideranca_id l FROM municipes WHERE id = ?").get(Number(p.mid));
  if (!m || m.l !== Number(p.id)) throw new H.ErroHttp(404, "Este munícipe não está ligado a esta liderança.");
  const r = L.vincularMunicipe(p.mid, null);
  auditar({ usuario, acao: "lideranca.desvincular", tabela: "municipes", registro: String(r.municipe.id),
    antes: { indicado_por_lideranca_id: r.antes }, depois: { indicado_por_lideranca_id: null }, ipHash: ipHash(req) });
  H.json(res, 200, L.ficha(p.id));
});
