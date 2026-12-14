/* Módulo "Na Câmara" (fase 9): dados oficiais da Câmara Municipal.
   Rotas: #/camara (proposições) · #/camara/presenca
   Importação automática diária pelo servidor + botão "Atualizar agora"; importação por CSV como alternativa. */
(function () {
  "use strict";
  const { $, esc, fmt, dataBR, dataCurta, debounce, api, toast } = Painel;
  const URL_C = "/api/painel/camara";

  function render(container, ctx) {
    const aba = ctx.params[0] === "presenca" ? "presenca" : "proposicoes";
    const est = { vivo: true, ano: null, timer: null, pagina: 1 };
    let geral = null;

    container.innerHTML = `<h1 class="titulo-pagina">${esc(ctx.nome)}</h1>
      <p class="dica" id="c-estado">Carregando…</p>
      <div class="camara-topo">
        <label class="camara-ano">Ano <select id="c-ano"></select></label>
      </div>
      <section class="kpis" id="c-kpis" aria-label="Indicadores do ano"></section>
      <div class="camara-layout">
        <div class="camara-principal">
          <nav class="abas" aria-label="Seções">
            <a href="#/camara" ${aba === "proposicoes" ? 'aria-current="page"' : ""}>Proposições</a>
            <a href="#/camara/presenca" ${aba === "presenca" ? 'aria-current="page"' : ""}>Presença em sessões</a>
          </nav>
          <div id="c-corpo"></div>
        </div>
        <aside class="camara-lado">
          <section class="cartao" id="c-perfil"><header class="cartao__topo"><h2>Mandato na Câmara</h2></header><div class="dica">Carregando…</div></section>
          <section class="cartao" id="c-tipos"><header class="cartao__topo"><h2>Por tipo</h2></header><div></div></section>
        </aside>
      </div>`;

    const acoes = [];
    if (Painel.pode("camara", "editar")) acoes.push('<button class="btn" type="button" id="c-atualizar">Atualizar agora</button>',
      '<label class="btn btn--sec arquivo">Importar CSV<input type="file" id="c-csv" accept=".csv,.xlsx" hidden></label>');
    if (Painel.pode("camara", "exportar")) acoes.push('<a class="btn btn--sec" id="c-exportar" href="#">Exportar</a>');
    $("#topo-acoes").innerHTML = acoes.join("");

    async function carregarGeral() {
      geral = await api(`${URL_C}${est.ano ? `?ano=${est.ano}` : ""}`);
      if (!est.vivo) return;
      const sel = $("#c-ano");
      if (!sel.options.length) {
        geral.anos.forEach((a) => sel.add(new Option(a, a)));
        est.ano = String(geral.indicadores.ano);
        sel.value = est.ano;
      }
      estado(geral.importacao); kpis(geral.indicadores); perfil(geral.importacao.perfil); tipos(geral.indicadores);
    }

    function estado(imp) {
      const el = $("#c-estado"), btn = $("#c-atualizar");
      if (!el) return;
      const fonte = imp.fonte === "siscam" ? "do site oficial da Câmara (SISCAM)" : "da importação por CSV";
      let txt;
      if (imp.em_andamento) txt = "Atualizando com o site da Câmara… (a primeira vez pode levar alguns minutos)";
      else if (imp.ultima_ok_em) txt = `Dados ${fonte}, atualizados ${dataBR(imp.ultima_ok_em, true)}${imp.automatica ? " · atualização automática diária" : ""}.`;
      else txt = imp.fonte === "siscam" ? "Ainda não importado. Clique em Atualizar agora (ou aguarde a atualização automática)." : "Importação automática desligada: importe o CSV exportado do site da Câmara.";
      const u = imp.ultima;
      if (!imp.em_andamento && u && u.ok === false) txt += ` Última tentativa falhou: ${(u.erro || "erro desconhecido").replace(/\.+$/, "")}. Tente de novo mais tarde.`;
      else if (!imp.em_andamento && u?.resumo?.avisos?.length) txt += ` Atenção: ${u.resumo.avisos.join(" · ")}`;
      el.textContent = txt;
      el.classList.toggle("aviso", !!imp.em_andamento || u?.ok === false);
      if (btn) { btn.disabled = !!imp.em_andamento || imp.fonte !== "siscam"; btn.textContent = imp.em_andamento ? "Atualizando…" : "Atualizar agora"; }
      clearTimeout(est.timer);
      if (imp.em_andamento) est.timer = setTimeout(async () => {
        const s = await api(`${URL_C}/importacao`).catch(() => null);
        if (!est.vivo || !s) return;
        if (s.em_andamento) estado(s);
        else { const r = s.ultima?.resumo; if (s.ultima?.ok) toast(`Atualizado: ${r?.novas || 0} novas, ${r?.mudancas || 0} mudanças de situação.`, "ok"); recarregar(); }
      }, 4000);
    }

    function kpis(i) {
      $("#c-kpis").innerHTML = `
        <div class="kpi"><small>Proposições em ${i.ano}</small><strong>${fmt.format(i.proposicoes)}</strong><span>${fmt.format(i.autor_principal)} como primeiro autor</span></div>
        <div class="kpi"><small>Aprovadas em ${i.ano}</small><strong>${fmt.format(i.aprovadas)}</strong><span>${i.encaminhadas ? `+ ${fmt.format(i.encaminhadas)} indicações encaminhadas` : "&nbsp;"}</span></div>
        <div class="kpi"><small>Presença em sessões</small><strong>${i.pct_presenca == null ? "—" : String(i.pct_presenca).replace(".", ",") + "%"}</strong><span>${i.sessoes ? `${i.presentes} de ${i.sessoes} sessões com chamada` : "sem chamadas importadas"}</span></div>
        <div class="kpi"><small>Em tramitação</small><strong>${fmt.format(i.em_tramitacao)}</strong><span>protocoladas, tramitando ou em pauta</span></div>`;
    }

    function perfil(p) {
      const el = $("#c-perfil div");
      if (!p) { el.innerHTML = '<p class="dica">O perfil oficial aparece após a primeira importação.</p>'; return; }
      el.innerHTML = `<dl class="dados dados--compacto">
          <dt>Partido</dt><dd>${esc(p.partido || "—")}${p.partido_nome ? ` <small class="dica">${esc(p.partido_nome)}</small>` : ""}</dd>
          <dt>Legislatura</dt><dd>${esc(p.legislatura || "—")}${p.votos ? ` <small class="dica">${fmt.format(p.votos)} votos</small>` : ""}</dd>
          ${p.mesa?.length ? `<dt>Mesa</dt><dd>${p.mesa.map((m) => `${esc(m.cargo)} <small class="dica">(${esc(m.descricao)})</small>`).join("<br>")}</dd>` : ""}
        </dl>
        ${p.comissoes?.length ? `<h3 class="planner-lado__titulo">Comissões</h3><ul class="mini-lista">${p.comissoes.map((c) => `<li>${esc(c.descricao.replace(/\s*\(\d{4}-\d{4}\)\s*$/, ""))} <small class="dica">${esc(c.cargo)}</small></li>`).join("")}</ul>` : ""}
        ${p.url ? `<p><a class="link" href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">Perfil no site da Câmara ↗</a></p>` : ""}`;
    }

    function tipos(i) {
      $("#c-tipos div").innerHTML = i.por_tipo.length ? `<ul class="mini-lista">${i.por_tipo.map((t) =>
        `<li><button type="button" class="link" data-tipo="${esc(t.tipo)}">${esc(t.tipo)}</button> <strong class="camara-num">${fmt.format(t.n)}</strong></li>`).join("")}</ul>`
        : '<p class="dica">Nada neste ano.</p>';
    }

    /* ---------- proposições ---------- */
    function telaProposicoes() {
      $("#c-corpo").innerHTML = `<section class="filtros" aria-label="Filtros">
          <label class="filtros__busca">Buscar<input type="search" id="cf-busca" placeholder="Número (85/2026) ou palavra da ementa…"></label>
          <label>Tipo<select id="cf-tipo"><option value="">Todos</option></select></label>
          <label>Autoria<select id="cf-autoria"><option value="">Todas</option><option value="principal">Primeiro autor</option><option value="coautoria">Coautoria</option></select></label>
        </section>
        <div class="chips" id="cf-situacoes" role="group" aria-label="Situação"></div>
        <section class="cartao camara-lista"><ul class="camara-props" id="c-lista"><li class="dica">Carregando…</li></ul>
          <p class="dica" id="c-total"></p><button type="button" class="btn btn--sec" id="c-mais" hidden>Carregar mais</button></section>`;
      (geral?.indicadores.por_tipo || []).forEach((t) => $("#cf-tipo").add(new Option(t.tipo, t.tipo)));
      let situacao = "";
      const q = () => {
        const p = new URLSearchParams({ ano: est.ano || "", limite: "50", pagina: String(est.pagina) });
        for (const [k, id] of [["busca", "#cf-busca"], ["tipo", "#cf-tipo"], ["autoria", "#cf-autoria"]]) if ($(id).value.trim()) p.set(k, $(id).value.trim());
        if (situacao) p.set("situacao", situacao);
        return p;
      };
      async function carregar(mais = false) {
        est.pagina = mais ? est.pagina + 1 : 1;
        const r = await api(`${URL_C}/proposicoes?${q()}`);
        if (!est.vivo) return;
        const html = r.itens.map((p) => `<li class="camara-prop">
            <div class="camara-prop__topo"><strong>${esc(p.rotulo)}</strong>
              <span class="selo selo--camara-${esc(p.situacao)}" ${p.situacao_texto ? `title="${esc(p.situacao_texto)}"` : ""}>${esc(p.situacao_nome)}</span>
              ${p.autor_principal ? "" : '<span class="selo">coautoria</span>'}
              <small class="dica">${dataCurta(p.data)}</small></div>
            <p>${esc(p.ementa || "")}</p>
            <div class="camara-prop__rodape">${p.situacao_texto && !/^(tramitando|aprovad[oa]|encaminhad[oa]|retirad[oa])$/i.test(p.situacao_texto) ? `<small class="dica">${esc(p.situacao_texto)}</small>` : ""}
              ${!p.autor_principal && p.autoria ? `<small class="dica">Autoria: ${esc(p.autoria)}</small>` : ""}
              ${p.documento ? `<a class="link" href="#/documentos/${p.documento.id}">${esc(p.documento.rotulo)} (gabinete)</a>` : ""}
              ${p.url ? `<a class="link" href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">Ver na Câmara ↗</a>` : ""}</div></li>`).join("");
        if (mais) $("#c-lista").insertAdjacentHTML("beforeend", html);
        else $("#c-lista").innerHTML = html || '<li class="vazio">Nenhuma proposição com esses filtros.</li>';
        const mostradas = Math.min(r.total, r.pagina * r.limite);
        $("#c-total").textContent = r.total ? `${fmt.format(mostradas)} de ${fmt.format(r.total)}` : "";
        $("#c-mais").hidden = mostradas >= r.total;
        if (!mais) $("#cf-situacoes").innerHTML = `<button type="button" class="chip" data-sit="" aria-pressed="${!situacao}">Todas</button>` +
          Object.entries(geral.situacoes).filter(([k]) => r.contagem[k] || k === situacao).map(([k, s]) =>
            `<button type="button" class="chip" data-sit="${k}" aria-pressed="${situacao === k}">${esc(s.nome)} <small>${fmt.format(r.contagem[k] || 0)}</small></button>`).join("");
      }
      $("#cf-busca").addEventListener("input", debounce(() => carregar(), 300));
      $("#cf-tipo").addEventListener("change", () => carregar());
      $("#cf-autoria").addEventListener("change", () => carregar());
      $("#cf-situacoes").addEventListener("click", (e) => { const b = e.target.closest("[data-sit]"); if (b) { situacao = b.dataset.sit; carregar(); } });
      $("#c-mais").addEventListener("click", () => carregar(true));
      $("#c-tipos").onclick = (e) => { const b = e.target.closest("[data-tipo]"); if (b) { $("#cf-tipo").value = b.dataset.tipo; carregar(); } };
      est.recarregarLista = () => carregar();
      return carregar();
    }

    /* ---------- presença ---------- */
    async function telaPresenca() {
      $("#c-tipos").onclick = (e) => { const b = e.target.closest("[data-tipo]"); if (b) location.hash = "#/camara"; };
      const { itens } = await api(`${URL_C}/presencas?ano=${est.ano || ""}`);
      if (!est.vivo) return;
      $("#c-corpo").innerHTML = `<section class="cartao"><ul class="camara-sessoes">${itens.map((s) => `<li>
          <span class="camara-pres camara-pres--${s.presente == null ? "nd" : s.presente ? "sim" : "nao"}" aria-hidden="true">${s.presente == null ? "–" : s.presente ? "✓" : "✕"}</span>
          <div><strong>${esc(s.sessao)}</strong><br><small class="dica">${dataCurta(s.data)}${s.hora ? " · " + esc(s.hora) : ""}${s.tipo ? " · " + esc(s.tipo) : ""}</small></div>
          <span class="camara-sessoes__sit">${s.presente == null ? "sem chamada publicada" : s.presente ? "Presente" : s.justificada ? "Ausência justificada" : "Ausente"}</span>
          ${s.url ? `<a class="link" href="${esc(s.url)}" target="_blank" rel="noopener noreferrer" aria-label="Ver ${esc(s.sessao)} no site da Câmara">↗</a>` : "<span></span>"}</li>`).join("")
          || '<li class="vazio">Nenhuma sessão importada neste ano.</li>'}</ul>
        <p class="dica">A porcentagem considera só as sessões com chamada publicada pela Câmara.</p></section>`;
    }

    const corpo = () => (aba === "presenca" ? telaPresenca() : telaProposicoes());
    async function recarregar() { await carregarGeral(); await corpo(); }

    $("#c-ano").addEventListener("change", (e) => { est.ano = e.target.value; recarregar().catch((x) => toast(x.message)); });
    $("#c-atualizar")?.addEventListener("click", async () => {
      try { estado(await Painel.post(`${URL_C}/atualizar`, {})); toast("Atualização iniciada", "ok"); } catch (e) { toast(e.message); }
    });
    $("#c-csv")?.addEventListener("change", async (e) => {
      const arq = e.target.files[0];
      e.target.value = "";
      if (!arq) return;
      const fd = new FormData(); fd.append("arquivo", arq);
      try {
        const r = await Painel.enviar(`${URL_C}/importar`, fd);
        toast(r.tipo === "presencas" ? `${r.sessoes} sessões importadas` : `${r.novas} novas, ${r.atualizadas} atualizadas, ${r.mudancas} mudanças de situação`, "ok");
        recarregar();
      } catch (x) { toast(x.message); }
    });
    $("#c-exportar")?.addEventListener("click", (e) => { e.preventDefault(); location.href = `${URL_C}/proposicoes.csv?ano=${est.ano || ""}`; });

    carregarGeral().then(corpo).catch((e) => { $("#c-estado").textContent = e.message; });
    return () => { est.vivo = false; clearTimeout(est.timer); };
  }

  Painel.modulos.camara = { render };
})();
