/* Módulo "Painel" (números + gráficos + relatório). A lista e a ficha de demandas ficam em modulos/demandas.js
   (as linhas daqui abrem #/demandas/<protocolo>). Ações aparecem conforme as permissões do usuário. */
(function () {
  "use strict";
  const { $, esc, fmt, dataBR, debounce } = Painel;
  const api = Painel.api;
  const toast = Painel.toast;
  const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

  let CAT = {}, ETAPAS = {}, bairros = null;
  let estado = { pagina: 1, limite: 25, modo: "painel" };
  const campos = ["de", "ate", "categoria", "bairro", "etapa", "busca"];
  let timer = null;

  function filtrosAtuais() {
    const p = new URLSearchParams();
    campos.forEach((c) => { const v = $("#f-" + c).value.trim(); if (v) p.set(c, v); });
    return p;
  }

  const HTML_FILTROS = `
    <section class="filtros" aria-label="Filtros">
      <label>De<input type="date" id="f-de"></label>
      <label>Até<input type="date" id="f-ate"></label>
      <label>Categoria<select id="f-categoria"><option value="">Todas</option></select></label>
      <label>Bairro<select id="f-bairro"><option value="">Todos</option></select></label>
      <label>Etapa<select id="f-etapa"><option value="">Todas</option></select></label>
      <label class="filtros__busca">Buscar<input type="search" id="f-busca" placeholder="Protocolo, nome, rua…"></label>
      <div class="filtros__atalhos">
        <button type="button" data-periodo="7">7 dias</button>
        <button type="button" data-periodo="30">30 dias</button>
        <button type="button" data-periodo="ano">Este ano</button>
        <button type="button" data-periodo="">Tudo</button>
        <button type="button" id="btn-limpar" class="link">Limpar filtros</button>
      </div>
    </section>`;
  const HTML_GRAFICOS = `
    <section class="kpis" id="kpis" aria-live="polite"></section>
    <section class="cartao cartao--largo">
      <header class="cartao__topo"><h2>Indicações por bairro</h2><span class="legenda"><i class="l-aberto"></i>Em aberto <i class="l-atendida"></i>Atendidas <i class="l-outras"></i>Outras</span></header>
      <div id="g-bairros" class="barras"></div>
    </section>
    <section class="cartao">
      <header class="cartao__topo"><h2>Por categoria</h2></header>
      <div id="g-categorias" class="barras"></div>
    </section>
    <section class="cartao">
      <header class="cartao__topo"><h2>Demandas por mês</h2></header>
      <div id="g-meses" class="colunas"></div>
    </section>
    <section class="cartao cartao--largo">
      <header class="cartao__topo"><h2>Bairro × categoria</h2><span class="dica">Clique numa célula para filtrar</span></header>
      <div class="tabela-rolagem"><table id="t-matriz" class="matriz"></table></div>
    </section>`;
  const HTML_LISTA = `
    <section class="cartao cartao--largo">
      <header class="cartao__topo"><h2>Relatório de demandas</h2><span class="dica" id="total-lista"></span></header>
      <div class="tabela-rolagem">
        <table class="lista">
          <thead><tr><th>Protocolo</th><th>Data</th><th>Bairro</th><th>Título</th><th>Categoria</th><th>Etapa</th><th>Indicação</th></tr></thead>
          <tbody id="t-lista"></tbody>
        </table>
      </div>
      <div class="paginacao"><button type="button" id="pg-ant">‹ Anterior</button><span id="pg-info"></span><button type="button" id="pg-prox">Próxima ›</button></div>
    </section>`;

  const HTML_INICIO = `
    <header class="inicio-saudacao" id="ini-saudacao"><h1 class="titulo-pagina">Painel</h1></header>
    <div class="grade inicio">
      <section class="cartao cartao--largo resumo-dia" id="ini-resumo" aria-live="polite">
        <header class="cartao__topo"><h2>Resumo do dia</h2>
          <span class="resumo-dia__acoes"><small class="dica" id="ini-resumo-origem"></small>
          <button type="button" class="btn btn--sec" id="ini-atualizar">Atualizar</button></span></header>
        <div id="ini-resumo-corpo"><p class="dica">Preparando o resumo…</p></div>
        <footer class="resumo-dia__contadores" id="ini-contadores"></footer>
      </section>
      <section class="kpis kpis--4 cartao--largo" id="ini-kpis" aria-label="Indicadores"></section>
      <section class="cartao">
        <header class="cartao__topo"><h2>Atividades recentes</h2></header>
        <ul class="feed" id="ini-feed"><li class="dica">Carregando…</li></ul>
      </section>
      <section class="cartao" id="ini-camara">
        <header class="cartao__topo"><h2>Na Câmara</h2></header>
        <div id="ini-camara-corpo"><p class="dica">Carregando…</p></div>
      </section>
    </div>`;

  /* ----------------------------- Início (fase 6) ----------------------------- */
  const ICONE_FEED = { demanda: "＋", etapa: "→", resolvida: "✓", documento: "✎", proposicao: "⚑", pedido: "✉", compromisso: "◷" };
  const quando = (iso) => {
    const d = new Date(iso), agora = new Date();
    const min = Math.round((agora - d) / 60000);
    if (min < 1) return "agora";
    if (min < 60) return `há ${min} min`;
    if (min < 24 * 60 && d.getDate() === agora.getDate()) return `hoje, ${d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`;
    return dataBR(iso, true);
  };

  Painel.inicio = {
    async carregar() {
      const d = await api("/api/painel/inicio");
      const s = d.saudacao;
      $("#ini-saudacao").innerHTML = `<h1 class="titulo-pagina">${esc(s.cumprimento)}${s.usuario ? ", " + esc(s.usuario) : ""}</h1>
        <p class="inicio-saudacao__mandato">${esc(s.cargo)} <strong>${esc(s.vereador)}</strong>${s.partido ? " · " + esc(s.partido) : ""}${s.legislatura ? " · Legislatura " + esc(s.legislatura) : ""} · ${esc(s.camara)}</p>` +
        (!s.partido && !s.legislatura && Painel.pode("mandato", "editar") ? '<p class="dica">Partido e legislatura: preencha em <a href="#/mandato">Dados do mandato</a>.</p>' : "");

      const i = d.indicadores;
      const kpi = (t, v, sub, link) => `<a class="kpi kpi--link" href="${link}"><small>${t}</small><strong>${v == null ? "—" : typeof v === "number" ? fmt.format(v) : esc(v)}</strong><span>${esc(sub)}</span></a>`;
      $("#ini-kpis").innerHTML =
        kpi("Demandas abertas", i.abertas, `+${fmt.format(i.novas_semana)} na semana`, "#/demandas/abertas") +
        kpi("Resolvidas no mês", i.resolvidas_mes, i.pct_no_prazo == null ? "nenhuma ainda" : `${i.pct_no_prazo}% no prazo`, "#/demandas") +
        (i.municipes != null ? kpi("Munícipes", i.municipes, "cadastrados", "#/municipes") : "") +
        (i.compromissos_hoje != null ? kpi("Compromissos hoje", i.compromissos_hoje,
          i.proximo_compromisso ? `próximo às ${i.proximo_compromisso.hora}` : i.compromissos_hoje ? "nenhum mais hoje" : "agenda livre", "#/agenda") : "");

      const c = d.contadores;
      const cont = (n, t, link, alerta) => `<a href="${link}" class="contador${alerta && n ? " contador--alerta" : ""}"><strong>${fmt.format(n || 0)}</strong> ${t}</a>`;
      $("#ini-contadores").innerHTML = cont(c.atrasadas, c.atrasadas === 1 ? "atrasada" : "atrasadas", "#/demandas/atrasadas", true) +
        cont(c.aguardando, "esperando resposta", "#/demandas/aguardando") +
        cont(c.vencem_hoje, c.vencem_hoje === 1 ? "vence hoje" : "vencem hoje", "#/demandas/vencem_hoje", true) +
        (c.compromissos_hoje != null ? cont(c.compromissos_hoje, c.compromissos_hoje === 1 ? "compromisso do dia" : "compromissos do dia", "#/agenda") : "");

      $("#ini-feed").innerHTML = d.feed.length ? d.feed.map((f) => `<li class="feed__item feed__item--${f.tipo}">
          <span class="feed__icone" aria-hidden="true">${ICONE_FEED[f.tipo] || "•"}</span>
          <a href="${esc(f.link)}"><strong>${esc(f.titulo)}</strong><br><small>${esc(f.texto)}</small></a>
          <time datetime="${esc(f.em)}">${esc(quando(f.em))}</time></li>`).join("")
        : '<li class="vazio">Nenhuma atividade ainda.</li>';

      const camara = $("#ini-camara");
      if (d.na_camara == null) camara.hidden = true;
      else {
        const nc = d.na_camara;
        $("#ini-camara-corpo").innerHTML = (nc.itens.length ? `<ul class="mini-lista">${nc.itens.map((p) => `<li>
            <a href="${esc(p.link)}"><strong>${esc(p.rotulo)}</strong></a>
            <span class="selo selo--camara-${esc(p.situacao)}" ${p.situacao_texto ? `title="${esc(p.situacao_texto)}"` : ""}>${esc(p.situacao_nome)}</span><br><small>${esc(p.texto || "")}</small></li>`).join("")}</ul>`
          : '<p class="vazio">Nenhuma proposição ainda.</p>') +
          (nc.fonte === "camara" ? '<p><a class="link" href="#/camara">Ver todas na tela Na Câmara</a></p>'
            : '<p class="dica">Proposições do gabinete. A situação oficial aparece quando os dados da Câmara forem importados (Na Câmara).</p>');
      }

      const btn = $("#ini-atualizar");
      if (btn && !btn.dataset.ligado) { btn.dataset.ligado = "1"; btn.addEventListener("click", () => this.resumo(true)); }
      await this.resumo(false);
    },

    async resumo(forcar) {
      const btn = $("#ini-atualizar");
      if (!btn) return;
      btn.disabled = true;
      if (forcar) $("#ini-resumo-corpo").classList.add("carregando");
      try {
        const r = forcar ? await Painel.post("/api/painel/inicio/resumo", {}) : await api("/api/painel/inicio/resumo");
        if (!$("#ini-resumo-corpo")) return;
        $("#ini-resumo-corpo").innerHTML = `<p class="resumo-dia__titulo">${esc(r.titulo)}</p><p>${esc(r.paragrafo)}</p>` +
          (r.comece.length ? `<h3>Comece por aqui</h3><ol class="resumo-dia__lista">${r.comece.map((c) =>
            `<li><a href="#/demandas/${esc(c.protocolo)}">${esc(c.protocolo)}</a> — ${esc(c.texto)}</li>`).join("")}</ol>` : "");
        const hora = new Date(r.gerado_em).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
        $("#ini-resumo-origem").textContent = (r.origem === "ia" ? "Gerado por IA às " : "Resumo automático das ") + hora;
        $("#ini-resumo-origem").title = r.origem === "ia" ? "Confira antes de agir: a IA pode errar." : (r.erro ? "A IA não respondeu; resumo montado com os números." : "IA desligada; resumo montado com os números.");
      } catch (e) { toast(e.message); }
      finally { btn.disabled = false; $("#ini-resumo-corpo")?.classList.remove("carregando"); }
    },
  };

  /* ----------------------------- Carregamento ----------------------------- */
  /** Monta a tela: filtros + números + gráficos + relatório. */
  function render(container, ctx) {
    estado = { pagina: 1, limite: 25, modo: "painel" };
    const veLista = Painel.pode("demandas");
    container.innerHTML = `${HTML_INICIO}<h2 class="titulo-secao">Números das demandas</h2>${HTML_FILTROS}<div class="grade">${HTML_GRAFICOS}${veLista ? HTML_LISTA : ""}</div>`;
    Painel.inicio.carregar().catch((e) => toast(e.message));
    const acoes = $("#topo-acoes");
    acoes.innerHTML = (Painel.pode("demandas", "exportar") ? '<a class="btn btn--sec" id="btn-csv" href="#">Baixar relatório (CSV)</a>' : "") +
      '<button class="btn btn--sec" id="btn-imprimir" type="button">Imprimir</button>' +
      (Painel.pode("demandas", "criar") ? '<button class="btn" id="btn-nova" type="button">Nova demanda</button>' : "");
    $("#btn-nova")?.addEventListener("click", () => Painel.novaDemanda());
    preparar(ctx).catch((e) => toast(e.message));
    return () => { clearInterval(timer); timer = null; };
  }

  async function preparar(ctx) {
    if (Painel.pode("demandas")) {
      const cat = await Painel.catalogo();
      CAT = cat.categorias; ETAPAS = cat.etapas; bairros = cat.bairros;
    }
    Object.entries(CAT).forEach(([id, c]) => $("#f-categoria").add(new Option(c.nome, id)));
    Object.entries(ETAPAS).forEach(([id, s]) => $("#f-etapa").add(new Option(s.nome, id)));
    (bairros || []).forEach((b) => $("#f-bairro").add(new Option(b, b)));

    campos.forEach((c) => $("#f-" + c).addEventListener(c === "busca" ? "input" : "change", debounce(() => { estado.pagina = 1; atualizar(); }, c === "busca" ? 350 : 0)));
    document.querySelectorAll("[data-periodo]").forEach((b) => b.addEventListener("click", () => periodo(b)));
    $("#btn-limpar").addEventListener("click", () => { campos.forEach((c) => ($("#f-" + c).value = "")); marcarPeriodo(null); estado.pagina = 1; atualizar(); });
    $("#btn-csv")?.addEventListener("click", (e) => { e.preventDefault(); location.href = "/api/painel/relatorio.csv?" + filtrosAtuais(); });
    $("#btn-imprimir").addEventListener("click", () => window.print());
    $("#pg-ant")?.addEventListener("click", () => { estado.pagina--; carregarLista(); });
    $("#pg-prox")?.addEventListener("click", () => { estado.pagina++; carregarLista(); });

    await atualizar();
    clearInterval(timer);
    timer = setInterval(atualizar, 120000); // atualiza sozinho a cada 2 min
  }

  function periodo(btn) {
    const v = btn.dataset.periodo, hoje = new Date();
    const iso = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    $("#f-ate").value = v ? iso(hoje) : "";
    if (v === "ano") $("#f-de").value = hoje.getFullYear() + "-01-01";
    else if (v) $("#f-de").value = iso(new Date(hoje.getTime() - (Number(v) - 1) * 864e5));
    else $("#f-de").value = "";
    marcarPeriodo(btn); estado.pagina = 1; atualizar();
  }
  function marcarPeriodo(btn) { document.querySelectorAll("[data-periodo]").forEach((b) => b.classList.toggle("ativo", b === btn)); }

  async function atualizar() {
    const tarefas = [];
    if (estado.modo === "painel" && Painel.pode("painel")) tarefas.push(carregarResumo());
    if (Painel.pode("demandas")) tarefas.push(carregarLista());
    try { await Promise.all(tarefas); }
    catch (e) { toast(e.message); }
  }

  /* ----------------------------- Resumo e gráficos ----------------------------- */
  async function carregarResumo() {
    const r = await api("/api/painel/resumo?" + filtrosAtuais());
    const k = r.kpi;
    const pct = (a, b) => (b ? Math.round((a / b) * 100) + "%" : "—");
    $("#kpis").innerHTML = [
      ["Demandas", k.total, `${fmt.format(k.ultimos_7_dias || 0)} nos últimos 7 dias`],
      ["Em aberto", k.em_aberto, pct(k.em_aberto, k.total) + " do total"],
      ["Indicações", k.indicacoes, "protocoladas na Câmara"],
      ["Atendidas", k.atendidas, pct(k.atendidas, k.total) + " de resolutividade"],
      ["Bairros", k.bairros, "com demandas"],
      ["Tempo médio", k.tempo_medio_atendimento_dias != null ? k.tempo_medio_atendimento_dias + " d" : "—", "até o atendimento"],
    ].map(([t, v, s]) => `<div class="kpi"><small>${t}</small><strong>${typeof v === "number" ? fmt.format(v || 0) : esc(v)}</strong><span>${esc(s)}</span></div>`).join("");

    // por bairro (barras empilhadas)
    const maxB = Math.max(1, ...r.por_bairro.map((b) => b.total));
    $("#g-bairros").innerHTML = r.por_bairro.length ? r.por_bairro.map((b) => {
      const outras = b.total - b.em_aberto - b.atendidas;
      const w = (n) => (n / maxB) * 100 + "%";
      return `<button type="button" class="barra" data-filtro="bairro" data-valor="${esc(b.bairro)}" title="${esc(b.bairro)}: ${b.total} (${b.em_aberto} em aberto, ${b.atendidas} atendidas)">
        <span class="barra__nome">${esc(b.bairro)}${b.fora_lista ? '<span class="barra__alerta" title="Bairro digitado pelo cidadão — revisar">●</span>' : ""}</span>
        <span class="barra__trilho"><span style="width:${w(b.em_aberto)};background:var(--aberto)"></span><span style="width:${w(b.atendidas)};background:var(--atendida)"></span><span style="width:${w(outras)};background:var(--outras)"></span></span>
        <span class="barra__valor">${fmt.format(b.total)}</span></button>`;
    }).join("") : '<p class="vazio">Nenhuma demanda no período.</p>';

    const maxC = Math.max(1, ...r.por_categoria.map((c) => c.total));
    $("#g-categorias").innerHTML = r.por_categoria.length ? r.por_categoria.map((c) =>
      `<button type="button" class="barra" data-filtro="categoria" data-valor="${esc(c.categoria)}">
        <span class="barra__nome">${esc(c.nome)}</span>
        <span class="barra__trilho"><span style="width:${(c.total / maxC) * 100}%;background:var(--ciano)"></span></span>
        <span class="barra__valor">${fmt.format(c.total)}</span></button>`).join("") : '<p class="vazio">—</p>';

    const maxM = Math.max(1, ...r.por_mes.map((m) => m.total));
    $("#g-meses").innerHTML = r.por_mes.length ? r.por_mes.map((m) => {
      const [a, mm] = m.mes.split("-");
      return `<div class="coluna" title="${MESES[mm - 1]}/${a}: ${m.total}"><div class="coluna__barra" style="height:${(m.total / maxM) * 100}%"><b>${m.total}</b></div><small>${MESES[mm - 1]}/${a.slice(2)}</small></div>`;
    }).join("") : '<p class="vazio">—</p>';

    // matriz bairro × categoria (tom do azul da marca)
    const bairros = r.por_bairro.slice(0, 20).map((b) => b.bairro);
    const cats = r.por_categoria.map((c) => c.categoria);
    const mapa = new Map(r.matriz.map((x) => [x.bairro + "|" + x.categoria, x.total]));
    const maxCel = Math.max(1, ...r.matriz.map((x) => x.total));
    $("#t-matriz").innerHTML = bairros.length ? `<thead><tr><th>Bairro</th>${cats.map((c) => `<th>${esc(CAT[c]?.nome || c)}</th>`).join("")}</tr></thead><tbody>` +
      bairros.map((b) => `<tr><td>${esc(b)}</td>${cats.map((c) => {
        const n = mapa.get(b + "|" + c) || 0;
        const a = n ? 0.12 + (n / maxCel) * 0.75 : 0;
        return `<td class="${n ? "c" : ""}" ${n ? `data-bairro="${esc(b)}" data-categoria="${esc(c)}"` : ""} style="background:rgb(15 83 152 / ${a});color:${a > .5 ? "#fff" : "inherit"}">${n || "·"}</td>`;
      }).join("")}</tr>`).join("") + "</tbody>" : "";

    document.querySelectorAll("[data-filtro]").forEach((b) => b.addEventListener("click", () => { $("#f-" + b.dataset.filtro).value = b.dataset.valor; garantirOpcao(b.dataset.filtro, b.dataset.valor); estado.pagina = 1; atualizar(); }));
    document.querySelectorAll("#t-matriz td.c").forEach((td) => td.addEventListener("click", () => {
      garantirOpcao("bairro", td.dataset.bairro); $("#f-bairro").value = td.dataset.bairro; $("#f-categoria").value = td.dataset.categoria; estado.pagina = 1; atualizar();
    }));
  }
  function garantirOpcao(campo, valor) {
    const s = $("#f-" + campo);
    if (![...s.options].some((o) => o.value === valor)) s.add(new Option(valor, valor));
  }

  /* ----------------------------- Lista ----------------------------- */
  async function carregarLista() {
    const p = filtrosAtuais(); p.set("pagina", estado.pagina); p.set("limite", estado.limite);
    const r = await api("/api/painel/demandas?" + p);
    $("#total-lista").textContent = `${fmt.format(r.total)} demanda(s)`;
    $("#t-lista").innerHTML = r.linhas.length ? r.linhas.map((d) => `<tr data-protocolo="${esc(d.protocolo)}" tabindex="0">
      <td class="protocolo" data-label="Protocolo">${esc(d.protocolo)}</td><td data-label="Data">${dataBR(d.criado_em)}</td><td data-label="Bairro">${esc(d.bairro)}</td>
      <td class="local" data-label="Título" title="${esc(d.titulo || d.logradouro)}">${esc(d.titulo || d.logradouro)}</td><td data-label="Categoria">${esc(d.categoria_nome)}</td>
      <td data-label="Etapa"><span class="selo selo--e-${esc(d.etapa)}">${esc(d.etapa_nome)}</span></td><td data-label="Indicação">${esc(d.numero_indicacao || "—")}</td></tr>`).join("")
      : '<tr><td colspan="7" class="vazio">Nenhuma demanda encontrada.</td></tr>';
    document.querySelectorAll("#t-lista tr[data-protocolo]").forEach((tr) => {
      const ir = () => (location.hash = "#/demandas/" + tr.dataset.protocolo);
      tr.addEventListener("click", ir); tr.addEventListener("keydown", (e) => { if (e.key === "Enter") ir(); });
    });
    const paginas = Math.max(1, Math.ceil(r.total / estado.limite));
    $("#pg-info").textContent = `Página ${estado.pagina} de ${paginas}`;
    $("#pg-ant").disabled = estado.pagina <= 1; $("#pg-prox").disabled = estado.pagina >= paginas;
  }

  Painel.modulos.painel = { render };
})();
