/* Módulo "Mapa" (fase 7): mapa do mandato com camadas e bairros; aba "Lideranças" (modulos/liderancas.js).
   Rotas: #/mapa · #/mapa/liderancas · #/mapa/liderancas/12
   O Leaflet (vendor/) só é carregado ao abrir o mapa. */
(function () {
  "use strict";
  const { $, esc, fmt, brl, dataBR, debounce, api, post, toast } = Painel;
  const ler = (k, p) => { try { return JSON.parse(localStorage.getItem("mapa." + k)) ?? p; } catch { return p; } };
  const gravar = (k, v) => { try { localStorage.setItem("mapa." + k, JSON.stringify(v)); } catch { /* sem armazenamento */ } };

  const abas = (atual) => Painel.pode("liderancas") ? `<nav class="abas" aria-label="Mapa"><a href="#/mapa" ${atual === "mapa" ? 'aria-current="page"' : ""}>Mapa</a>
    <a href="#/mapa/liderancas" ${atual === "lid" ? 'aria-current="page"' : ""}>Lideranças</a></nav>` : "";
  Painel.mapaAbas = abas;

  function render(container, ctx) {
    if (ctx.params[0] === "liderancas") return Painel.liderancas(container, ctx, ctx.params[1] ? Number(ctx.params[1]) : null);
    return telaMapa(container, ctx);
  }

  /* ----------------------------- Leaflet sob demanda ----------------------------- */
  let carregando = null;
  function carregarLeaflet() {
    if (window.L?.heatLayer) return Promise.resolve();
    if (carregando) return carregando;
    const script = (src) => new Promise((ok, falha) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => falha(new Error("Não foi possível carregar o mapa.")); document.head.append(s); });
    const css = document.createElement("link"); css.rel = "stylesheet"; css.href = "vendor/leaflet.css"; document.head.prepend(css);
    carregando = script("vendor/leaflet.js").then(() => script("vendor/leaflet-heat.js"));
    return carregando;
  }

  const cor = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim() || "#0a4fd6";
  const CAMADAS = [
    ["demandas", "Demandas", true], ["calor", "Mapa de calor", false], ["municipes", "Munícipes", false],
    ["liderancas", "Lideranças", true], ["semRecente", "Bairros sem demanda recente", true], ["emendas", "Emendas", true],
  ];

  /* ----------------------------- Tela do mapa ----------------------------- */
  function telaMapa(container, ctx) {
    const est = { vivo: true, mapa: null, grupos: {}, dados: null, bairroSel: null, poligonos: null };
    const camadas = { ...Object.fromEntries(CAMADAS.map(([k, , p]) => [k, p])), ...ler("camadas", {}) };
    const podeEditar = Painel.pode("mapa", "editar");
    container.innerHTML = `<h1 class="titulo-pagina">${esc(ctx.nome)}</h1>${abas("mapa")}
      <section class="filtros" aria-label="Filtros do mapa">
        <label>De<input type="date" id="mf-de"></label>
        <label>Até<input type="date" id="mf-ate"></label>
        <label>Tipo<select id="mf-tipo_id"><option value="">Todos</option></select></label>
        <label>Etapa<select id="mf-etapa"><option value="">Todas</option><option value="abertas">Em aberto</option></select></label>
        <label>Sem demanda há (dias)<input type="number" id="mf-dias" min="7" max="3650" step="1"></label>
      </section>
      <div class="mapa-camadas" role="group" aria-label="Camadas">${CAMADAS.map(([k, nome]) =>
        `<label class="inline"><input type="checkbox" data-camada="${k}" ${camadas[k] ? "checked" : ""}> ${nome}</label>`).join("")}</div>
      <div class="mapa-layout">
        <div class="cartao mapa-cartao"><div id="mapa" class="mapa" role="application" aria-label="Mapa de Americana"></div>
          <div class="mapa-legenda" id="mapa-legenda"></div></div>
        <aside class="mapa-lado">
          <section class="cartao" id="m-bairro"><header class="cartao__topo"><h2>Bairro</h2></header>
            <p class="dica">Clique num bairro (no mapa ou na lista abaixo) para ver o resumo.</p></section>
          <section class="cartao"><header class="cartao__topo"><h2>Sem demanda recente</h2><span class="dica" id="m-sem-total"></span></header>
            <input type="search" id="m-sem-busca" placeholder="Filtrar bairro…" class="mapa-busca">
            <ul class="mapa-bairros" id="m-sem"></ul></section>
          <section class="cartao"><header class="cartao__topo"><h2>Pontos e contornos</h2></header><div id="m-geo"></div></section>
        </aside>
      </div>`;

    const filtros = () => {
      const p = new URLSearchParams();
      for (const c of ["de", "ate", "tipo_id", "etapa", "dias"]) { const v = $("#mf-" + c)?.value.trim(); if (v) p.set(c, v); }
      return p;
    };

    async function preparar() {
      await carregarLeaflet();
      if (!est.vivo) return;
      if (Painel.pode("demandas")) {
        const cat = await Painel.catalogo().catch(() => null);
        cat?.tipos.filter((t) => t.ativo).forEach((t) => $("#mf-tipo_id").add(new Option(t.nome, t.id)));
        if (cat) Object.entries(cat.etapas).forEach(([id, e]) => $("#mf-etapa").add(new Option(e.nome, id)));
      }
      const L = window.L;
      est.mapa = L.map("mapa", { zoomControl: true, preferCanvas: true, minZoom: 11, maxZoom: 19 }).setView([-22.7377, -47.3311], 13);
      ["municipio", "bairros", "semRecente", "calor", "emendas", "demandas", "municipes", "liderancas"].forEach((g) => (est.grupos[g] = L.layerGroup().addTo(est.mapa)));
      const muni = await api("/api/painel/mapa/municipio.geojson");
      L.geoJSON(muni, { style: { color: cor("--marinho"), weight: 2.5, fill: false, dashArray: "6 4" }, interactive: false }).addTo(est.grupos.municipio);
      est.mapa.fitBounds(L.geoJSON(muni).getBounds(), { padding: [10, 10] });
      for (const c of ["de", "ate", "tipo_id", "etapa", "dias"]) $("#mf-" + c).addEventListener(c === "dias" ? "input" : "change", debounce(carregar, c === "dias" ? 500 : 0));
      document.querySelectorAll("[data-camada]").forEach((i) => i.addEventListener("change", () => { camadas[i.dataset.camada] = i.checked; gravar("camadas", camadas); desenhar(); }));
      $("#m-sem-busca").addEventListener("input", debounce(listaSem, 200));
      await carregar();
      const foco = ler("foco", null);
      if (foco) { gravar("foco", null); est.mapa.setView([foco.lat, foco.lng], 17); }
    }

    async function carregar() {
      const [d, pol] = await Promise.all([api("/api/painel/mapa?" + filtros()), est.poligonos ? est.poligonos : api("/api/painel/mapa/bairros.geojson")]);
      if (!est.vivo) return;
      est.dados = d; est.poligonos = pol;
      if (!$("#mf-dias").value) $("#mf-dias").placeholder = String(d.dias_sem_demanda);
      if (!est.tiles) { est.tiles = window.L.tileLayer(d.tiles.url, { attribution: esc(d.tiles.credito) + " · Contorno: IBGE", maxZoom: 19 }).addTo(est.mapa); }
      document.querySelectorAll("[data-camada]").forEach((i) => {
        const k = i.dataset.camada, permitido = k === "calor" ? d.camadas.demandas : k === "semRecente" ? d.camadas.demandas : d.camadas[k];
        i.closest("label").hidden = permitido === false;
      });
      desenhar(); listaSem(); painelGeo();
      if (est.bairroSel) mostrarBairro(est.bairroSel);
    }

    const corEtapa = (e) => ({ resolvido: cor("--verde"), nao_atendido: "#8A94A6", aguardando: "#F08A24", encaminhado: cor("--ciano") }[e] || cor("--azul"));

    function desenhar() {
      const L = window.L, d = est.dados;
      if (!d) return;
      Object.entries(est.grupos).forEach(([k, g]) => k !== "municipio" && g.clearLayers());
      const porNome = new Map(d.bairros.map((b) => [b.nome.toLowerCase(), b]));

      // bairros com contorno (polígonos importados)
      if (est.poligonos?.features.length) {
        L.geoJSON(est.poligonos, {
          style: (f) => {
            const b = porNome.get(f.properties.nome.toLowerCase());
            const sem = camadas.semRecente && b?.sem_demanda_recente;
            return { color: sem ? "#C27803" : cor("--azul"), weight: sem ? 1.6 : 0.8, fillColor: sem ? "#F5B300" : cor("--azul"), fillOpacity: sem ? 0.28 : 0.04, opacity: 0.7 };
          },
          onEachFeature: (f, camada) => { camada.on("click", () => mostrarBairro(f.properties.nome)); camada.bindTooltip(esc(f.properties.nome), { sticky: true }); },
        }).addTo(est.grupos.bairros);
      }
      // bairros sem contorno: círculo tracejado no centro aproximado
      if (camadas.semRecente) for (const b of d.bairros) if (b.sem_demanda_recente && !b.tem_poligono && b.latitude != null)
        L.circle([b.latitude, b.longitude], { radius: 350, color: "#C27803", weight: 1.5, dashArray: "4 4", fillColor: "#F5B300", fillOpacity: 0.18 })
          .bindTooltip(`${esc(b.nome)} — sem demanda recente`).on("click", () => mostrarBairro(b.nome)).addTo(est.grupos.semRecente);

      if (camadas.calor && d.demandas.length && L.heatLayer)
        L.heatLayer(d.demandas.map((p) => [p.lat, p.lng, 0.7]), { radius: 26, blur: 20, maxZoom: 16, minOpacity: 0.25 }).addTo(est.grupos.calor);

      if (camadas.demandas) for (const p of d.demandas) {
        const c = corEtapa(p.etapa);
        L.circleMarker([p.lat, p.lng], { radius: p.prioridade === "urgente" ? 7.5 : 6, color: p.prioridade === "urgente" ? cor("--vermelho") : "#fff",
          weight: p.prioridade === "urgente" ? 2.5 : 1.5, fillColor: c, fillOpacity: 0.9, dashArray: p.aproximado ? "2 2" : null })
          .bindPopup(`<strong><a href="#/demandas/${esc(p.protocolo)}">${esc(p.protocolo)}</a></strong><br>${esc(p.titulo || "")}<br>
            <span class="selo selo--e-${esc(p.etapa)}">${esc(p.etapa_nome)}</span> <small>${esc(p.bairro)} · ${dataBR(p.criado_em)}</small>
            ${p.aproximado ? '<br><small class="dica">Ponto aproximado (pelo endereço)</small>' : ""}`)
          .addTo(est.grupos.demandas);
      }
      if (camadas.municipes) for (const m of d.municipes)
        L.circleMarker([m.lat, m.lng], { radius: 4.5, color: "#fff", weight: 1, fillColor: "#7C3AED", fillOpacity: 0.85 })
          .bindPopup(`<strong><a href="#/municipes/${m.id}">${esc(m.nome)}</a></strong><br><small>${esc(m.bairro || "")}</small>${m.aproximado ? '<br><small class="dica">Ponto aproximado</small>' : ""}`)
          .addTo(est.grupos.municipes);
      if (camadas.liderancas) for (const l of d.liderancas)
        L.circleMarker([l.lat, l.lng], { radius: 9, color: cor("--marinho"), weight: 2.5, fillColor: cor("--lima"), fillOpacity: 0.95 })
          .bindPopup(`<strong><a href="#/mapa/liderancas/${l.id}">${esc(l.nome)}</a></strong><br><small>Atua em: ${esc(l.regioes.join(", ") || l.bairro || "—")}</small>
            <br><small>Trouxe ${fmt.format(l.trazidos)} pessoa(s) ao gabinete</small>`)
          .addTo(est.grupos.liderancas);

      if (camadas.emendas && d.camadas.emendas) for (const e of d.emendas || [])
        L.marker([e.lat, e.lng], { icon: L.divIcon({ className: `mapa-emenda mapa-emenda--${e.status}`, html: "R$", iconSize: [26, 26], iconAnchor: [13, 13] }), title: e.rotulo })
          .bindPopup(`<strong>${Painel.pode("emendas") ? `<a href="#/prestacao/emendas/${e.id}">${esc(e.rotulo)}</a>` : esc(e.rotulo)}</strong><br>${esc(e.objeto)}<br>
            <span class="selo selo--emenda-${esc(e.status)}">${esc(e.status_nome)}</span> <small>${esc(e.area_nome)} · ${brl(e.valor)}</small>
            ${e.aproximado ? '<br><small class="dica">Ponto aproximado (pelo endereço)</small>' : ""}`)
          .addTo(est.grupos.emendas);

      $("#mapa-legenda").innerHTML = [
        camadas.demandas && d.camadas.demandas ? `<span><i style="background:${cor("--azul")}"></i>Em aberto</span><span><i style="background:#F08A24"></i>Aguardando resposta</span><span><i style="background:${cor("--verde")}"></i>Resolvida</span><span><i class="anel" style="border-color:${cor("--vermelho")}"></i>Urgente</span>` : "",
        camadas.municipes && d.camadas.municipes ? '<span><i style="background:#7C3AED"></i>Munícipe</span>' : "",
        camadas.liderancas && d.camadas.liderancas ? `<span><i style="background:${cor("--lima")};border:2px solid ${cor("--marinho")}"></i>Liderança</span>` : "",
        camadas.emendas && d.camadas.emendas ? '<span><i class="mapa-emenda-leg"></i>Emenda</span>' : "",
        camadas.emendas && d.emendas_sem_ponto ? `<span class="dica">${fmt.format(d.emendas_sem_ponto)} emenda(s) sem ponto no mapa</span>` : "",
        camadas.semRecente && d.camadas.demandas ? `<span><i style="background:#F5B300;opacity:.6"></i>Sem demanda há ${d.dias_sem_demanda}+ dias</span>` : "",
        d.demandas_sem_ponto ? `<span class="dica">${fmt.format(d.demandas_sem_ponto)} demanda(s) do filtro sem ponto no mapa</span>` : "",
      ].filter(Boolean).join("");
    }

    function listaSem() {
      const d = est.dados;
      if (!d) return;
      if (!d.camadas.demandas) { $("#m-sem").innerHTML = '<li class="dica">Sem permissão para ver demandas.</li>'; return; }
      const termo = $("#m-sem-busca").value.trim().toLowerCase();
      const sem = d.bairros.filter((b) => b.sem_demanda_recente);
      $("#m-sem-total").textContent = `${fmt.format(sem.length)} de ${fmt.format(d.bairros.length)} · ${d.dias_sem_demanda} dias`;
      const lista = sem.filter((b) => !termo || b.nome.toLowerCase().includes(termo));
      $("#m-sem").innerHTML = lista.map((b) => `<li><button type="button" class="link" data-bairro="${esc(b.nome)}">${esc(b.nome)}</button>
          <small class="dica">${b.ultima_demanda ? "última em " + dataBR(b.ultima_demanda) : "nenhuma demanda"}</small></li>`).join("")
        || '<li class="vazio">Todos os bairros tiveram demanda no período.</li>';
      document.querySelectorAll("#m-sem [data-bairro]").forEach((b) => b.addEventListener("click", () => mostrarBairro(b.dataset.bairro, true)));
    }

    function mostrarBairro(nome, centralizar) {
      const b = est.dados?.bairros.find((x) => x.nome.toLowerCase() === nome.toLowerCase());
      if (!b) return;
      est.bairroSel = b.nome;
      const n = (v) => v == null ? "—" : fmt.format(v);
      $("#m-bairro").innerHTML = `<header class="cartao__topo"><h2>${esc(b.nome)}</h2>${b.sem_demanda_recente ? '<span class="selo selo--atencao">sem demanda recente</span>' : ""}</header>
        <dl class="dados dados--compacto">
          <dt>Demandas</dt><dd>${n(b.total)}${b.abertas ? ` <small class="dica">(${n(b.abertas)} em aberto)</small>` : ""}</dd>
          <dt>Resolvidas</dt><dd>${n(b.resolvidas)}</dd>
          <dt>Última demanda</dt><dd>${b.ultima_demanda ? dataBR(b.ultima_demanda) : "—"}</dd>
          <dt>Lideranças</dt><dd>${n(b.liderancas)}${b.liderancas && Painel.pode("liderancas") ? ` <a href="#/mapa/liderancas" data-lid-bairro>ver</a>` : ""}</dd>
          <dt>Emendas</dt><dd>${b.emendas == null ? "—" : b.emendas ? `${n(b.emendas)} <small class="dica">(${brl(b.emendas_valor)})</small>${Painel.pode("emendas") ? ` <a href="#/prestacao/emendas" data-em-bairro>ver</a>` : ""}` : "0"}</dd>
        </dl>
        ${b.latitude == null ? '<p class="dica">Ainda sem posição no mapa (importe o contorno dos bairros ou aguarde a localização automática).</p>' : ""}
        ${Painel.pode("demandas") ? `<a class="btn btn--sec" href="#/demandas" data-filtra-bairro>Ver demandas do bairro</a>` : ""}`;
      $("#m-bairro [data-filtra-bairro]")?.addEventListener("click", () => { try { sessionStorage.setItem("demandas.filtro", JSON.stringify({ bairro: b.nome })); } catch { /* ok */ } });
      $("#m-bairro [data-em-bairro]")?.addEventListener("click", () => { try { sessionStorage.setItem("emendas.filtro", JSON.stringify({ bairro: b.nome })); } catch { /* ok */ } });
      $("#m-bairro [data-lid-bairro]")?.addEventListener("click", (e) => { e.preventDefault(); gravar("lid.bairro", b.nome); location.hash = "#/mapa/liderancas"; });
      if (centralizar && b.latitude != null) est.mapa.setView([b.latitude, b.longitude], b.tem_poligono ? 15 : 15);
    }

    function painelGeo() {
      const d = est.dados, g = d.geocodificacao;
      const comContorno = d.bairros.filter((b) => b.tem_poligono).length;
      $("#m-geo").innerHTML = `
        <p>${g.ligada ? (g.pendentes ? `Aguardando ponto no mapa: <strong>${fmt.format(g.enderecos)}</strong> endereço(s) e <strong>${fmt.format(g.bairros)}</strong> bairro(s). A localização segue sozinha, aos poucos, em segundo plano.` : "Todos os endereços já foram procurados no mapa.") : "Localização automática de endereços desligada (MAPA_GEOCODIFICAR=0)."}
          <br><small class="dica">Só o endereço vai para o serviço de mapas (OpenStreetMap), nunca nome ou telefone. Pontos marcados pelo cidadão ou pela equipe não mudam.</small></p>
        ${g.ligada && g.pendentes && podeEditar ? '<button class="btn btn--sec" type="button" id="m-geocodificar">Localizar agora</button>' : ""}
        <p>Bairros com contorno: <strong>${fmt.format(comContorno)}</strong> de ${fmt.format(d.bairros.length)}.
          ${comContorno ? "" : '<br><small class="dica">Sem o arquivo oficial, cada bairro aparece pelo centro aproximado dos pontos.</small>'}</p>
        ${podeEditar ? `<label class="btn btn--sec arquivo">Importar contorno dos bairros (GeoJSON)<input type="file" id="m-importar" accept=".geojson,.json,application/geo+json,application/json" hidden></label>` : ""}
        ${comContorno && Painel.pode("mapa", "excluir") ? '<button class="btn btn--sec btn--perigo" type="button" id="m-apagar-contornos">Apagar contornos</button>' : ""}
        ${podeEditar ? `<p><button class="link" type="button" id="m-dias-padrao">Usar ${esc($("#mf-dias").value || d.dias_sem_demanda)} dias como padrão</button></p>` : ""}`;
      $("#m-geocodificar")?.addEventListener("click", async (e) => {
        e.target.disabled = true; e.target.textContent = "Localizando…";
        try {
          const r = await post("/api/painel/mapa/geocodificar", {});
          toast(r.erro ? `Serviço de mapas indisponível agora (${r.erro}). Tenta de novo mais tarde.` : `${r.achados} de ${r.feitos} endereço(s) localizados`, r.erro ? undefined : "ok");
          await carregar();
        } catch (err) { toast(err.message); e.target.disabled = false; }
      });
      $("#m-importar")?.addEventListener("change", async (e) => {
        const arq = e.target.files[0];
        if (!arq) return;
        if (arq.size > 12 * 1024 * 1024) { toast("Arquivo muito grande (máximo 12 MB)."); return; }
        try {
          const geo = JSON.parse(await arq.text());
          const r = await post("/api/painel/mapa/bairros/importar", geo);
          toast(`Contornos: ${r.atualizados} bairro(s) atualizados, ${r.novos} novo(s)${r.ignorados.length ? `, ${r.ignorados.length} ignorado(s)` : ""}`, "ok");
          est.poligonos = null; await carregar();
        } catch (err) { toast(err instanceof SyntaxError ? "O arquivo não é um GeoJSON válido." : err.message); }
      });
      $("#m-apagar-contornos")?.addEventListener("click", async () => {
        const r = await Painel.dialogo({ titulo: "Apagar contornos dos bairros", html: "<p>Os polígonos importados saem do mapa (os bairros e os dados continuam). Pode importar de novo depois.</p>",
          botoes: [{ valor: "cancelar", texto: "Cancelar", classe: "btn--sec", submit: false }, { valor: "ok", texto: "Apagar", classe: "btn--perigo" }] });
        if (r.valor !== "ok") return;
        try { await post("/api/painel/mapa/bairros/poligonos", {}, "DELETE"); est.poligonos = null; await carregar(); } catch (err) { toast(err.message); }
      });
      $("#m-dias-padrao")?.addEventListener("click", async () => {
        try { await post("/api/painel/mapa/config", { dias_sem_demanda: Number($("#mf-dias").value || d.dias_sem_demanda) }, "PATCH"); toast("Período padrão salvo", "ok"); } catch (err) { toast(err.message); }
      });
    }

    preparar().catch((e) => { if (est.vivo) $("#mapa").innerHTML = `<p class="vazio">${esc(e.message)}</p>`; });
    return () => { est.vivo = false; est.mapa?.remove(); };
  }

  Painel.modulos.mapa = { render };
})();
