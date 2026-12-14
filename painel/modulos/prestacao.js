/* Módulo "Prestação de contas" (fase 10): indicadores do mandato por período e emendas parlamentares.
   Rotas: #/prestacao (indicadores) · #/prestacao/emendas · #/prestacao/emendas/12 (abre a emenda)
   Exporta PDF/Word e liga a página pública (/prestacao.html), que nunca mostra dado pessoal de munícipe. */
(function () {
  "use strict";
  const { $, esc, fmt, brl, dataBR, debounce, api, post, toast } = Painel;
  const URL_P = "/api/painel/prestacao", URL_E = "/api/painel/emendas";
  const ler = (k, p) => { try { return JSON.parse(localStorage.getItem("prestacao." + k)) ?? p; } catch { return p; } };
  const gravar = (k, v) => { try { localStorage.setItem("prestacao." + k, JSON.stringify(v)); } catch { /* sem armazenamento */ } };
  const num = (v, casas = 1) => (v == null ? "—" : Number(v).toLocaleString("pt-BR", { maximumFractionDigits: casas }));

  const abas = (atual) => `<nav class="abas" aria-label="Prestação de contas">
    <a href="#/prestacao" ${atual === "ind" ? 'aria-current="page"' : ""}>Indicadores</a>
    ${Painel.pode("emendas") ? `<a href="#/prestacao/emendas" ${atual === "em" ? 'aria-current="page"' : ""}>Emendas</a>` : ""}</nav>`;

  function render(container, ctx) {
    if (ctx.params[0] === "emendas" && Painel.pode("emendas")) return telaEmendas(container, ctx, ctx.params[1] ? Number(ctx.params[1]) : null);
    return telaIndicadores(container, ctx);
  }

  /* ----------------------------- Leaflet sob demanda (o mesmo do Mapa) ----------------------------- */
  let carregando = null;
  function carregarLeaflet() {
    if (window.L) return Promise.resolve();
    if (carregando) return carregando;
    const css = document.createElement("link"); css.rel = "stylesheet"; css.href = "vendor/leaflet.css"; document.head.prepend(css);
    carregando = new Promise((ok, falha) => { const s = document.createElement("script"); s.src = "vendor/leaflet.js"; s.onload = ok; s.onerror = () => falha(new Error("Não foi possível carregar o mapa.")); document.head.append(s); });
    return carregando;
  }

  /* ----------------------------- Indicadores ----------------------------- */
  function telaIndicadores(container, ctx) {
    const est = { vivo: true, mapa: null, camada: null, dados: null };
    const filtro = { periodo: "ano", ...ler("filtro", {}) };
    container.innerHTML = `<h1 class="titulo-pagina">${esc(ctx.nome)}</h1>${abas("ind")}
      <section class="filtros pc-periodo" aria-label="Período">
        <label>Período<select id="pc-periodo">
          <option value="30d">Últimos 30 dias</option><option value="90d">Últimos 90 dias</option><option value="ano">Este ano</option>
          <option value="mandato">Mandato atual</option><option value="livre">Datas escolhidas…</option></select></label>
        <label class="pc-livre">De<input type="date" id="pc-de"></label>
        <label class="pc-livre">Até<input type="date" id="pc-ate"></label>
        <p class="dica" id="pc-rotulo"></p>
      </section>
      <div id="pc-publica"></div>
      <section class="pc-destaque cartao" id="pc-heroi" aria-live="polite"><p class="dica">Carregando…</p></section>
      <section class="kpis" id="pc-kpis" aria-label="Indicadores"></section>
      <div class="pc-grade">
        <section class="cartao"><header class="cartao__topo"><h2>Mês a mês</h2><span class="pc-leg"><i class="reg"></i>Registradas <i class="res"></i>Resolvidas</span></header>
          <div id="pc-grafico" class="pc-grafico"></div></section>
        <section class="cartao"><header class="cartao__topo"><h2>Onde o mandato atuou</h2><span class="dica" id="pc-mapa-dica"></span></header>
          <div id="pc-mapa" class="pc-mapa" role="img" aria-label="Mapa dos bairros onde o mandato atuou"></div></section>
      </div>
      <div class="pc-grade">
        <section class="cartao"><header class="cartao__topo"><h2>Bairros</h2></header><div id="pc-bairros"></div></section>
        <section class="cartao"><header class="cartao__topo"><h2>Destaques</h2></header><div id="pc-destaques"></div></section>
      </div>`;

    const acoes = [];
    if (Painel.pode("prestacao", "exportar")) acoes.push('<a class="btn" id="pc-pdf" href="#">Exportar PDF</a>', '<a class="btn btn--sec" id="pc-word" href="#">Word</a>');
    $("#topo-acoes").innerHTML = acoes.join("");

    const sel = $("#pc-periodo");
    sel.value = filtro.periodo;
    if (filtro.de) $("#pc-de").value = filtro.de;
    if (filtro.ate) $("#pc-ate").value = filtro.ate;
    const consulta = () => {
      const p = new URLSearchParams({ periodo: sel.value });
      if (sel.value === "livre") { p.set("de", $("#pc-de").value); p.set("ate", $("#pc-ate").value); }
      return p;
    };
    const mostrarLivre = () => container.querySelectorAll(".pc-livre").forEach((l) => (l.hidden = sel.value !== "livre"));
    mostrarLivre();
    const mudar = () => {
      mostrarLivre();
      if (sel.value === "livre" && (!$("#pc-de").value || !$("#pc-ate").value)) {
        if (!$("#pc-de").value && est.dados) { $("#pc-de").value = est.dados.periodo.de; $("#pc-ate").value = est.dados.periodo.ate; }
        else return;
      }
      gravar("filtro", { periodo: sel.value, de: $("#pc-de").value, ate: $("#pc-ate").value });
      carregar();
    };
    sel.addEventListener("change", mudar);
    $("#pc-de").addEventListener("change", mudar);
    $("#pc-ate").addEventListener("change", mudar);
    const baixar = (formato) => (e) => {
      e.preventDefault();
      const a = document.createElement("a");
      a.href = `${URL_P}/arquivo?${consulta()}&formato=${formato}`;
      a.download = "";
      document.body.append(a); a.click(); a.remove();
      toast(formato === "pdf" ? "Gerando o PDF…" : "Gerando o Word…");
    };
    $("#pc-pdf")?.addEventListener("click", baixar("pdf"));
    $("#pc-word")?.addEventListener("click", baixar("docx"));

    async function carregar() {
      let d;
      try { d = await api(`${URL_P}?${consulta()}`); }
      catch (e) { $("#pc-heroi").innerHTML = `<p class="aviso">${esc(e.message)}</p>`; return; }
      if (!est.vivo) return;
      est.dados = d;
      $("#pc-rotulo").textContent = `${dataBR(d.periodo.de + "T12:00:00")} a ${dataBR(d.periodo.ate + "T12:00:00")}${d.periodo.tipo === "mandato" ? " (início do mandato configurado em MANDATO_INICIO)" : ""}`;
      publicacao(d.publicacao);
      indicadores(d.indicadores);
      grafico(d.mensal);
      bairros(d.bairros);
      destaques(d);
      mapa(d).catch((e) => { $("#pc-mapa").innerHTML = `<p class="dica">${esc(e.message)}</p>`; });
    }

    function publicacao(p) {
      const podeEditar = Painel.pode("prestacao", "editar");
      $("#pc-publica").innerHTML = `<div class="pc-publica ${p.ativa ? "pc-publica--ativa" : ""}">
        <div><strong>Página pública ${p.ativa ? "no ar" : "desligada"}</strong>
          <span class="dica">${p.ativa ? `Qualquer pessoa vê os números agregados (sem nenhum dado de munícipe) em <a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.url.replace(/^https?:\/\//, ""))}</a>.`
            : "Publique para ter um link compartilhável com estes números (sem nenhum dado pessoal de munícipe)."}</span></div>
        ${podeEditar ? `<button type="button" class="btn ${p.ativa ? "btn--sec" : ""}" id="pc-publicar">${p.ativa ? "Tirar do ar" : "Publicar página"}</button>` : ""}
        ${p.ativa ? '<button type="button" class="btn btn--sec" id="pc-copiar">Copiar link</button>' : ""}</div>`;
      $("#pc-copiar")?.addEventListener("click", () => navigator.clipboard?.writeText(p.url).then(() => toast("Link copiado", "ok"), () => toast(p.url)));
      $("#pc-publicar")?.addEventListener("click", async () => {
        if (!p.ativa) {
          const r = await Painel.dialogo({ titulo: "Publicar prestação de contas",
            html: `<p>A página pública mostra só números agregados: demandas registradas e resolvidas, bairros, proposições, emendas e compromissos.
              Nenhum nome, telefone, endereço ou texto de demanda aparece. Bairros com menos de 3 demandas aparecem como "1 a 2".</p>`,
            botoes: [{ valor: "cancelar", texto: "Cancelar", classe: "btn--sec", submit: false }, { valor: "ok", texto: "Publicar" }] });
          if (r.valor !== "ok") return;
        }
        try { const n = await post(`${URL_P}/publicacao`, { ativa: !p.ativa }, "PUT"); publicacao(n); toast(n.ativa ? "Página pública no ar" : "Página pública desligada", "ok"); }
        catch (e) { toast(e.message); }
      });
    }

    function indicadores(i) {
      $("#pc-heroi").innerHTML = `<div class="pc-heroi__num"><small>Demandas resolvidas</small><strong>${fmt.format(i.resolvidas)}</strong></div>
        <div class="pc-heroi__pct"><div class="pc-anel" style="--p:${Math.min(100, i.pct_resolvidas)}"><span>${num(i.pct_resolvidas)}%</span></div>
          <p>das <strong>${fmt.format(i.registradas)}</strong> demandas registradas no período já foram resolvidas${i.em_andamento ? ` · ${fmt.format(i.em_andamento)} em andamento` : ""}</p></div>`;
      const k = (rot, val, sub) => `<div class="kpi"><small>${rot}</small><strong>${val}</strong><span>${sub || "&nbsp;"}</span></div>`;
      $("#pc-kpis").innerHTML = [
        k("Demandas registradas", fmt.format(i.registradas)),
        k("Munícipes atendidos", fmt.format(i.municipes_atendidos), "pessoas com demanda no período"),
        k("Bairros alcançados", fmt.format(i.bairros_alcancados)),
        k("Tempo médio para resolver", i.tempo_medio_dias == null ? "—" : `${num(i.tempo_medio_dias)} <small>dias</small>`),
        k("Proposições", fmt.format(i.proposicoes), i.proposicoes_aprovadas != null ? `${fmt.format(i.proposicoes_aprovadas)} aprovadas` : "documentos protocolados"),
        k("Compromissos cumpridos", fmt.format(i.compromissos), i.compromissos_vereador ? `${fmt.format(i.compromissos_vereador)} na agenda do vereador` : ""),
        k(`Emendas ${i.emendas_anos}`, fmt.format(i.emendas), i.emendas ? `${brl(i.emendas_destinado)} · ${num(i.emendas_pct_pago)}% pago · ${fmt.format(i.emendas_entregues)} entregue(s)` : ""),
        i.sessoes ? k("Presença nas sessões", `${num(i.presenca_pct)}%`, `${fmt.format(i.sessoes)} sessões com chamada`) : "",
      ].join("");
    }

    function grafico(meses) {
      const maior = Math.max(1, ...meses.map((m) => Math.max(m.registradas, m.resolvidas)));
      const h = (v) => `${Math.max(v ? 3 : 0, Math.round((v / maior) * 100))}%`;
      $("#pc-grafico").innerHTML = meses.length ? `<div class="pc-barras" style="--n:${meses.length}">${meses.map((m) => `
          <div class="pc-mes" title="${esc(m.rotulo)}: ${m.registradas} registrada(s), ${m.resolvidas} resolvida(s)">
            <div class="pc-colunas"><span class="reg" style="height:${h(m.registradas)}"><b>${m.registradas || ""}</b></span><span class="res" style="height:${h(m.resolvidas)}"><b>${m.resolvidas || ""}</b></span></div>
            <small>${esc(m.rotulo)}</small></div>`).join("")}</div>
        <details class="pc-tabela"><summary>Ver em tabela</summary><table class="tabela"><thead><tr><th>Mês</th><th>Registradas</th><th>Resolvidas</th></tr></thead>
          <tbody>${meses.map((m) => `<tr><td>${esc(m.rotulo)}</td><td>${m.registradas}</td><td>${m.resolvidas}</td></tr>`).join("")}</tbody></table></details>`
        : '<p class="vazio">Sem meses no período.</p>';
    }

    function bairros(lista) {
      $("#pc-bairros").innerHTML = lista.length ? `<div class="tabela-rolagem pc-bairros"><table class="tabela"><thead><tr><th>Bairro</th><th>Demandas</th><th>Resolvidas</th><th>Emendas</th></tr></thead>
        <tbody>${lista.map((b) => `<tr><td>${esc(b.nome)}</td><td>${fmt.format(b.demandas)}</td><td>${fmt.format(b.resolvidas)}</td>
          <td>${b.emendas ? `${b.emendas} <small class="dica">${brl(b.emendas_valor)}</small>` : "—"}</td></tr>`).join("")}</tbody></table></div>`
        : '<p class="vazio">Nenhum registro no período.</p>';
    }

    function destaques(d) {
      const p = d.proposicoes.destaques, e = d.emendas_entregues;
      $("#pc-destaques").innerHTML = (p.length ? `<h3 class="pc-sub">Proposições aprovadas</h3><ul class="mini-lista">${p.map((x) => `<li><strong>${esc(x.rotulo)}</strong><br><small>${esc(x.ementa)}</small></li>`).join("")}</ul>` : "")
        + (e.length ? `<h3 class="pc-sub">Emendas entregues</h3><ul class="mini-lista">${e.map((x) => `<li><strong>${esc(x.rotulo)}</strong> · ${brl(x.valor)}<br><small>${esc(x.objeto)}${x.bairro ? ` — ${esc(x.bairro)}` : ""}</small></li>`).join("")}</ul>` : "")
        + (d.proposicoes.por_tipo.length ? `<h3 class="pc-sub">Proposições por tipo</h3><ul class="mini-lista">${d.proposicoes.por_tipo.slice(0, 8).map((t) =>
          `<li>${esc(t.tipo)} <small class="dica">${fmt.format(t.total)}${t.aprovadas ? ` · ${fmt.format(t.aprovadas)} aprovada(s)` : ""}</small></li>`).join("")}</ul>` : "")
        || '<p class="vazio">Sem proposições aprovadas nem emendas entregues no período.</p>';
    }

    async function mapa(d) {
      await carregarLeaflet();
      if (!est.vivo) return;
      const L = window.L;
      if (!est.mapa) {
        est.mapa = L.map("pc-mapa", { scrollWheelZoom: false, minZoom: 11, maxZoom: 17 }).setView(d.mapa.centro, 12);
        L.tileLayer(d.mapa.tiles, { attribution: esc(d.mapa.credito) + " · Contorno: IBGE", maxZoom: 19 }).addTo(est.mapa);
        api("/api/municipio.geojson").then((g) => {
          if (!est.vivo) return;
          const c = L.geoJSON(g, { style: { color: "#012355", weight: 2, fill: false, dashArray: "6 4" }, interactive: false }).addTo(est.mapa);
          est.mapa.fitBounds(c.getBounds(), { padding: [8, 8] });
        }).catch(() => {});
      }
      est.camada?.remove();
      est.camada = desenharBairros(L, d.bairros).addTo(est.mapa);
      const sem = d.bairros.filter((b) => b.lat == null).length;
      $("#pc-mapa-dica").textContent = sem ? `${sem} bairro(s) sem posição no mapa` : "";
    }

    carregar();
    return () => { est.vivo = false; est.mapa?.remove(); };
  }

  /** Círculos por bairro: tamanho = demandas + emendas; anel verde quando há emenda. (Usado também na página pública.) */
  function desenharBairros(L, lista) {
    const g = L.layerGroup();
    const maior = Math.max(1, ...lista.map((b) => (b.demandas || 0) + (b.emendas || 0)));
    for (const b of lista) if (b.lat != null) {
      const total = (b.demandas || 0) + (b.emendas || 0);
      L.circleMarker([b.lat, b.lng], { radius: 6 + 16 * Math.sqrt(total / maior), color: b.emendas ? "#12A150" : "#fff", weight: b.emendas ? 3 : 1.5,
        fillColor: "#0F5398", fillOpacity: 0.55 })
        .bindTooltip(`<strong>${esc(b.nome)}</strong><br>${b.poucas ? "1 a 2 demandas" : `${fmt.format(b.demandas || 0)} demanda(s), ${fmt.format(b.resolvidas || 0)} resolvida(s)`}${b.emendas ? `<br>${b.emendas} emenda(s) · ${brl(b.emendas_valor)}` : ""}`)
        .addTo(g);
    }
    return g;
  }

  /* ----------------------------- Emendas ----------------------------- */
  function telaEmendas(container, ctx, abrirId) {
    const est = { vivo: true, dados: null };
    let filtroInicial = {};
    try { filtroInicial = JSON.parse(sessionStorage.getItem("emendas.filtro") || "{}"); sessionStorage.removeItem("emendas.filtro"); } catch { /* ok */ }
    container.innerHTML = `<h1 class="titulo-pagina">${esc(ctx.nome)}</h1>${abas("em")}
      <section class="kpis" id="em-kpis" aria-label="Totais das emendas"></section>
      <section class="filtros" aria-label="Filtros">
        <label>Ano<select id="em-ano"><option value="">Todos</option></select></label>
        <label>Status<select id="em-status"><option value="">Todos</option></select></label>
        <label>Área<select id="em-area"><option value="">Todas</option></select></label>
        <label>Bairro<input id="em-bairro" list="em-bairros" placeholder="Todos"></label>
        <label>Busca<input type="search" id="em-busca" placeholder="Objeto, número, beneficiário…"></label>
        <datalist id="em-bairros"></datalist>
      </section>
      <section class="cartao"><div class="tabela-rolagem"><table class="lista em-lista"><thead><tr><th>Emenda</th><th>Objeto</th><th>Bairro</th><th>Indicado</th><th>Pago</th><th>Status</th></tr></thead>
        <tbody id="em-linhas"><tr><td colspan="6" class="dica">Carregando…</td></tr></tbody></table></div></section>`;
    const acoes = [];
    if (Painel.pode("emendas", "criar")) acoes.push('<button class="btn" type="button" id="em-nova">Nova emenda</button>');
    if (Painel.pode("emendas", "exportar")) acoes.push('<a class="btn btn--sec" id="em-csv" href="#">Exportar CSV</a>');
    $("#topo-acoes").innerHTML = acoes.join("");
    if (filtroInicial.bairro) $("#em-bairro").value = filtroInicial.bairro;

    const consulta = () => {
      const p = new URLSearchParams();
      for (const k of ["ano", "status", "area", "bairro", "busca"]) { const v = $("#em-" + k).value.trim(); if (v) p.set(k, v); }
      return p;
    };

    async function carregar() {
      const d = await api(`${URL_E}?${consulta()}`);
      if (!est.vivo) return;
      const primeira = !est.dados;
      est.dados = d;
      if (primeira) {
        d.anos.forEach((a) => $("#em-ano").add(new Option(a, a)));
        Object.entries(d.status).forEach(([k, s]) => $("#em-status").add(new Option(s.nome, k)));
        Object.entries(d.areas).forEach(([k, n]) => $("#em-area").add(new Option(n, k)));
        $("#em-bairros").innerHTML = d.bairros.map((b) => `<option value="${esc(b)}">`).join("");
      }
      const t = d.totais;
      $("#em-kpis").innerHTML = `
        <div class="kpi"><small>Total destinado</small><strong>${brl(t.destinado)}</strong><span>${fmt.format(t.quantidade)} emenda(s)</span></div>
        <div class="kpi"><small>Já pago</small><strong>${brl(t.pago)}</strong><span><span class="em-progresso" style="--p:${Math.min(100, t.pct_pago)}"></span> ${num(t.pct_pago)}% do total</span></div>
        <div class="kpi"><small>Entregues</small><strong>${fmt.format(t.entregues)}</strong><span>${t.quantidade ? `${num((100 * t.entregues) / t.quantidade)}% das emendas` : "&nbsp;"}</span></div>
        <div class="kpi"><small>Bairros atendidos</small><strong>${fmt.format(t.bairros)}</strong><span>&nbsp;</span></div>`;
      $("#em-linhas").innerHTML = d.itens.map((e) => `<tr data-id="${e.id}" tabindex="0" class="clicavel">
          <td><strong>${esc(e.numero ? `${e.numero}/${e.ano}` : `${e.ano}`)}</strong>${e.demo ? ' <span class="selo selo--demo">exemplo</span>' : ""}<br><small class="dica">${esc(e.area_nome)}</small></td>
          <td>${esc(e.objeto)}${e.beneficiario ? `<br><small class="dica">${esc(e.beneficiario)}</small>` : ""}</td>
          <td>${esc(e.bairro || "—")}${e.latitude == null && (e.endereco || e.bairro) ? '<br><small class="dica">sem ponto no mapa</small>' : ""}</td>
          <td class="num">${brl(e.valor_indicado)}</td>
          <td class="num">${brl(e.valor_pago)}<br><span class="em-progresso" style="--p:${Math.min(100, e.pct_pago)}" title="${num(e.pct_pago)}% pago"></span></td>
          <td><span class="selo selo--emenda-${esc(e.status)}">${esc(e.status_nome)}</span></td></tr>`).join("")
        || `<tr><td colspan="6" class="vazio">${consulta().toString() ? "Nenhuma emenda com esses filtros." : "Nenhuma emenda cadastrada ainda."}</td></tr>`;
      document.querySelectorAll("#em-linhas tr[data-id]").forEach((tr) => {
        const abrir = () => ficha(Number(tr.dataset.id));
        tr.addEventListener("click", abrir);
        tr.addEventListener("keydown", (e) => { if (e.key === "Enter") abrir(); });
      });
    }

    for (const k of ["ano", "status", "area"]) $("#em-" + k).addEventListener("change", carregar);
    $("#em-bairro").addEventListener("change", carregar);
    $("#em-busca").addEventListener("input", debounce(carregar, 300));
    $("#em-nova")?.addEventListener("click", async () => { const r = await formulario(null); if (r) { await carregar(); ficha(r.id); } });
    $("#em-csv")?.addEventListener("click", (e) => { e.preventDefault(); location.href = `/api/painel/emendas.csv?${consulta()}`; });

    function campos(e = {}) {
      const d = est.dados;
      const v = (x) => (x ? String(x).replace(".", ",") : "");
      return `<div class="form form--grade">
        <label>Número<input name="numero" maxlength="30" value="${esc(e.numero || "")}" placeholder="ex.: 12"></label>
        <label>Ano<input name="ano" type="number" min="2000" max="2100" required value="${esc(e.ano || new Date().getFullYear())}"></label>
        <label class="span-2">Objeto<textarea name="objeto" rows="2" required minlength="5" maxlength="600">${esc(e.objeto || "")}</textarea></label>
        <label>Órgão<select name="orgao_id"><option value="">—</option>${d.orgaos.map((o) => `<option value="${o.id}" ${o.id === e.orgao_id ? "selected" : ""}>${esc(o.nome)}</option>`).join("")}</select></label>
        <label>Beneficiário<input name="beneficiario" maxlength="200" value="${esc(e.beneficiario || "")}" placeholder="Entidade, escola, unidade…"></label>
        <label>Área<select name="area">${Object.entries(d.areas).map(([k, n]) => `<option value="${k}" ${k === (e.area || "outros") ? "selected" : ""}>${esc(n)}</option>`).join("")}</select></label>
        <label>Bairro<input name="bairro" maxlength="80" list="em-bairros" value="${esc(e.bairro || "")}"></label>
        <label class="span-2">Local / endereço<input name="endereco" maxlength="200" value="${esc(e.endereco || "")}" placeholder="Rua, número (para o ponto no mapa)"></label>
        <label>Valor indicado (R$)<input name="valor_indicado" inputmode="decimal" required value="${esc(v(e.valor_indicado))}" placeholder="150.000,00"></label>
        <label>Valor empenhado (R$)<input name="valor_empenhado" inputmode="decimal" value="${esc(v(e.valor_empenhado))}"></label>
        <label>Valor pago (R$)<input name="valor_pago" inputmode="decimal" value="${esc(v(e.valor_pago))}"></label>
        <label>Status<select name="status">${Object.entries(d.status).map(([k, s]) => `<option value="${k}" ${k === (e.status || "indicada") ? "selected" : ""}>${esc(s.nome)}</option>`).join("")}</select></label>
        <label class="em-entregue-em">Entregue em<input name="entregue_em" type="date" value="${esc(e.entregue_em || "")}"></label>
        <label class="span-2">Observações<textarea name="observacoes" rows="2" maxlength="2000">${esc(e.observacoes || "")}</textarea></label>
      </div>`;
    }

    function formulario(e) {
      return new Promise((fim) => Painel.dialogo({
        titulo: e ? `Editar ${e.rotulo}` : "Nova emenda", html: campos(e || {}),
        botoes: [{ valor: "cancelar", texto: "Cancelar", classe: "btn--sec", submit: false }, { valor: "ok", texto: "Salvar" }],
        aoAbrir(dlg) {
          const form = dlg.querySelector("form");
          const st = form.querySelector('[name="status"]'), ent = form.querySelector(".em-entregue-em");
          const ver = () => (ent.hidden = st.value !== "entregue");
          st.addEventListener("change", ver); ver();
          dlg.addEventListener("close", () => fim(null));
          form.addEventListener("submit", async (ev) => {
            if (ev.submitter && ev.submitter.value !== "ok") return;
            ev.preventDefault();
            const f = Object.fromEntries(new FormData(form));
            if (f.status !== "entregue") delete f.entregue_em;
            try {
              const r = e ? await post(`${URL_E}/${e.id}`, f, "PATCH") : await post(URL_E, f);
              fim(r); dlg.close("ok"); toast("Emenda salva", "ok");
            } catch (err) { toast(err.message); }
          });
        },
      }));
    }

    async function ficha(id) {
      let e;
      try { e = await api(`${URL_E}/${id}`); } catch (err) { toast(err.message); return; }
      if (location.hash !== `#/prestacao/emendas/${id}`) history.replaceState(null, "", `#/prestacao/emendas/${id}`);
      const podeEditar = Painel.pode("emendas", "editar"), podeExcluir = Painel.pode("emendas", "excluir");
      const proximo = Object.keys(est.dados.status).find((k) => est.dados.status[k].ordem === est.dados.status[e.status].ordem + 1);
      const botoes = [{ valor: "fechar", texto: "Fechar", classe: "btn--sec", submit: false }];
      if (podeExcluir) botoes.unshift({ valor: "excluir", texto: "Excluir", classe: "btn--sec btn--perigo", submit: false });
      if (podeEditar) botoes.push({ valor: "editar", texto: "Editar", classe: "btn--sec", submit: false });
      if (podeEditar && proximo) botoes.push({ valor: "avancar", texto: `Marcar como ${est.dados.status[proximo].nome}`, submit: false });
      const r = await Painel.dialogo({
        titulo: e.rotulo,
        html: `<p><span class="selo selo--emenda-${esc(e.status)}">${esc(e.status_nome)}</span> ${e.demo ? '<span class="selo selo--demo">exemplo</span>' : ""}</p>
          <p>${esc(e.objeto)}</p>
          <dl class="dados dados--compacto">
            <dt>Área</dt><dd>${esc(e.area_nome)}</dd>
            <dt>Órgão</dt><dd>${esc(e.orgao || "—")}</dd>
            <dt>Beneficiário</dt><dd>${esc(e.beneficiario || "—")}</dd>
            <dt>Local</dt><dd>${esc([e.endereco, e.bairro].filter(Boolean).join(" — ") || "—")}</dd>
            <dt>No mapa</dt><dd>${e.latitude != null ? (e.geo_origem === "geocodificado" ? "ponto aproximado (pelo endereço)" : "sim") : e.endereco ? "aguardando localização" : "sem endereço"}</dd>
            <dt>Indicado</dt><dd>${brl(e.valor_indicado)}</dd>
            <dt>Empenhado</dt><dd>${brl(e.valor_empenhado)}</dd>
            <dt>Pago</dt><dd>${brl(e.valor_pago)} <small class="dica">(${num(e.pct_pago)}%)</small></dd>
            ${e.entregue_em ? `<dt>Entregue em</dt><dd>${dataBR(e.entregue_em + "T12:00:00")}</dd>` : ""}
            ${e.observacoes ? `<dt>Observações</dt><dd class="pre">${esc(e.observacoes)}</dd>` : ""}
          </dl>
          <h3 class="pc-sub">Histórico</h3>
          <ul class="mini-lista">${e.historico.map((h) => `<li><strong>${esc(h.status_nome)}</strong> <small class="dica">${dataBR(h.em, true)}${h.usuario ? ` · ${esc(h.usuario)}` : ""}</small>${h.nota ? `<br><small>${esc(h.nota)}</small>` : ""}</li>`).join("")}</ul>`,
        botoes,
      });
      if (location.hash.startsWith("#/prestacao/emendas/")) history.replaceState(null, "", "#/prestacao/emendas");
      if (r.valor === "editar") { if (await formulario(e)) { await carregar(); ficha(e.id); } }
      else if (r.valor === "avancar") {
        const c = { status: proximo };
        if (proximo === "paga" && !e.valor_pago) c.valor_pago = e.valor_empenhado || e.valor_indicado;
        if (proximo === "empenhada" && !e.valor_empenhado) c.valor_empenhado = e.valor_indicado;
        try { await post(`${URL_E}/${e.id}`, c, "PATCH"); toast(`Emenda marcada como ${est.dados.status[proximo].nome}`, "ok"); await carregar(); ficha(e.id); }
        catch (err) { toast(err.message); }
      } else if (r.valor === "excluir") {
        const c = await Painel.dialogo({ titulo: "Excluir emenda", html: `<p>Excluir <strong>${esc(e.rotulo)}</strong>? O histórico dela também será apagado.</p>`,
          botoes: [{ valor: "cancelar", texto: "Cancelar", classe: "btn--sec", submit: false }, { valor: "ok", texto: "Excluir", classe: "btn--perigo" }] });
        if (c.valor === "ok") { try { await post(`${URL_E}/${e.id}`, {}, "DELETE"); toast("Emenda excluída", "ok"); carregar(); } catch (err) { toast(err.message); } }
      }
    }

    carregar().then(() => { if (abrirId) ficha(abrirId); }).catch((e) => { $("#em-linhas").innerHTML = `<tr><td colspan="6" class="aviso">${esc(e.message)}</td></tr>`; });
    return () => { est.vivo = false; };
  }

  Painel.modulos.prestacao = { render };
  Painel.prestacaoBairros = desenharBairros;
})();
