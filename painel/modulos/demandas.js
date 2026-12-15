/* Módulo Demandas (fase 2): quadro (kanban), lista, ficha completa, nova demanda e cadastro de tipos/órgãos.
   Rotas: #/demandas · #/demandas/LL-2026-000123 · #/demandas/config
   Botões aparecem conforme Painel.pode(); a proteção real é no servidor. */
(function () {
  "use strict";
  const { $, esc, fmt, dataBR, debounce } = Painel;
  const api = Painel.api, post = Painel.post, toast = Painel.toast;
  const URL_D = "/api/painel/demandas";
  const ORDEM_ETAPAS = ["recebido", "em_analise", "encaminhado", "aguardando", "resolvido", "nao_atendido"];
  const SUGESTOES = ["Protocolar Indicação na Câmara", "Ligar para o órgão responsável", "Enviar ofício ao órgão", "Cobrar resposta do órgão", "Avisar o munícipe do andamento"];
  const ler = (k, padrao) => { try { return localStorage.getItem(k) || padrao; } catch { return padrao; } };
  const gravar = (k, v) => { try { localStorage.setItem(k, v); } catch { /* sem armazenamento */ } };

  const selo = (classe, texto, titulo = "") => `<span class="selo selo--${esc(classe)}"${titulo ? ` title="${esc(titulo)}"` : ""}>${esc(texto)}</span>`;
  const seloEtapa = (d) => selo("e-" + d.etapa, d.etapa_nome);
  const seloPrioridade = (d) => (d.prioridade && d.prioridade !== "media" ? selo("p-" + d.prioridade, d.prioridade_nome) : "");
  const prazoTexto = (d) => (d.prazo ? `<span class="prazo${d.atrasada ? " prazo--atrasado" : ""}" title="${d.atrasada ? "Prazo vencido" : "Prazo"}">${d.atrasada ? "Atrasada · " : "Prazo "}${Painel.dataCurta(d.prazo)}</span>` : "");
  const opcoes = (lista, atual, vazio) => (vazio !== undefined ? `<option value="">${esc(vazio)}</option>` : "") +
    lista.map((o) => `<option value="${esc(o.id)}" ${String(o.id) === String(atual ?? "") ? "selected" : ""}>${esc(o.nome)}</option>`).join("");
  const listaDe = (obj) => Object.entries(obj).map(([id, v]) => ({ id, nome: typeof v === "string" ? v : v.nome }));

  /* =============================== Entrada =============================== */
  function render(container, ctx) {
    const p = ctx.params[0];
    if (p === "config") return telaConfig(container);
    if (p && p !== "nova" && !/^[a-z_]+$/.test(p)) return telaFicha(container, decodeURIComponent(p).toUpperCase());
    const limpar = telaLista(container, ctx);
    // atalhos vindos do Início: #/demandas/atrasadas, /vencem_hoje, /aguardando, /urgentes
    if (["atrasadas", "vencem_hoje", "aguardando", "urgentes", "abertas"].includes(p)) { $("#df-situacao").value = p; history.replaceState(null, "", "#/demandas"); }
    if (p === "nova") { history.replaceState(null, "", "#/demandas"); novaDemanda(); }
    return limpar;
  }

  /* =============================== Quadro e lista =============================== */
  const CAMPOS_FILTRO = ["busca", "prioridade", "tipo_id", "responsavel_id", "etapa", "bairro", "de", "ate", "situacao"];
  let estado = {};

  function telaLista(container, ctx) {
    estado = { visao: ler("demandas.visao", "quadro"), pagina: 1, limite: 30, ordem: "protocolo", dir: "desc", vivo: true };
    container.innerHTML = `
      <h1 class="titulo-pagina">${esc(ctx.nome)}</h1>
      <section class="kpis kpis--4" id="d-contadores" aria-live="polite"></section>
      <section class="filtros" aria-label="Filtros de demandas">
        <label class="filtros__busca">Buscar<input type="search" id="df-busca" placeholder="Protocolo, título, nome, rua, telefone…"></label>
        <label>Prioridade<select id="df-prioridade"><option value="">Todas</option></select></label>
        <label>Tipo<select id="df-tipo_id"><option value="">Todos</option></select></label>
        <label>Responsável<select id="df-responsavel_id"><option value="">Todos</option><option value="nenhum">Sem responsável</option></select></label>
        <label class="so-lista">Etapa<select id="df-etapa"><option value="">Todas</option></select></label>
        <label>Bairro<select id="df-bairro"><option value="">Todos</option></select></label>
        <label>De<input type="date" id="df-de"></label>
        <label>Até<input type="date" id="df-ate"></label>
        <input type="hidden" id="df-situacao">
        <div class="filtros__atalhos">
          <div class="alternar" role="group" aria-label="Forma de exibir">
            <button type="button" data-visao="quadro">Quadro</button><button type="button" data-visao="lista">Lista</button>
          </div>
          <button type="button" id="df-limpar" class="link">Limpar filtros</button>
        </div>
      </section>
      <div id="d-area"></div>`;
    const acoes = $("#topo-acoes");
    acoes.innerHTML = (Painel.pode("mandato", "editar") ? '<a class="btn btn--sec" href="#/demandas/config">Tipos e órgãos</a>' : "") +
      (Painel.pode("demandas", "exportar") ? '<a class="btn btn--sec" id="d-csv" href="#">Exportar CSV</a>' : "") +
      (Painel.pode("demandas", "criar") ? '<button class="btn" type="button" id="d-nova">Nova demanda</button>' : "");
    $("#d-nova")?.addEventListener("click", () => novaDemanda());
    $("#d-csv")?.addEventListener("click", (e) => { e.preventDefault(); location.href = "/api/painel/relatorio.csv?" + filtros(); });
    prepararLista().catch((e) => toast(e.message));
    const timer = setInterval(() => { if (!document.querySelector("dialog[open]") && !estado.arrastando) carregar(); }, 90000);
    return () => { estado.vivo = false; clearInterval(timer); };
  }

  async function prepararLista() {
    const cat = await Painel.catalogo();
    listaDe(cat.prioridades).forEach((o) => $("#df-prioridade").add(new Option(o.nome, o.id)));
    cat.tipos.filter((t) => t.ativo).forEach((t) => $("#df-tipo_id").add(new Option(t.nome, t.id)));
    cat.pessoas.forEach((u) => $("#df-responsavel_id").add(new Option(u.nome, u.id)));
    ORDEM_ETAPAS.forEach((e) => $("#df-etapa").add(new Option(cat.etapas[e].nome, e)));
    cat.bairros.forEach((b) => $("#df-bairro").add(new Option(b, b)));
    // filtro vindo de outra tela (ex.: "Ver demandas do bairro" no Mapa)
    try {
      const f = JSON.parse(sessionStorage.getItem("demandas.filtro") || "null");
      sessionStorage.removeItem("demandas.filtro");
      if (f?.bairro) { if (![...$("#df-bairro").options].some((o) => o.value === f.bairro)) $("#df-bairro").add(new Option(f.bairro, f.bairro)); $("#df-bairro").value = f.bairro; }
    } catch { /* sem armazenamento */ }
    CAMPOS_FILTRO.forEach((c) => $("#df-" + c).addEventListener(c === "busca" ? "input" : "change",
      debounce(() => { estado.pagina = 1; carregar(); }, c === "busca" ? 350 : 0)));
    $("#df-limpar").addEventListener("click", () => { CAMPOS_FILTRO.forEach((c) => ($("#df-" + c).value = "")); estado.pagina = 1; carregar(); });
    document.querySelectorAll("[data-visao]").forEach((b) => b.addEventListener("click", () => { estado.visao = b.dataset.visao; gravar("demandas.visao", estado.visao); carregar(); }));
    await carregar();
  }

  function filtros() {
    const p = new URLSearchParams();
    CAMPOS_FILTRO.forEach((c) => { const v = $("#df-" + c)?.value.trim(); if (v && !(c === "etapa" && estado.visao === "quadro")) p.set(c, v); });
    return p;
  }

  async function carregar() {
    if (!estado.vivo) return;
    document.querySelectorAll("[data-visao]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.visao === estado.visao)));
    document.querySelectorAll(".so-lista").forEach((el) => (el.hidden = estado.visao === "quadro"));
    try {
      await Promise.all([contadores(), estado.visao === "quadro" ? quadro() : lista()]);
    } catch (e) { toast(e.message); }
  }

  async function contadores() {
    const c = await api(URL_D + "/contadores");
    const sit = $("#df-situacao").value;
    const card = (id, titulo, valor, sub) => `<button type="button" class="kpi kpi--botao${sit === id ? " kpi--ativo" : ""}" data-situacao="${id}" aria-pressed="${sit === id}">
      <small>${titulo}</small><strong>${fmt.format(valor || 0)}</strong><span>${esc(sub)}</span></button>`;
    $("#d-contadores").innerHTML =
      card("abertas", "Em aberto", c.em_aberto, `${fmt.format(c.novas_semana || 0)} nova(s) nos últimos 7 dias`) +
      card("urgentes", "Urgentes", c.urgentes, "prioridade urgente, em aberto") +
      card("atrasadas", "Atrasadas", c.atrasadas, "prazo vencido") +
      `<div class="kpi"><small>Resolvidas no mês</small><strong>${fmt.format(c.resolvidas_mes || 0)}</strong><span>${fmt.format(c.resolvidas_mes_no_prazo || 0)} dentro do prazo</span></div>`;
    document.querySelectorAll("[data-situacao]").forEach((b) => b.addEventListener("click", () => {
      $("#df-situacao").value = $("#df-situacao").value === b.dataset.situacao ? "" : b.dataset.situacao; estado.pagina = 1; carregar();
    }));
  }

  async function quadro() {
    const [r, cat] = await Promise.all([api(URL_D + "/quadro?" + filtros()), Painel.catalogo()]);
    if (!estado.vivo) return;
    const podeMover = Painel.pode("demandas", "editar");
    const porEtapa = Object.fromEntries(ORDEM_ETAPAS.map((e) => [e, []]));
    r.linhas.forEach((d) => porEtapa[d.etapa]?.push(d));
    $("#d-area").innerHTML = `<p class="dica quadro__dica">${podeMover ? "Arraste os cartões entre as colunas para mudar a etapa. " : ""}Resolvidas e não atendidas mostram só os últimos 30 dias.</p>
      <div class="quadro" role="list">${ORDEM_ETAPAS.map((e) => `
        <section class="quadro__coluna quadro__coluna--${e}" data-etapa="${e}" role="listitem" aria-label="${esc(cat.etapas[e].nome)}">
          <header><h2>${esc(cat.etapas[e].nome)}</h2><span class="quadro__n">${porEtapa[e].length}</span></header>
          <div class="quadro__cartoes">${porEtapa[e].map((d) => cartao(d, podeMover)).join("") || '<p class="vazio">Nada aqui.</p>'}</div>
        </section>`).join("")}</div>`;
    if (!podeMover) return;
    let arrastado = null;
    document.querySelectorAll(".qcartao").forEach((c) => {
      c.addEventListener("dragstart", (e) => { arrastado = c; estado.arrastando = true; c.classList.add("arrastando"); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", c.dataset.protocolo); });
      c.addEventListener("dragend", () => { c.classList.remove("arrastando"); estado.arrastando = false; document.querySelectorAll(".quadro__coluna").forEach((x) => x.classList.remove("alvo")); });
    });
    document.querySelectorAll(".quadro__coluna").forEach((col) => {
      col.addEventListener("dragover", (e) => { if (!arrastado) return; e.preventDefault(); col.classList.add("alvo"); });
      col.addEventListener("dragleave", (e) => { if (!col.contains(e.relatedTarget)) col.classList.remove("alvo"); });
      col.addEventListener("drop", async (e) => {
        e.preventDefault(); col.classList.remove("alvo");
        const c = arrastado; arrastado = null;
        if (!c || c.dataset.etapa === col.dataset.etapa) return;
        col.querySelector(".quadro__cartoes .vazio")?.remove();
        col.querySelector(".quadro__cartoes").prepend(c);
        try { await mudarEtapa(c.dataset.protocolo, col.dataset.etapa); } catch (err) { toast(err.message); }
        carregar();
      });
    });
    // Teclado: Enter abre; o menu "Mover para…" fica na ficha (barra de etapas)
  }

  function cartao(d, arrastavel) {
    return `<a class="qcartao qcartao--${esc(d.prioridade)}${d.atrasada ? " qcartao--atrasada" : ""}" href="#/demandas/${esc(d.protocolo)}" data-protocolo="${esc(d.protocolo)}" data-etapa="${esc(d.etapa)}" ${arrastavel ? 'draggable="true"' : ""}>
      <span class="qcartao__topo"><span class="protocolo">${esc(d.protocolo)}</span>${seloPrioridade(d)}${d.demo ? selo("demo", "exemplo") : ""}</span>
      <strong>${esc(d.titulo || `${d.categoria_nome} — ${d.logradouro}`)}</strong>
      <small>${esc(d.bairro)}${d.tipo_nome ? " · " + esc(d.tipo_nome) : ""}</small>
      <span class="qcartao__base">${d.responsavel_nome ? `<span class="avatar avatar--mini" title="Responsável: ${esc(d.responsavel_nome)}">${esc(iniciais(d.responsavel_nome))}</span>` : '<span class="dica">sem responsável</span>'}${prazoTexto(d)}</span>
    </a>`;
  }
  const iniciais = (n) => String(n).replace(/[^\p{L}\s]/gu, "").split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]).join("").toUpperCase();

  async function lista() {
    const p = filtros(); p.set("pagina", estado.pagina); p.set("limite", estado.limite); p.set("ordem", estado.ordem); p.set("dir", estado.dir);
    const r = await api(URL_D + "?" + p);
    if (!estado.vivo) return;
    const col = (id, nome) => `<th aria-sort="${estado.ordem === id ? (estado.dir === "asc" ? "ascending" : "descending") : "none"}"><button type="button" class="ordenar" data-ordem="${id}">${nome}${estado.ordem === id ? (estado.dir === "asc" ? " ▲" : " ▼") : ""}</button></th>`;
    const paginas = Math.max(1, Math.ceil(r.total / estado.limite));
    $("#d-area").innerHTML = `<section class="cartao cartao--largo">
      <header class="cartao__topo"><h2>Demandas</h2><span class="dica">${fmt.format(r.total)} demanda(s)</span></header>
      <div class="tabela-rolagem"><table class="lista lista--demandas">
        <thead><tr>${col("protocolo", "Protocolo")}<th>Título</th>${col("etapa", "Etapa")}${col("prioridade", "Prioridade")}${col("responsavel", "Responsável")}${col("prazo", "Prazo")}<th>Bairro</th>${col("data", "Recebida")}</tr></thead>
        <tbody>${r.linhas.length ? r.linhas.map((d) => `<tr data-protocolo="${esc(d.protocolo)}" tabindex="0">
          <td class="protocolo" data-label="Protocolo">${esc(d.protocolo)}</td>
          <td class="local" data-label="Título" title="${esc(d.titulo || "")}">${esc(d.titulo || d.logradouro)}</td>
          <td data-label="Etapa">${seloEtapa(d)}</td><td data-label="Prioridade">${selo("p-" + d.prioridade, d.prioridade_nome || "—")}</td>
          <td data-label="Responsável">${esc(d.responsavel_nome || "—")}</td><td data-label="Prazo">${d.prazo ? prazoTexto(d) : "—"}</td>
          <td data-label="Bairro">${esc(d.bairro)}</td><td data-label="Recebida">${dataBR(d.criado_em)}</td></tr>`).join("")
          : '<tr><td colspan="8" class="vazio">Nenhuma demanda encontrada.</td></tr>'}</tbody></table></div>
      <div class="paginacao"><button type="button" id="dl-ant" ${estado.pagina <= 1 ? "disabled" : ""}>‹ Anterior</button><span>Página ${estado.pagina} de ${paginas}</span><button type="button" id="dl-prox" ${estado.pagina >= paginas ? "disabled" : ""}>Próxima ›</button></div>
    </section>`;
    document.querySelectorAll("tr[data-protocolo]").forEach((tr) => {
      const ir = () => (location.hash = "#/demandas/" + tr.dataset.protocolo);
      tr.addEventListener("click", ir); tr.addEventListener("keydown", (e) => { if (e.key === "Enter") ir(); });
    });
    document.querySelectorAll(".ordenar").forEach((b) => b.addEventListener("click", () => {
      const o = b.dataset.ordem; estado.dir = estado.ordem === o && estado.dir === "desc" ? "asc" : "desc"; estado.ordem = o; lista().catch((e) => toast(e.message));
    }));
    $("#dl-ant").addEventListener("click", () => { estado.pagina--; lista(); });
    $("#dl-prox").addEventListener("click", () => { estado.pagina++; lista(); });
  }

  /** Muda a etapa pedindo número da Indicação (ao encaminhar) e observação opcional. */
  async function mudarEtapa(protocolo, etapa, atual = {}) {
    const cat = await Painel.catalogo();
    const pedeNumero = etapa === "encaminhado" && !atual.numero_indicacao;
    const r = await Painel.dialogo({
      titulo: `Mover para “${cat.etapas[etapa].nome}”`,
      html: `<div class="form">
        ${pedeNumero ? '<label>Nº da Indicação na Câmara (se já protocolada)<input name="numero_indicacao" maxlength="30" placeholder="ex.: 1234/2026"></label>' : ""}
        <label>Observação (fica no histórico interno)<input name="nota" maxlength="500" placeholder="opcional"></label>
        <p class="dica">${cat.etapas[etapa].aberta ? "" : "A demanda será marcada como concluída. "}O munícipe recebe aviso automático quando houver canal ligado.</p></div>`,
      botoes: [{ valor: "cancelar", texto: "Cancelar", classe: "btn--sec", submit: false }, { valor: "ok", texto: "Mover" }],
    });
    if (r.valor !== "ok") throw new Error("Mudança cancelada.");
    const f = Object.fromEntries(new FormData(r.form));
    const corpo = { etapa, nota: f.nota || undefined };
    if (f.numero_indicacao?.trim()) corpo.numero_indicacao = f.numero_indicacao.trim();
    const d = await post(`${URL_D}/${encodeURIComponent(protocolo)}`, corpo, "PATCH");
    toast(`${d.protocolo}: ${d.etapa_nome}`, "ok");
    return d;
  }

  /* =============================== Nova demanda =============================== */
  /** opcoes: { municipe: {id, nome, telefone_formatado, bairro, endereco}, titulo, descricao, origem, aoCriar(d) } */
  async function novaDemanda(pre = {}) {
    if (!Painel.pode("demandas", "criar")) { toast("Seu perfil não pode registrar demandas."); return null; }
    const cat = await Painel.catalogo();
    const veMunicipes = Painel.pode("municipes", "ver"), criaMunicipe = Painel.pode("municipes", "criar");
    const m = pre.municipe;
    let escolhido = m || null;
    const tipos = cat.tipos.filter((t) => t.ativo);
    return new Promise((fim) => Painel.dialogo({
      titulo: "Nova demanda",
      html: `<div class="form form--grade">
        <fieldset class="span-2"><legend>Munícipe</legend>
          <div id="nd-escolhido" ${m ? "" : "hidden"}>${m ? escolhidoHtml(m) : ""}</div>
          <div id="nd-busca-area" ${m ? "hidden" : ""}>
            ${veMunicipes ? `<label>Buscar no cadastro<input id="nd-busca" type="search" autocomplete="off" placeholder="Nome, telefone ou bairro" aria-controls="nd-sugestoes"></label>
              <ul class="sugestoes" id="nd-sugestoes" role="listbox" hidden></ul>` : ""}
            ${criaMunicipe ? `<details id="nd-novo" ${veMunicipes ? "" : "open"}><summary>Cadastrar munícipe novo</summary>
              <div class="form form--grade"><label>Nome<input name="mn_nome" maxlength="120"></label><label>Telefone / WhatsApp<input name="mn_telefone" inputmode="tel" maxlength="20" placeholder="(19) 9…"></label></div></details>`
              : '<p class="dica">Sem permissão para cadastrar munícipes: a demanda fica sem munícipe identificado.</p>'}
          </div>
        </fieldset>
        <label class="span-2">Título<input name="titulo" required minlength="4" maxlength="140" value="${esc(pre.titulo || "")}" placeholder="ex.: Buraco na Rua Dom Pedro II"></label>
        <label>Tipo<select name="tipo_id" required>${opcoes(tipos, pre.tipo_id, "Escolha…")}</select></label>
        <label>Prioridade<select name="prioridade">${opcoes(listaDe(cat.prioridades), "media")}</select></label>
        <label>Origem<select name="origem">${opcoes(listaDe(cat.origens).filter((o) => o.id !== "formulario" && o.id !== "importacao"), pre.origem || "presencial")}</select></label>
        <label>Responsável<select name="responsavel_id">${opcoes(cat.pessoas, "", "Ninguém por enquanto")}</select></label>
        <label>Prazo<input type="date" name="prazo"></label>
        <label>Bairro<input name="bairro" list="nd-bairros" maxlength="80" value="${esc(m?.bairro || "")}"><datalist id="nd-bairros">${cat.bairros.map((b) => `<option value="${esc(b)}">`).join("")}</datalist></label>
        <label class="span-2">Local (rua, número, referência)<input name="logradouro" maxlength="200" value="${esc(m?.endereco || "")}"></label>
        <label class="span-2">Descrição<textarea name="descricao" rows="4" required minlength="5" maxlength="3000">${esc(pre.descricao || "")}</textarea></label>
        <label class="inline span-2"><input type="checkbox" name="avisar_cidadao"> Avisar o munícipe com o protocolo (WhatsApp/e-mail automáticos, quando ligados)</label>
      </div>`,
      botoes: [{ valor: "cancelar", texto: "Cancelar", classe: "btn--sec", submit: false }, { valor: "ok", texto: "Registrar demanda" }],
      aoAbrir(dlg) {
        const form = dlg.querySelector("form");
        // impede o "submit" do <dialog> de fechar quando há erro
        form.addEventListener("submit", async (e) => {
          if (e.submitter?.value !== "ok") return;
          e.preventDefault();
          const f = Object.fromEntries(new FormData(form));
          const corpo = { titulo: f.titulo, tipo_id: Number(f.tipo_id), prioridade: f.prioridade, origem: f.origem, responsavel_id: f.responsavel_id ? Number(f.responsavel_id) : undefined,
            prazo: f.prazo || undefined, bairro: f.bairro, logradouro: f.logradouro, descricao: f.descricao, avisar_cidadao: !!f.avisar_cidadao };
          if (escolhido) corpo.municipe_id = escolhido.id;
          else if (f.mn_nome?.trim()) corpo.municipe_novo = { nome: f.mn_nome, telefone: f.mn_telefone };
          const botao = e.submitter; botao.disabled = true;
          try {
            const d = await post(URL_D, corpo);
            dlg.close("ok"); toast(`Demanda ${d.protocolo} registrada`, "ok");
            if (pre.aoCriar) pre.aoCriar(d); else location.hash = "#/demandas/" + d.protocolo;
            fim(d);
          } catch (err) { botao.disabled = false; mostrarErro(form, err.message); }
        });
        dlg.addEventListener("close", () => fim(null));
        $("#nd-escolhido", dlg).addEventListener("click", (e) => { if (e.target.closest("[data-trocar]")) { escolhido = null; $("#nd-escolhido", dlg).hidden = true; $("#nd-busca-area", dlg).hidden = false; $("#nd-busca", dlg)?.focus(); } });
        const busca = $("#nd-busca", dlg), sug = $("#nd-sugestoes", dlg);
        if (!busca) return;
        busca.addEventListener("input", debounce(async () => {
          const q = busca.value.trim();
          if (q.length < 2) { sug.hidden = true; return; }
          const r = await api("/api/painel/municipes?limite=8&busca=" + encodeURIComponent(q)).catch(() => ({ linhas: [] }));
          sug.innerHTML = r.linhas.length ? r.linhas.map((x, i) => `<li role="option" tabindex="-1" data-i="${i}"><strong>${esc(x.nome)}</strong><small>${esc([x.telefone_formatado, x.bairro].filter(Boolean).join(" · "))}</small></li>`).join("")
            : '<li class="vazio">Ninguém encontrado. Cadastre abaixo.</li>';
          sug.hidden = false;
          sug.querySelectorAll("li[data-i]").forEach((li) => li.addEventListener("click", () => {
            escolhido = r.linhas[li.dataset.i];
            $("#nd-escolhido", dlg).innerHTML = escolhidoHtml(escolhido); $("#nd-escolhido", dlg).hidden = false; $("#nd-busca-area", dlg).hidden = true;
            const bairro = form.elements.bairro, rua = form.elements.logradouro;
            if (!bairro.value && escolhido.bairro) bairro.value = escolhido.bairro;
            if (!rua.value && escolhido.endereco) rua.value = escolhido.endereco;
          }));
        }, 250));
        busca.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); sug.querySelector("li[data-i]")?.click(); } });
      },
    }));
  }
  const escolhidoHtml = (m) => `<div class="escolhido"><span><strong>${esc(m.nome)}</strong> <small>${esc([m.telefone_formatado, m.bairro].filter(Boolean).join(" · "))}</small></span>
    <button type="button" class="link" data-trocar data-fica>trocar</button></div>`;
  function mostrarErro(form, msg) {
    let e = form.querySelector(".form__erro");
    if (!e) { e = document.createElement("p"); e.className = "form__erro"; e.setAttribute("role", "alert"); form.querySelector(".dialogo__corpo").prepend(e); }
    e.textContent = msg; e.scrollIntoView({ block: "nearest" });
  }
  Painel.novaDemanda = novaDemanda;

  /* =============================== Ficha =============================== */
  const ORIGEM_TEXTO = { padrao: "Texto automático do portal", ia: "Redigido por IA", manual: "Ajustado pelo gabinete" };
  const grifar = (t) => esc(t).replace(/\[[^\]]+\]/g, (m) => `<mark>${m}</mark>`);
  const NOME_TAREFA = { documento: "Documento de Indicação", gabinete: "Envio ao sistema do gabinete", whatsapp: "WhatsApp automático", email: "E-mail ao munícipe", email_gabinete: "E-mail interno" };
  const TITULO_HIST = { nota: "Anotação", edicao: "Alteração", foto: "Foto", encaminhamento: "Encaminhamento", mensagem: "Mensagem ao munícipe", documento: "Documento" };
  const ICONE_HIST = { etapa: "●", edicao: "✎", nota: "✉", foto: "▣", encaminhamento: "☑", mensagem: "✆", documento: "▤" };

  function telaFicha(container, protocolo) {
    let vivo = true;
    container.innerHTML = '<p class="dica">Carregando…</p>';
    const carregarFicha = async () => {
      const [d, cat] = await Promise.all([api(`${URL_D}/${encodeURIComponent(protocolo)}`), Painel.catalogo()]);
      if (!vivo) return;
      montarFicha(container, d, cat, carregarFicha);
    };
    carregarFicha().catch((e) => { container.innerHTML = `<section class="cartao vazio-grande"><h1>Demanda não encontrada</h1><p>${esc(e.message)}</p><a class="btn btn--sec" href="#/demandas">Voltar às demandas</a></section>`; });
    return () => { vivo = false; };
  }

  function montarFicha(container, d, cat, recarregar) {
    const podeEditar = Painel.pode("demandas", "editar"), podeExcluir = Painel.pode("demandas", "excluir");
    const t = d.indicacao, docEditar = !!t && Painel.pode("documentos", "editar");
    const encFeitos = d.encaminhamentos.filter((e) => e.feito).length;
    document.title = `${d.protocolo} | Demandas`;

    $("#topo-acoes").innerHTML = `${podeEditar && d.tem_whatsapp ? '<button type="button" class="btn btn--verde" id="f-zap">Avisar pelo WhatsApp</button>' : ""}
      ${Painel.pode("assistente", "criar") ? '<button type="button" class="btn btn--sec" id="f-resumir">Resumir</button><button type="button" class="btn btn--sec" id="f-sugerir">Sugerir resposta</button>' : ""}
      ${d.etapa === "resolvido" && Painel.pode("posts", "criar") ? '<button type="button" class="btn btn--sec" id="f-arte">Criar arte</button>' : ""}
      <button type="button" class="btn btn--sec" id="f-pdf">Exportar PDF</button>`;

    container.innerHTML = `
      <nav class="migalhas" aria-label="Caminho"><a href="#/demandas">Demandas</a> › <span>${esc(d.protocolo)}</span></nav>
      <header class="ficha__topo">
        <div><p class="protocolo protocolo--grande">${esc(d.protocolo)}</p><h1 class="titulo-pagina">${esc(d.titulo || `${d.categoria_nome} — ${d.logradouro}`)}</h1>
          <p class="ficha__selos">${seloEtapa(d)} ${selo("p-" + d.prioridade, "Prioridade " + (d.prioridade_nome || "").toLowerCase())} ${d.atrasada ? selo("atrasada", "Prazo vencido") : ""} ${d.demo ? selo("demo", "Dado de exemplo") : ""}
            <small class="dica">Recebida em ${dataBR(d.criado_em, true)} · ${esc(d.origem_nome || "")}${d.criado_por_nome ? " por " + esc(d.criado_por_nome) : ""}</small></p></div>
      </header>

      <ol class="etapas" aria-label="Etapas da demanda">${ORDEM_ETAPAS.map((e, i) => {
        const atual = e === d.etapa, passou = ORDEM_ETAPAS.indexOf(d.etapa) > i && d.etapa !== "nao_atendido" && e !== "nao_atendido";
        return `<li><button type="button" class="etapas__passo${atual ? " atual" : ""}${passou ? " feito" : ""} etapas__passo--${e}" data-etapa="${e}" ${atual ? 'aria-current="step"' : ""} ${podeEditar && !atual ? "" : "disabled"}>${esc(cat.etapas[e].nome)}</button></li>`;
      }).join("")}</ol>

      <div class="ficha">
        <div class="ficha__principal">
          ${d.bairro_fora_lista ? '<p class="aviso">Bairro digitado pelo cidadão (fora da lista). Confira antes de encaminhar.</p>' : ""}
          <section class="cartao"><header class="cartao__topo"><h2>Detalhes</h2></header>
            <form class="form form--grade" id="f-detalhes">
              <label class="span-2">Título<input name="titulo" maxlength="140" value="${esc(d.titulo || "")}" ${podeEditar ? "" : "disabled"}></label>
              <label>Tipo<select name="tipo_id" ${podeEditar ? "" : "disabled"}>${opcoes(cat.tipos.filter((x) => x.ativo || x.id === d.tipo_id), d.tipo_id, "—")}</select></label>
              <label>Órgão responsável<select name="orgao_id" ${podeEditar ? "" : "disabled"}>${opcoes(cat.orgaos.filter((x) => x.ativo || x.id === d.orgao_id), d.orgao_id, "Não definido")}</select></label>
              <label>Prioridade<select name="prioridade" ${podeEditar ? "" : "disabled"}>${opcoes(listaDe(cat.prioridades), d.prioridade)}</select></label>
              <label>Responsável<select name="responsavel_id" ${podeEditar ? "" : "disabled"}>${opcoes(cat.pessoas, d.responsavel_id, "Ninguém")}</select></label>
              <label>Prazo<input type="date" name="prazo" value="${esc(d.prazo || "")}" ${podeEditar ? "" : "disabled"}></label>
              <label>Nº da Indicação<input name="numero_indicacao" maxlength="30" value="${esc(d.numero_indicacao || "")}" placeholder="ex.: 1234/2026" ${podeEditar ? "" : "disabled"}></label>
              <label>Bairro<input name="bairro" maxlength="80" value="${esc(d.bairro || "")}" ${podeEditar ? "" : "disabled"}></label>
              <label>Local<input name="logradouro" maxlength="200" value="${esc(d.logradouro || "")}" ${podeEditar ? "" : "disabled"}></label>
              <label class="span-2">Descrição<textarea name="descricao" rows="4" maxlength="3000" ${podeEditar ? "" : "disabled"}>${esc(d.descricao || "")}</textarea></label>
              ${d.latitude ? `<p class="span-2"><a href="https://www.google.com/maps?q=${d.latitude},${d.longitude}" target="_blank" rel="noopener">Ver o local no mapa</a></p>` : ""}
              ${podeEditar ? '<div class="linha-botoes span-2"><button class="btn" type="submit">Salvar alterações</button><span class="dica" id="f-det-status"></span></div>' : ""}
            </form></section>

          <section class="cartao"><header class="cartao__topo"><h2>Fotos</h2><span class="dica">antes e depois</span></header>
            <div class="fotos">${["antes", "depois"].map((mo) => `<div><h3 class="fotos__titulo">${mo === "antes" ? "Antes" : "Depois"}</h3><div class="fotos__grade">${
              d.fotos.filter((f) => f.momento === mo).map((f) => `<figure class="fotos__item"><a href="${URL_D}/${d.id}/fotos/${f.id}" target="_blank" rel="noopener"><img src="${URL_D}/${d.id}/fotos/${f.id}" alt="${esc(f.legenda || "Foto " + mo)}" loading="lazy"></a>
                <figcaption>${esc(f.legenda || dataBR(f.criado_em))}${podeExcluir && f.id !== "cidadao" ? ` <button type="button" class="link" data-remover-foto="${f.id}">remover</button>` : ""}</figcaption></figure>`).join("") || '<p class="vazio">Nenhuma.</p>'}</div></div>`).join("")}</div>
            ${podeEditar ? `<form class="form form--linha" id="f-foto"><label>Momento<select name="momento"><option value="antes">Antes</option><option value="depois">Depois</option></select></label>
              <label>Foto<input type="file" name="foto" accept="image/*" capture="environment" required></label><button class="btn btn--sec" type="submit">Enviar foto</button></form>` : ""}
          </section>

          <section class="cartao"><header class="cartao__topo"><h2>Encaminhamentos</h2><span class="dica">${encFeitos} de ${d.encaminhamentos.length} feito(s)</span></header>
            ${d.encaminhamentos.length ? `<div class="progresso" role="progressbar" aria-valuemin="0" aria-valuemax="${d.encaminhamentos.length}" aria-valuenow="${encFeitos}"><span style="width:${(encFeitos / d.encaminhamentos.length) * 100}%"></span></div>` : ""}
            <ul class="checklist">${d.encaminhamentos.map((e) => `<li><label class="inline"><input type="checkbox" data-enc="${e.id}" ${e.feito ? "checked" : ""} ${podeEditar ? "" : "disabled"}>
              <span${e.feito ? ' class="feito"' : ""}>${esc(e.texto)}</span></label>${e.feito ? `<small class="dica">${esc(e.feito_por_nome || "")} · ${dataBR(e.feito_em)}</small>` : ""}
              ${podeEditar ? `<button type="button" class="link" data-remover-enc="${e.id}" aria-label="Remover ${esc(e.texto)}">×</button>` : ""}</li>`).join("") || '<li class="vazio">Nenhum passo ainda.</li>'}</ul>
            ${podeEditar ? `<form class="form form--linha" id="f-enc"><label class="cresce">Novo passo<input name="texto" maxlength="200" list="f-enc-sug" placeholder="ex.: Ligar para a SOSU"><datalist id="f-enc-sug">${SUGESTOES.map((s) => `<option value="${esc(s)}">`).join("")}</datalist></label><button class="btn btn--sec" type="submit">Adicionar</button></form>
              ${d.encaminhamentos.length ? "" : `<p class="dica">Sugestões: ${SUGESTOES.map((s) => `<button type="button" class="chip" data-sugestao="${esc(s)}">${esc(s)}</button>`).join(" ")}</p>`}` : ""}
          </section>

          ${t ? secaoIndicacao(d, t, docEditar, cat) : ""}

          <section class="cartao"><header class="cartao__topo"><h2>Histórico</h2></header>
            ${podeEditar ? '<form class="form form--linha" id="f-nota"><label class="cresce">Anotação interna<input name="nota" maxlength="500" placeholder="ex.: Liguei para o DAE, prometeram visita na sexta"></label><button class="btn btn--sec" type="submit">Anotar</button></form>' : ""}
            <ul class="historico historico--linha">${d.historico.map((h) => `<li class="historico__${esc(h.tipo || "etapa")}"><span class="historico__icone" aria-hidden="true">${ICONE_HIST[h.tipo] || "●"}</span>
              <div><strong>${esc(!h.tipo || h.tipo === "etapa" ? h.status_nome : TITULO_HIST[h.tipo] || h.status_nome)}</strong> <small>${dataBR(h.criado_em, true)}${h.usuario ? " · " + esc(h.usuario) : ""}</small>${h.nota ? `<br>${esc(h.nota)}` : ""}</div></li>`).join("")}</ul>
          </section>

          <section class="cartao"><header class="cartao__topo"><h2>Automações</h2></header>
            ${d.tarefas.length ? d.tarefas.map((x) => `<div class="tarefa"><span>${esc(NOME_TAREFA[x.tipo] || x.tipo)}</span><span class="${esc(x.status)}" title="${esc(x.ultimo_erro || "")}">${x.status === "ok" ? (x.ultimo_erro?.startsWith("ignorado") ? "desligado" : "feito ✓") : x.status === "erro" ? "falhou" : "na fila"}${x.tentativas > 1 ? ` (${x.tentativas}×)` : ""}</span></div>`).join("") : '<p class="vazio">Nenhuma.</p>'}
            ${d.tarefas.some((x) => x.status === "erro") && podeEditar ? '<div class="linha-botoes"><button class="btn btn--sec" type="button" id="f-reenviar">Tentar de novo</button></div>' : ""}
            ${d.id_externo ? `<small class="dica">ID no sistema do gabinete: ${esc(d.id_externo)}</small>` : ""}
          </section>
        </div>

        <aside class="ficha__lado">
          <section class="cartao"><header class="cartao__topo"><h2>Munícipe</h2>${d.municipe ? `<a href="#/municipes/${d.municipe.id}" class="dica">abrir ficha</a>` : ""}</header>
            <dl class="dados dados--1"><dt>Nome</dt><dd>${esc(d.municipe?.nome || d.nome)}</dd>
              ${d.whatsapp ? `<dt>Telefone</dt><dd>${esc(d.whatsapp_formatado || d.whatsapp)}${d.tem_whatsapp ? "" : ' <small class="dica">(fixo)</small>'}</dd>` : ""}
              ${d.municipe?.email || d.email ? `<dt>E-mail</dt><dd>${esc(d.municipe?.email || d.email)}</dd>` : ""}
              ${d.municipe?.endereco ? `<dt>Endereço</dt><dd>${esc(d.municipe.endereco)}${d.municipe.bairro ? " — " + esc(d.municipe.bairro) : ""}</dd>` : ""}
            </dl>
            ${d.municipe?.outras?.length ? `<h3 class="sub">Outras demandas</h3><ul class="mini-lista">${d.municipe.outras.map((o) => `<li><a href="#/demandas/${esc(o.protocolo)}"><span class="protocolo">${esc(o.protocolo)}</span> ${esc(o.titulo || "")}</a> ${selo("e-" + o.etapa, o.etapa_nome)}</li>`).join("")}</ul>` : ""}
            ${d.mensagens?.length ? `<h3 class="sub">Mensagens enviadas</h3><ul class="mini-lista">${d.mensagens.slice(0, 5).map((m) => `<li><small>${dataBR(m.criado_em, true)} · ${esc(m.enviado_por || "")}</small><br>${esc(m.texto.slice(0, 120))}${m.texto.length > 120 ? "…" : ""}</li>`).join("")}</ul>` : ""}
          </section>
          <section class="cartao"><header class="cartao__topo"><h2>Ações rápidas</h2></header>
            <div class="pilha">
              ${Painel.pode("agenda", "criar") ? '<button type="button" class="btn btn--sec" id="f-visita">Agendar visita</button>' : ""}
              ${d.municipe && Painel.pode("demandas", "criar") ? '<button type="button" class="btn btn--sec" id="f-outra">Nova demanda deste munícipe</button>' : ""}
            </div></section>
          <section class="cartao"><header class="cartao__topo"><h2>Documentos vinculados</h2></header>
            <ul class="mini-lista" id="f-docs">${t ? `<li>Indicação${d.numero_indicacao ? " nº " + esc(d.numero_indicacao) : " (rascunho)"} ${d.tem_docx ? `· <a href="${URL_D}/${d.id}/indicacao.docx">Word</a>` : ""} ${d.tem_pdf ? `· <a href="${URL_D}/${d.id}/indicacao.pdf" target="_blank" rel="noopener">PDF</a>` : ""}</li>` : '<li class="vazio">Sem acesso a documentos.</li>'}</ul>
            ${Painel.pode("documentos", "criar") ? `<div class="pilha"><button type="button" class="btn btn--sec" data-novo-doc="oficio">Ofício ao órgão</button>
              <button type="button" class="btn btn--sec" data-novo-doc="requerimento">Requerimento</button></div>` : ""}</section>
        </aside>
      </div>`;

    ligarFicha(container, d, cat, recarregar);
  }

  function secaoIndicacao(d, t, docEditar, cat) {
    return `<section class="cartao"><header class="cartao__topo"><h2>Indicação</h2><span class="dica">${esc(ORIGEM_TEXTO[t.origem] || t.origem)}${t.modelo_ia ? ` (${esc(t.modelo_ia)})` : ""}</span></header>
      <dl class="dados">
        <dt>Assunto</dt><dd>${grifar(t.assunto)}</dd>
        <dt>Arquivo</dt><dd><small>${esc(t.nome_arquivo)}</small></dd>
        <dt>Setor competente</dt><dd>${grifar(t.secretaria)} <small class="dica">(sugestão — conferir)</small></dd>
        ${t.leitura_imagens ? `<dt>Leitura da foto</dt><dd>${esc(t.leitura_imagens)}</dd>` : ""}
      </dl>
      ${t.ia_erro ? `<p class="aviso">A IA não conseguiu redigir esta Indicação (${esc(t.ia_erro)}). O documento saiu com o texto automático.</p>` : ""}
      ${t.localizacao_completa === false && t.origem !== "manual" ? '<p class="aviso">Endereço sem número ou cruzamento: complete a localização (trecho grifado) antes de imprimir.</p>' : ""}
      <div class="linha-botoes">
        ${d.tem_docx ? `<a class="btn btn--sec" href="${URL_D}/${d.id}/indicacao.docx">Baixar Word</a>` : '<span class="dica">Gerando documento…</span>'}
        ${d.tem_pdf ? `<a class="btn btn--sec" href="${URL_D}/${d.id}/indicacao.pdf" target="_blank" rel="noopener">Abrir PDF</a>` : ""}
        ${cat.ia && docEditar ? '<button class="btn btn--sec" type="button" id="f-ia">Redigir de novo com IA</button>' : ""}
      </div>
      ${docEditar ? `<details class="editar-texto"><summary>Editar o texto da Indicação</summary><form class="form" id="f-texto">
        <label>Ementa (começa com "Indica …")<textarea name="ementa" rows="3">${esc(t.ementa)}</textarea></label>
        <label>Texto (cada linha vira um parágrafo; saudação, fecho, data e assinatura entram sozinhos)<textarea name="corpo" rows="7">${esc(t.corpo)}</textarea></label>
        <div class="linha-botoes"><button class="btn" type="submit">Salvar texto e gerar documento</button><button class="btn btn--sec" type="button" id="f-padrao">Voltar ao texto automático</button></div>
      </form></details>` : `<p class="descricao">${esc(t.ementa)}</p>`}</section>`;
  }

  function ligarFicha(container, d, cat, recarregar) {
    const ref = `${URL_D}/${d.id}`;
    const seguro = (fn) => async (...a) => { try { await fn(...a); } catch (e) { if (e.message !== "Mudança cancelada.") toast(e.message); } };

    container.querySelectorAll(".etapas__passo:not([disabled])").forEach((b) => b.addEventListener("click", seguro(async () => {
      await mudarEtapa(d.protocolo, b.dataset.etapa, d); await recarregar();
    })));

    $("#f-detalhes")?.addEventListener("submit", seguro(async (e) => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(e.target));
      const atual = { titulo: d.titulo || "", tipo_id: String(d.tipo_id ?? ""), orgao_id: String(d.orgao_id ?? ""), prioridade: d.prioridade, responsavel_id: String(d.responsavel_id ?? ""),
        prazo: d.prazo || "", numero_indicacao: d.numero_indicacao || "", bairro: d.bairro || "", logradouro: d.logradouro || "", descricao: d.descricao || "" };
      const mud = Object.fromEntries(Object.entries(f).filter(([k, v]) => atual[k] !== undefined && atual[k] !== v));
      if (!Object.keys(mud).length) { toast("Nada mudou."); return; }
      for (const k of ["tipo_id", "orgao_id", "responsavel_id"]) if (k in mud) mud[k] = mud[k] ? Number(mud[k]) : "";
      await post(ref, mud, "PATCH"); toast("Alterações salvas", "ok"); Painel.catalogo(true); await recarregar();
    }));

    $("#f-foto")?.addEventListener("submit", seguro(async (e) => {
      e.preventDefault();
      const b = e.target.querySelector("button"); b.disabled = true; b.textContent = "Enviando…";
      try { await Painel.enviar(`${ref}/fotos`, new FormData(e.target)); toast("Foto enviada", "ok"); await recarregar(); }
      finally { b.disabled = false; b.textContent = "Enviar foto"; }
    }));
    container.querySelectorAll("[data-remover-foto]").forEach((b) => b.addEventListener("click", seguro(async () => {
      if (!confirm("Remover esta foto?")) return;
      await api(`${ref}/fotos/${b.dataset.removerFoto}`, { method: "DELETE" }); await recarregar();
    })));

    container.querySelectorAll("[data-enc]").forEach((c) => c.addEventListener("change", seguro(async () => {
      await post(`${ref}/encaminhamentos/${c.dataset.enc}`, { feito: c.checked }, "PATCH"); await recarregar();
    })));
    container.querySelectorAll("[data-remover-enc]").forEach((b) => b.addEventListener("click", seguro(async () => {
      await api(`${ref}/encaminhamentos/${b.dataset.removerEnc}`, { method: "DELETE" }); await recarregar();
    })));
    const addEnc = async (texto) => { if (!texto.trim()) return; await post(`${ref}/encaminhamentos`, { texto }); await recarregar(); };
    $("#f-enc")?.addEventListener("submit", seguro(async (e) => { e.preventDefault(); await addEnc(e.target.elements.texto.value); }));
    container.querySelectorAll("[data-sugestao]").forEach((b) => b.addEventListener("click", seguro(() => addEnc(b.dataset.sugestao))));

    $("#f-nota")?.addEventListener("submit", seguro(async (e) => {
      e.preventDefault(); const nota = e.target.elements.nota.value.trim(); if (!nota) return;
      await post(ref, { nota }, "PATCH"); toast("Anotação registrada", "ok"); await recarregar();
    }));

    // Indicação (mesmo fluxo da versão 1.1)
    $("#f-texto")?.addEventListener("submit", seguro(async (e) => {
      e.preventDefault();
      const b = e.target.querySelector("button[type=submit]"); b.disabled = true; b.textContent = "Gerando…";
      try { await post(`${ref}/indicacao`, Object.fromEntries(new FormData(e.target))); toast("Documento gerado", "ok"); await recarregar(); }
      finally { b.disabled = false; b.textContent = "Salvar texto e gerar documento"; }
    }));
    $("#f-padrao")?.addEventListener("click", seguro(async () => {
      if (!confirm("Descartar ajustes e voltar ao texto automático?")) return;
      await post(`${ref}/indicacao`, {}); toast("Texto automático restaurado"); await recarregar();
    }));
    $("#f-ia")?.addEventListener("click", seguro(async (e) => {
      if (!confirm("Pedir uma nova redação à IA? Os ajustes feitos à mão serão descartados.")) return;
      e.target.disabled = true; e.target.textContent = "Redigindo…";
      await post(`${ref}/indicacao/ia`, {}); toast("Nova redação gerada", "ok"); await recarregar();
    }));
    $("#f-reenviar")?.addEventListener("click", seguro(async () => { const r = await post(`${ref}/reenviar`, {}); toast(`${r.reagendadas} tarefa(s) reenviada(s)`); await recarregar(); }));

    // documentos legislativos vinculados (fase 4)
    if (Painel.pode("documentos")) {
      Painel.api(`/api/painel/documentos?demanda=${d.id}`).then((r) => {
        const ul = $("#f-docs"); if (!ul || !r.itens.length) return;
        ul.insertAdjacentHTML("beforeend", r.itens.map((x) => `<li><a href="#/documentos/${x.id}">${esc(x.rotulo)}</a> · <small class="dica">${esc(x.status_nome)}</small><br><small>${esc(x.assunto)}</small></li>`).join(""));
      }).catch(() => {});
    }
    container.querySelectorAll("[data-novo-doc]").forEach((b) => b.addEventListener("click", () => {
      const orgao = cat.orgaos.find((o) => o.id === d.orgao_id);
      Painel.novoDocumento({ tipo: b.dataset.novoDoc, demandas: [d.protocolo],
        pedido: d.titulo && d.titulo.includes(d.logradouro) ? `${d.titulo}, bairro ${d.bairro}`
          : `${d.titulo || cat.categorias[d.categoria]?.nome || "Providências"} — ${d.logradouro}, bairro ${d.bairro}`,
        destinatario: orgao ? `Ao(À) responsável pelo(a) ${orgao.nome}` : "" });
    }));

    $("#f-visita")?.addEventListener("click", () => Painel.novoCompromisso({
      titulo: `Visita: ${d.titulo || cat.categorias[d.categoria]?.nome || d.protocolo}`.slice(0, 160), local: `${d.logradouro} — ${d.bairro}`,
      demanda_protocolo: d.protocolo, inicio: `${new Date(Date.now() + 864e5).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" })}T09:00`,
      responsavel_id: d.responsavel_id }, () => { toast("Visita marcada na agenda", "ok"); recarregar(); }));
    $("#f-outra")?.addEventListener("click", () => novaDemanda({ municipe: { ...d.municipe, telefone_formatado: d.municipe.telefone_formatado } }));
    $("#f-pdf")?.addEventListener("click", () => window.print());
    $("#f-zap")?.addEventListener("click", seguro(() => avisarWhatsapp(d, cat, recarregar)));
    $("#f-resumir")?.addEventListener("click", () => Painel.perguntarAssistente?.(`Resuma a demanda ${d.protocolo}`));
    $("#f-arte")?.addEventListener("click", async () => {
      const r = await Painel.dialogo({
        titulo: "Criar arte da entrega",
        html: `<fieldset class="ps-modelos"><legend>Modelo</legend>
            <label class="ps-modelo"><input type="radio" name="modelo" value="" checked><span>Automático (Indicação atendida se a demanda virou Indicação; senão Solicitação atendida)</span></label>
            <label class="ps-modelo"><input type="radio" name="modelo" value="indicacao_atendida"><span>Story: Indicação atendida</span></label>
            <label class="ps-modelo"><input type="radio" name="modelo" value="solicitacao_atendida"><span>Story: Solicitação atendida</span></label>
            <label class="ps-modelo"><input type="radio" name="modelo" value="antes_depois"><span>Feed: Antes e depois</span></label>
            <label class="ps-modelo"><input type="radio" name="modelo" value="acao"><span>Feed: Ação / entrega</span></label></fieldset>
          <p class="dica">Vai só o serviço, a rua (sem número) e o bairro, nunca o nome de quem pediu.</p>`,
        botoes: [{ valor: "cancelar", texto: "Cancelar", classe: "btn--sec", submit: false }, { valor: "ok", texto: "Criar" }],
      });
      if (r.valor !== "ok") return;
      const modelo = new FormData(r.form).get("modelo") || undefined;
      try { const a = await Painel.post("/api/painel/posts/da-demanda", { demanda: d.id, modelo }); location.hash = "#/posts/" + a.id; }
      catch (e) { Painel.toast(e.message); }
    });
    $("#f-sugerir")?.addEventListener("click", () => Painel.perguntarAssistente?.(`Sugira uma resposta ao cidadão para a demanda ${d.protocolo}`));
  }

  /** Escolhe o modelo, mostra a prévia (editável) e abre o wa.me. A janela é aberta no clique, para o navegador não bloquear. */
  async function avisarWhatsapp(d, cat, recarregar) {
    const modelos = cat.modelos_mensagem || {};
    const inicial = modelos[d.etapa] ? d.etapa : Object.keys(modelos)[0];
    const previa = async (modelo) => (await api(`${URL_D}/${d.id}/mensagem?modelo=${encodeURIComponent(modelo)}`)).texto;
    const texto0 = await previa(inicial);
    await Painel.dialogo({
      titulo: `Avisar ${d.municipe?.nome || d.nome} pelo WhatsApp`,
      html: `<div class="form"><label>Modelo<select name="modelo">${Object.entries(modelos).map(([k, n]) => `<option value="${esc(k)}" ${k === inicial ? "selected" : ""}>${esc(n)}</option>`).join("")}</select></label>
        <label>Mensagem (pode ajustar antes de enviar)<textarea name="texto" rows="8" maxlength="2000">${esc(texto0)}</textarea></label>
        <p class="dica">Abre o WhatsApp com a mensagem pronta para ${esc(d.whatsapp_formatado)}. O envio fica registrado no histórico.</p></div>`,
      botoes: [{ valor: "cancelar", texto: "Cancelar", classe: "btn--sec", submit: false }, { valor: "enviar", texto: "Abrir WhatsApp", classe: "btn--verde" }],
      aoAbrir(dlg) {
        const form = dlg.querySelector("form");
        form.elements.modelo.addEventListener("change", async () => { form.elements.texto.value = await previa(form.elements.modelo.value).catch(() => form.elements.texto.value); });
        form.addEventListener("submit", async (e) => {
          if (e.submitter?.value !== "enviar") return;
          e.preventDefault();
          const janela = window.open("about:blank", "_blank");
          try {
            const r = await post(`${URL_D}/${d.id}/mensagem`, { modelo: form.elements.modelo.value, texto: form.elements.texto.value });
            if (janela) { janela.opener = null; janela.location.href = r.url; } else location.href = r.url;
            dlg.close("ok"); toast("Mensagem registrada no histórico", "ok"); recarregar();
          } catch (err) { janela?.close(); mostrarErro(form, err.message); }
        });
      },
    });
  }

  /* =============================== Tipos e órgãos =============================== */
  function telaConfig(container) {
    const podeEditar = Painel.pode("mandato", "editar");
    const carregar = async () => {
      const cat = await Painel.catalogo(true);
      const nomeOrgao = (id) => cat.orgaos.find((o) => o.id === id)?.nome || "—";
      container.innerHTML = `<nav class="migalhas"><a href="#/demandas">Demandas</a> › <span>Tipos e órgãos</span></nav>
        <h1 class="titulo-pagina">Tipos de demanda e órgãos</h1>
        ${podeEditar ? "" : '<p class="aviso">Só quem edita os Dados do mandato pode alterar estes cadastros.</p>'}
        <div class="grade">
          <section class="cartao cartao--largo"><header class="cartao__topo"><h2>Tipos de demanda</h2><span class="dica">O tipo define a categoria da Indicação e sugere o órgão</span></header>
            <div class="tabela-rolagem"><table class="lista"><thead><tr><th>Tipo</th><th>Categoria</th><th>Órgão sugerido</th><th>Situação</th>${podeEditar ? "<th></th>" : ""}</tr></thead><tbody>
            ${cat.tipos.map((x) => `<tr class="${x.ativo ? "" : "inativo"}"><td>${esc(x.nome)}</td><td>${esc(cat.categorias[x.categoria]?.nome || x.categoria)}</td><td>${esc(nomeOrgao(x.orgao_id))}</td><td>${x.ativo ? "Ativo" : "Desativado"}</td>
              ${podeEditar ? `<td><button type="button" class="link" data-tipo="${x.id}">editar</button></td>` : ""}</tr>`).join("")}</tbody></table></div>
            ${podeEditar ? '<div class="linha-botoes"><button type="button" class="btn btn--sec" data-tipo="novo">Novo tipo</button></div>' : ""}</section>
          <section class="cartao cartao--largo"><header class="cartao__topo"><h2>Órgãos</h2><span class="dica">Para onde as demandas são encaminhadas</span></header>
            <div class="tabela-rolagem"><table class="lista"><thead><tr><th>Órgão</th><th>Sigla</th><th>Situação</th>${podeEditar ? "<th></th>" : ""}</tr></thead><tbody>
            ${cat.orgaos.map((o) => `<tr class="${o.ativo ? "" : "inativo"}"><td>${esc(o.nome)}</td><td>${esc(o.sigla || "")}</td><td>${o.ativo ? "Ativo" : "Desativado"}</td>
              ${podeEditar ? `<td><button type="button" class="link" data-orgao="${o.id}">editar</button></td>` : ""}</tr>`).join("")}</tbody></table></div>
            ${podeEditar ? '<div class="linha-botoes"><button type="button" class="btn btn--sec" data-orgao="novo">Novo órgão</button></div>' : ""}</section>
        </div>`;
      container.querySelectorAll("[data-tipo]").forEach((b) => b.addEventListener("click", () => editarTipo(cat, b.dataset.tipo === "novo" ? null : cat.tipos.find((x) => String(x.id) === b.dataset.tipo)).then((ok) => ok && carregar())));
      container.querySelectorAll("[data-orgao]").forEach((b) => b.addEventListener("click", () => editarOrgao(b.dataset.orgao === "novo" ? null : cat.orgaos.find((x) => String(x.id) === b.dataset.orgao)).then((ok) => ok && carregar())));
    };
    carregar().catch((e) => toast(e.message));
  }

  function formDialogo(titulo, html, salvar) {
    return new Promise((fim) => Painel.dialogo({
      titulo, html: `<div class="form">${html}</div>`,
      botoes: [{ valor: "cancelar", texto: "Cancelar", classe: "btn--sec", submit: false }, { valor: "ok", texto: "Salvar" }],
      aoAbrir(dlg) {
        const form = dlg.querySelector("form");
        dlg.addEventListener("close", () => fim(dlg.returnValue === "ok"));
        form.addEventListener("submit", async (e) => {
          if (e.submitter?.value !== "ok") return;
          e.preventDefault();
          try { await salvar(Object.fromEntries(new FormData(form)), form); dlg.close("ok"); toast("Salvo", "ok"); }
          catch (err) { mostrarErro(form, err.message); }
        });
      },
    }));
  }
  const editarTipo = (cat, x) => formDialogo(x ? "Editar tipo" : "Novo tipo", `
    <label>Nome<input name="nome" required minlength="3" maxlength="60" value="${esc(x?.nome || "")}"></label>
    <label>Categoria (usada na Indicação)<select name="categoria">${opcoes(listaDe(cat.categorias), x?.categoria || "outros")}</select></label>
    <label>Órgão sugerido<select name="orgao_id">${opcoes(cat.orgaos.filter((o) => o.ativo), x?.orgao_id, "Nenhum")}</select></label>
    ${x ? `<label class="inline"><input type="checkbox" name="ativo" ${x.ativo ? "checked" : ""}> Ativo (aparece ao registrar demandas)</label>` : ""}`,
    (f) => (x ? post(`/api/painel/tipos/${x.id}`, { nome: f.nome, categoria: f.categoria, orgao_id: f.orgao_id ? Number(f.orgao_id) : null, ativo: !!f.ativo }, "PATCH")
      : post("/api/painel/tipos", { nome: f.nome, categoria: f.categoria, orgao_id: f.orgao_id ? Number(f.orgao_id) : null })));
  const editarOrgao = (x) => formDialogo(x ? "Editar órgão" : "Novo órgão", `
    <label>Nome<input name="nome" required minlength="3" maxlength="100" value="${esc(x?.nome || "")}"></label>
    <label>Sigla<input name="sigla" maxlength="30" value="${esc(x?.sigla || "")}"></label>
    ${x ? `<label class="inline"><input type="checkbox" name="ativo" ${x.ativo ? "checked" : ""}> Ativo</label>` : ""}`,
    (f) => (x ? post(`/api/painel/orgaos/${x.id}`, { nome: f.nome, sigla: f.sigla, ativo: !!f.ativo }, "PATCH") : post("/api/painel/orgaos", { nome: f.nome, sigla: f.sigla })));

  Painel.modulos.demandas = { render };
})();
