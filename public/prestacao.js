/* Página pública da prestação de contas (fase 10). Só números agregados; nada de nome, telefone, endereço ou texto de demanda. */
(function () {
  "use strict";
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const n = (v, c = 1) => (v == null ? "—" : Number(v).toLocaleString("pt-BR", { maximumFractionDigits: c }));
  const brl = (v) => Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
  const dataBR = (iso) => iso.split("-").reverse().join("/");
  let periodo = new URLSearchParams(location.search).get("periodo") || "ano";
  let mapa = null, camada = null;

  async function carregar() {
    $("#pp-rotulo").textContent = "Carregando…";
    let d;
    try {
      const r = await fetch(`/api/prestacao?periodo=${encodeURIComponent(periodo)}`);
      if (!r.ok) throw new Error(r.status === 404 ? "A prestação de contas ainda não foi publicada pelo gabinete." : "Não foi possível carregar agora. Tente mais tarde.");
      d = await r.json();
    } catch (e) { $("#pp-rotulo").textContent = e.message; $("#pp-corpo").innerHTML = ""; return; }
    periodo = d.periodo.tipo;
    $("#pp-periodos").innerHTML = Object.entries(d.periodos).map(([k, nome]) =>
      `<button type="button" data-p="${k}" aria-pressed="${k === periodo}">${esc(nome)}</button>`).join("");
    document.querySelectorAll("#pp-periodos [data-p]").forEach((b) => b.addEventListener("click", () => {
      periodo = b.dataset.p; history.replaceState(null, "", `?periodo=${periodo}`); carregar();
    }));
    $("#pp-rotulo").textContent = `${dataBR(d.periodo.de)} a ${dataBR(d.periodo.ate)}`;
    const i = d.indicadores;
    const k = (rot, val, sub) => `<div class="pp-kpi"><span>${rot}</span><strong>${val}</strong>${sub ? `<small>${sub}</small>` : ""}</div>`;
    const maior = Math.max(1, ...d.mensal.map((m) => Math.max(m.registradas, m.resolvidas)));
    const h = (v) => `${Math.max(v ? 3 : 0, Math.round((v / maior) * 100))}%`;
    $("#pp-corpo").innerHTML = `
      <div class="pp-heroi"><span>Demandas resolvidas</span><strong>${n(i.resolvidas)}</strong>
        <small>${n(i.pct_resolvidas)}% das ${n(i.registradas)} demandas registradas no período já foram resolvidas</small></div>
      <div class="pp-kpis">
        ${k("Demandas registradas", n(i.registradas))}
        ${k("Munícipes atendidos", n(i.municipes_atendidos))}
        ${k("Bairros alcançados", n(i.bairros_alcancados))}
        ${k("Tempo médio para resolver", i.tempo_medio_dias == null ? "—" : `${n(i.tempo_medio_dias)} dias`)}
        ${k("Proposições", n(i.proposicoes), i.proposicoes_aprovadas != null ? `${n(i.proposicoes_aprovadas)} aprovadas` : "")}
        ${k("Compromissos cumpridos", n(i.compromissos))}
        ${k(`Emendas ${esc(i.emendas_anos)}`, n(i.emendas), i.emendas ? `${brl(i.emendas_destinado)} destinados · ${n(i.emendas_entregues)} entregue(s)` : "")}
        ${i.sessoes ? k("Presença nas sessões", `${n(i.presenca_pct)}%`, `${n(i.sessoes)} sessões`) : ""}
      </div>
      <h2 class="pp-h2">Mês a mês</h2>
      <p class="pp-leg"><i class="reg"></i>Registradas <i class="res"></i>Resolvidas</p>
      <div class="pp-grafico"><div class="pp-barras" style="--n:${d.mensal.length}">${d.mensal.map((m) => `
        <div class="pp-mes" title="${esc(m.rotulo)}: ${m.registradas} registrada(s), ${m.resolvidas} resolvida(s)">
          <div class="pp-colunas"><span class="reg" style="height:${h(m.registradas)}"></span><span class="res" style="height:${h(m.resolvidas)}"></span></div>
          <small>${esc(m.rotulo)}</small></div>`).join("")}</div></div>
      <h2 class="pp-h2">Onde o mandato atuou</h2>
      <div id="pp-mapa" class="pp-mapa" role="img" aria-label="Mapa dos bairros atendidos"></div>
      <ul class="pp-bairros">${d.bairros.slice(0, 40).map((b) => `<li><strong>${esc(b.nome)}</strong>
        <span>${b.poucas ? "1 a 2 demandas" : b.demandas ? `${n(b.demandas)} demandas` : ""}${b.emendas ? `${b.demandas || b.poucas ? " · " : ""}${b.emendas} emenda(s)` : ""}</span></li>`).join("")}</ul>
      ${d.proposicoes.destaques.length ? `<h2 class="pp-h2">Proposições aprovadas</h2><ul class="pp-lista">${d.proposicoes.destaques.map((p) =>
        `<li><strong>${esc(p.rotulo)}</strong><span>${esc(p.ementa)}</span></li>`).join("")}</ul>` : ""}
      ${d.emendas_entregues.length ? `<h2 class="pp-h2">Emendas entregues</h2><ul class="pp-lista">${d.emendas_entregues.map((e) =>
        `<li><strong>${esc(e.objeto)}</strong><span>${esc(e.rotulo)} · ${esc(e.area)}${e.bairro ? ` · ${esc(e.bairro)}` : ""} · ${brl(e.valor)}</span></li>`).join("")}</ul>` : ""}
      <p class="pp-nota">Atualizado em ${new Date(d.gerado_em).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}.</p>`;
    desenharMapa(d);
  }

  function desenharMapa(d) {
    const L = window.L;
    if (!L) return;
    if (mapa) { mapa.remove(); mapa = null; }
    mapa = L.map("pp-mapa", { scrollWheelZoom: false, minZoom: 11, maxZoom: 16 }).setView(d.mapa.centro, 12);
    L.tileLayer(d.mapa.tiles, { attribution: esc(d.mapa.credito) + " · Contorno: IBGE", maxZoom: 19 }).addTo(mapa);
    fetch("/api/municipio.geojson").then((r) => r.json()).then((g) => {
      const c = L.geoJSON(g, { style: { color: "#012355", weight: 2, fill: false, dashArray: "6 4" }, interactive: false }).addTo(mapa);
      mapa.fitBounds(c.getBounds(), { padding: [8, 8] });
    }).catch(() => {});
    const maior = Math.max(1, ...d.bairros.map((b) => (b.demandas || (b.poucas ? 2 : 0)) + (b.emendas || 0)));
    camada = L.layerGroup().addTo(mapa);
    for (const b of d.bairros) if (b.lat != null) {
      const t = (b.demandas || (b.poucas ? 2 : 0)) + (b.emendas || 0);
      L.circleMarker([b.lat, b.lng], { radius: 6 + 16 * Math.sqrt(t / maior), color: b.emendas ? "#12A150" : "#fff", weight: b.emendas ? 3 : 1.5, fillColor: "#0F5398", fillOpacity: 0.55 })
        .bindTooltip(`<strong>${esc(b.nome)}</strong><br>${b.poucas ? "1 a 2 demandas" : `${n(b.demandas || 0)} demanda(s)`}${b.emendas ? `<br>${b.emendas} emenda(s)` : ""}`)
        .addTo(camada);
    }
  }

  carregar();
})();
