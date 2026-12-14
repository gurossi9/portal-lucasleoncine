/* Módulo Munícipes (fase 2): lista com aniversariantes e etiquetas, ficha, cadastro, anonimização (LGPD),
   exportação CSV e importação de planilhas (.xlsx/.csv) sem duplicados.
   Rotas: #/municipes · #/municipes/123 · #/municipes/importar */
(function () {
  "use strict";
  const { $, esc, fmt, dataBR, debounce } = Painel;
  const api = Painel.api, post = Painel.post, toast = Painel.toast;
  const URL_M = "/api/painel/municipes";
  const dataCurta = (iso) => Painel.dataCurta(iso);
  const idade = (n) => { if (!n) return ""; const h = new Date(), d = new Date(n + "T12:00:00"); let a = h.getFullYear() - d.getFullYear(); if (h < new Date(h.getFullYear(), d.getMonth(), d.getDate())) a--; return a >= 0 && a < 130 ? `${a} anos` : ""; };
  const telefone = (t) => String(t || "").replace(/^55(\d{2})(\d{4,5})(\d{4})$/, "($1) $2-$3");
  const etiquetasHtml = (l) => (l || []).map((e) => `<span class="etiqueta">${esc(e)}</span>`).join(" ");
  const seloEtapa = (d) => `<span class="selo selo--e-${esc(d.etapa)}">${esc(d.etapa_nome)}</span>`;

  function render(container, ctx) {
    const p = ctx.params[0];
    if (p === "importar") return telaImportar(container);
    if (p && /^\d+$/.test(p)) return telaFicha(container, Number(p));
    return telaLista(container, ctx);
  }

  /* =============================== Lista =============================== */
  function telaLista(container, ctx) {
    const est = { pagina: 1, limite: 50, vivo: true };
    container.innerHTML = `<h1 class="titulo-pagina">${esc(ctx.nome)}</h1>
      <section class="kpis kpis--4" id="m-cont"></section>
      <section class="filtros" aria-label="Filtros de munícipes">
        <label class="filtros__busca">Buscar<input type="search" id="mf-busca" placeholder="Nome, telefone, e-mail, rua, etiqueta…"></label>
        <label>Bairro<select id="mf-bairro"><option value="">Todos</option></select></label>
        <label>Etiqueta<select id="mf-etiqueta"><option value="">Todas</option></select></label>
        <label>Aniversário<select id="mf-aniversario"><option value="">Qualquer data</option><option value="dia">Hoje</option><option value="semana">Próximos 7 dias</option><option value="mes">Este mês</option></select></label>
        <label>Ordem<select id="mf-ordem"><option value="nome">Nome (A–Z)</option><option value="recentes">Cadastrados por último</option><option value="aniversario">Data de aniversário</option><option value="demandas">Mais demandas</option></select></label>
        <div class="filtros__atalhos"><button type="button" id="mf-limpar" class="link">Limpar filtros</button></div>
      </section>
      <section class="cartao cartao--largo"><header class="cartao__topo"><h2>Cadastro</h2><span class="dica" id="m-total"></span></header>
        <div class="tabela-rolagem"><table class="lista"><thead><tr><th>Nome</th><th>Telefone</th><th>Bairro</th><th>Etiquetas</th><th>Demandas</th><th>Aniversário</th></tr></thead><tbody id="m-linhas"></tbody></table></div>
        <div class="paginacao"><button type="button" id="m-ant">‹ Anterior</button><span id="m-pag"></span><button type="button" id="m-prox">Próxima ›</button></div></section>`;
    $("#topo-acoes").innerHTML = (Painel.pode("municipes", "exportar") ? '<a class="btn btn--sec" href="#" id="m-csv">Exportar CSV</a>' : "") +
      (Painel.pode("municipes", "criar") ? '<a class="btn btn--sec" href="#/municipes/importar">Importar planilha</a><button class="btn" type="button" id="m-novo">Novo munícipe</button>' : "");

    const filtros = () => { const p = new URLSearchParams(); ["busca", "bairro", "etiqueta", "aniversario", "ordem"].forEach((c) => { const v = $("#mf-" + c).value.trim(); if (v) p.set(c, v); }); return p; };
    const carregar = async () => {
      const p = filtros(); p.set("pagina", est.pagina); p.set("limite", est.limite);
      const r = await api(URL_M + "?" + p);
      if (!est.vivo) return;
      $("#m-total").textContent = `${fmt.format(r.total)} pessoa(s)`;
      $("#m-linhas").innerHTML = r.linhas.length ? r.linhas.map((m) => `<tr data-id="${m.id}" tabindex="0">
        <td data-label="Nome"><strong>${esc(m.nome)}</strong>${m.demo ? ' <span class="selo selo--demo">exemplo</span>' : ""}</td>
        <td data-label="Telefone">${esc(m.telefone_formatado || "—")}</td><td data-label="Bairro">${esc(m.bairro || "—")}</td>
        <td data-label="Etiquetas">${etiquetasHtml(m.etiquetas) || "—"}</td>
        <td data-label="Demandas">${m.total_demandas ? `${m.total_demandas}${m.abertas ? ` <small class="dica">(${m.abertas} em aberto)</small>` : ""}` : "—"}</td>
        <td data-label="Aniversário">${m.nascimento ? dataCurta(m.nascimento).slice(0, 5) : "—"}</td></tr>`).join("")
        : '<tr><td colspan="6" class="vazio">Ninguém encontrado.</td></tr>';
      document.querySelectorAll("#m-linhas tr[data-id]").forEach((tr) => { const ir = () => (location.hash = "#/municipes/" + tr.dataset.id); tr.addEventListener("click", ir); tr.addEventListener("keydown", (e) => e.key === "Enter" && ir()); });
      const pags = Math.max(1, Math.ceil(r.total / est.limite));
      $("#m-pag").textContent = `Página ${est.pagina} de ${pags}`; $("#m-ant").disabled = est.pagina <= 1; $("#m-prox").disabled = est.pagina >= pags;
    };
    const contadores = async () => {
      const c = await api(URL_M + "/contadores");
      const aniv = (id, t, n) => `<button type="button" class="kpi kpi--botao" data-aniv="${id}"><small>${t}</small><strong>${fmt.format(n)}</strong><span>aniversariante(s)</span></button>`;
      $("#m-cont").innerHTML = `<div class="kpi"><small>Munícipes</small><strong>${fmt.format(c.total)}</strong><span>${fmt.format(c.novos_30_dias)} novo(s) em 30 dias</span></div>` +
        aniv("dia", "Hoje", c.aniversariantes.dia) + aniv("semana", "Próximos 7 dias", c.aniversariantes.semana) + aniv("mes", "Este mês", c.aniversariantes.mes);
      document.querySelectorAll("[data-aniv]").forEach((b) => b.addEventListener("click", () => { $("#mf-aniversario").value = b.dataset.aniv; $("#mf-ordem").value = "aniversario"; est.pagina = 1; carregar(); }));
      if ($("#mf-bairro").options.length === 1) c.bairros.forEach((b) => $("#mf-bairro").add(new Option(b, b)));
      if ($("#mf-etiqueta").options.length === 1) c.etiquetas.forEach((e) => $("#mf-etiqueta").add(new Option(`${e.e} (${e.n})`, e.e)));
    };
    ["busca", "bairro", "etiqueta", "aniversario", "ordem"].forEach((c) => $("#mf-" + c).addEventListener(c === "busca" ? "input" : "change", debounce(() => { est.pagina = 1; carregar().catch((e) => toast(e.message)); }, c === "busca" ? 300 : 0)));
    $("#mf-limpar").addEventListener("click", () => { ["busca", "bairro", "etiqueta", "aniversario"].forEach((c) => ($("#mf-" + c).value = "")); $("#mf-ordem").value = "nome"; est.pagina = 1; carregar(); });
    $("#m-ant").addEventListener("click", () => { est.pagina--; carregar(); });
    $("#m-prox").addEventListener("click", () => { est.pagina++; carregar(); });
    $("#m-csv")?.addEventListener("click", (e) => { e.preventDefault(); location.href = URL_M + ".csv?" + filtros(); });
    $("#m-novo")?.addEventListener("click", () => editarMunicipe(null).then((m) => m && (location.hash = "#/municipes/" + m.id)));
    Promise.all([contadores(), carregar()]).catch((e) => toast(e.message));
    return () => { est.vivo = false; };
  }

  /* =============================== Cadastro / edição =============================== */
  function camposHtml(m = {}) {
    return `<div class="form form--grade">
      <label class="span-2">Nome completo<input name="nome" required minlength="3" maxlength="120" value="${esc(m.nome || "")}"></label>
      <label>Telefone / WhatsApp<input name="telefone" inputmode="tel" maxlength="20" value="${esc(m.telefone_formatado || "")}" placeholder="(19) 9…"></label>
      <label>E-mail<input name="email" type="email" maxlength="120" value="${esc(m.email || "")}"></label>
      <label>Data de nascimento<input name="nascimento" type="date" value="${esc(m.nascimento || "")}"></label>
      <label>Bairro<input name="bairro" maxlength="80" value="${esc(m.bairro || "")}"></label>
      <label class="span-2">Endereço<input name="endereco" maxlength="200" value="${esc(m.endereco || "")}"></label>
      <label class="span-2">Etiquetas (separe por vírgula)<input name="etiquetas" maxlength="400" value="${esc((m.etiquetas || []).join(", "))}" placeholder="ex.: liderança, saúde, idoso"></label>
      <label class="span-2">Observações<textarea name="observacoes" rows="3" maxlength="2000">${esc(m.observacoes || "")}</textarea></label>
    </div>`;
  }

  /** Cria (m = null) ou edita. Trata o 409 de duplicado oferecendo abrir o cadastro existente ou gravar assim mesmo. */
  function editarMunicipe(m) {
    return new Promise((fim) => Painel.dialogo({
      titulo: m ? `Editar ${m.nome}` : "Novo munícipe", html: camposHtml(m || {}),
      botoes: [{ valor: "cancelar", texto: "Cancelar", classe: "btn--sec", submit: false }, { valor: "ok", texto: "Salvar" }],
      aoAbrir(dlg) {
        const form = dlg.querySelector("form");
        let forcar = false;
        dlg.addEventListener("close", () => fim(null));
        form.addEventListener("submit", async (e) => {
          if (e.submitter && e.submitter.value !== "ok") return;
          e.preventDefault();
          const f = Object.fromEntries(new FormData(form));
          f.etiquetas = f.etiquetas.split(",").map((x) => x.trim()).filter(Boolean);
          try {
            const r = m ? await post(`${URL_M}/${m.id}`, f, "PATCH") : await post(URL_M, { ...f, forcar });
            fim(r); dlg.close("ok"); toast("Cadastro salvo", "ok");
          } catch (err) {
            let caixa = form.querySelector(".form__erro");
            if (!caixa) { caixa = document.createElement("div"); caixa.className = "form__erro"; caixa.setAttribute("role", "alert"); form.querySelector(".dialogo__corpo").prepend(caixa); }
            caixa.innerHTML = esc(err.message) + (err.status === 409 && err.corpo?.existente
              ? `<div class="linha-botoes"><a class="btn btn--sec" href="#/municipes/${err.corpo.existente.id}">Abrir o cadastro existente</a>${m ? "" : '<button type="button" class="btn btn--sec" data-fica id="m-forcar">É outra pessoa: cadastrar</button>'}</div>` : "");
            caixa.querySelector("a")?.addEventListener("click", () => dlg.close("cancelar"));
            caixa.querySelector("#m-forcar")?.addEventListener("click", () => { forcar = true; form.requestSubmit(form.querySelector('button[value="ok"]')); });
          }
        });
      },
    }));
  }

  /* =============================== Ficha =============================== */
  function telaFicha(container, id) {
    let vivo = true;
    const carregar = async () => {
      const m = await api(`${URL_M}/${id}`);
      if (!vivo) return;
      document.title = `${m.nome} | Munícipes`;
      const podeEditar = Painel.pode("municipes", "editar") && !m.anonimizado, podeExcluir = Painel.pode("municipes", "excluir") && !m.anonimizado;
      $("#topo-acoes").innerHTML = (m.whatsapp ? `<a class="btn btn--verde" href="https://wa.me/${esc(m.telefone)}" target="_blank" rel="noopener">WhatsApp</a>` : "") +
        (podeEditar ? '<button class="btn btn--sec" type="button" id="mf-editar">Editar</button>' : "") +
        (Painel.pode("demandas", "criar") && !m.anonimizado ? '<button class="btn" type="button" id="mf-demanda">Nova demanda</button>' : "");
      container.innerHTML = `<nav class="migalhas"><a href="#/municipes">Munícipes</a> › <span>${esc(m.nome)}</span></nav>
        <h1 class="titulo-pagina">${esc(m.nome)} ${m.demo ? '<span class="selo selo--demo">exemplo</span>' : ""}</h1>
        ${m.anonimizado ? '<p class="aviso">Dados pessoais apagados a pedido do titular (LGPD). As demandas continuam na estatística, sem identificação.</p>' : ""}
        <div class="ficha">
          <div class="ficha__principal">
            <section class="cartao"><header class="cartao__topo"><h2>Dados</h2><span class="dica">cadastrado em ${dataBR(m.criado_em)} · ${esc(m.origem_nome || "")}</span></header>
              <dl class="dados">
                <dt>Telefone</dt><dd>${esc(m.telefone_formatado || "—")}${m.telefone && !m.whatsapp ? ' <small class="dica">(fixo)</small>' : ""}</dd>
                <dt>E-mail</dt><dd>${esc(m.email || "—")}</dd>
                <dt>Nascimento</dt><dd>${m.nascimento ? `${dataCurta(m.nascimento)} <small class="dica">${idade(m.nascimento)}</small>` : "—"}</dd>
                <dt>Endereço</dt><dd>${esc([m.endereco, m.bairro].filter(Boolean).join(" — ") || "—")}</dd>
                <dt>Etiquetas</dt><dd>${etiquetasHtml(m.etiquetas) || "—"}</dd>
                ${m.observacoes ? `<dt>Observações</dt><dd class="pre">${esc(m.observacoes)}</dd>` : ""}
              </dl></section>
            <section class="cartao"><header class="cartao__topo"><h2>Demandas</h2><span class="dica">${m.total_demandas} no total · ${m.abertas} em aberto</span></header>
              <ul class="mini-lista">${m.demandas.map((d) => `<li><a href="#/demandas/${esc(d.protocolo)}"><span class="protocolo">${esc(d.protocolo)}</span> ${esc(d.titulo || d.tipo || "")}</a> ${seloEtapa(d)} <small class="dica">${dataBR(d.criado_em)}</small></li>`).join("") || '<li class="vazio">Nenhuma demanda ainda.</li>'}</ul></section>
          </div>
          <aside class="ficha__lado">
            ${Painel.pode("liderancas") && !m.anonimizado ? `<section class="cartao"><header class="cartao__topo"><h2>Lideranças</h2></header>
              <dl class="dados dados--compacto"><dt>Trazido(a) por</dt><dd>${m.indicado_por ? `<a href="#/mapa/liderancas/${m.indicado_por.id}">${esc(m.indicado_por.nome)}</a>` : "—"}
                ${podeEditar ? ' <button type="button" class="link" id="mf-indicado">alterar</button>' : ""}</dd></dl>
              ${m.lideranca_id ? `<p><a class="btn btn--sec" href="#/mapa/liderancas/${m.lideranca_id}">É liderança: ver ficha</a></p>`
                : Painel.pode("liderancas", "criar") ? '<p><button class="btn btn--sec" type="button" id="mf-lideranca">Cadastrar como liderança</button></p>' : ""}</section>` : ""}
            ${Painel.pode("planner") && !m.anonimizado ? '<section class="cartao" id="mf-planner" hidden><header class="cartao__topo"><h2>Citado no Planner</h2></header><ul class="mini-lista"></ul></section>' : ""}
            <section class="cartao"><header class="cartao__topo"><h2>Privacidade (LGPD)</h2></header>
              <p class="dica">A pedido do titular, os dados pessoais podem ser apagados. As demandas ficam, sem nome nem contato, para a estatística do mandato. Não dá para desfazer.</p>
              ${podeExcluir ? '<button class="btn btn--sec btn--perigo" type="button" id="mf-anonimizar">Apagar dados pessoais</button>' : ""}</section>
          </aside>
        </div>`;
      if ($("#mf-planner")) api(`/api/painel/planner/citacoes?tipo=municipe&id=${m.id}`).then(({ itens }) => {
        const c = $("#mf-planner");
        if (!c || !itens.length) return;
        c.querySelector("ul").innerHTML = itens.map((x) => `<li><a href="#/planner/${x.id}">${esc(x.titulo)}</a> <small class="dica">${dataBR(x.citado_em)}</small></li>`).join("");
        c.hidden = false;
      }).catch(() => {});
      $("#mf-editar")?.addEventListener("click", () => editarMunicipe(m).then((r) => r && carregar()));
      $("#mf-demanda")?.addEventListener("click", () => Painel.novaDemanda({ municipe: m }));
      $("#mf-lideranca")?.addEventListener("click", async () => {
        try { const l = await post("/api/painel/liderancas", { municipe_id: m.id }); toast("Liderança cadastrada", "ok"); location.hash = "#/mapa/liderancas/" + l.id; } catch (e) { toast(e.message); }
      });
      $("#mf-indicado")?.addEventListener("click", async () => {
        const { itens } = await api("/api/painel/liderancas");
        const r = await Painel.dialogo({ titulo: "Quem trouxe ao gabinete?", html: `<div class="form"><label>Liderança<select name="lid"><option value="">Ninguém (sem indicação)</option>
            ${itens.filter((l) => l.municipe_id !== m.id).map((l) => `<option value="${l.id}" ${m.indicado_por?.id === l.id ? "selected" : ""}>${esc(l.nome)}${l.bairro ? " — " + esc(l.bairro) : ""}</option>`).join("")}</select></label></div>`,
          botoes: [{ valor: "cancelar", texto: "Cancelar", classe: "btn--sec", submit: false }, { valor: "ok", texto: "Salvar" }] });
        if (r.valor !== "ok") return;
        try { await post(`${URL_M}/${m.id}`, { indicado_por_lideranca_id: Number(new FormData(r.form).get("lid")) || null }, "PATCH"); toast("Indicação salva", "ok"); carregar(); } catch (e) { toast(e.message); }
      });
      $("#mf-anonimizar")?.addEventListener("click", async () => {
        const r = await Painel.dialogo({ titulo: "Apagar dados pessoais", html: `<div class="form"><p>Isso apaga nome, telefone, e-mail, endereço, nascimento, etiquetas e observações de <strong>${esc(m.nome)}</strong>, também nas demandas dele(a).</p>
          <label>Para confirmar, digite APAGAR<input name="confirma" autocomplete="off"></label></div>`,
          botoes: [{ valor: "cancelar", texto: "Cancelar", classe: "btn--sec", submit: false }, { valor: "ok", texto: "Apagar dados", classe: "btn--perigo" }] });
        if (r.valor !== "ok") return;
        if (new FormData(r.form).get("confirma").trim().toUpperCase() !== "APAGAR") { toast("Confirmação não conferiu; nada foi apagado."); return; }
        try { await post(`${URL_M}/${m.id}/anonimizar`, {}); toast("Dados pessoais apagados", "ok"); carregar(); } catch (e) { toast(e.message); }
      });
    };
    carregar().catch((e) => { container.innerHTML = `<section class="cartao vazio-grande"><h1>Munícipe não encontrado</h1><p>${esc(e.message)}</p><a class="btn btn--sec" href="#/municipes">Voltar</a></section>`; });
    return () => { vivo = false; };
  }

  /* =============================== Importação =============================== */
  function telaImportar(container) {
    if (!Painel.pode("municipes", "criar")) { container.innerHTML = '<p class="aviso">Seu perfil não pode importar munícipes.</p>'; return; }
    let analise = null;
    const passos = ["Arquivo", "Colunas", "Prévia", "Resultado"];
    const cabecalho = (n) => `<nav class="migalhas"><a href="#/municipes">Munícipes</a> › <span>Importar planilha</span></nav>
      <h1 class="titulo-pagina">Importar planilha de munícipes</h1>
      <ol class="passos">${passos.map((p, i) => `<li class="${i === n ? "atual" : i < n ? "feito" : ""}" ${i === n ? 'aria-current="step"' : ""}>${i + 1}. ${p}</li>`).join("")}</ol>`;

    const passo1 = () => {
      container.innerHTML = cabecalho(0) + `<section class="cartao"><form class="form" id="imp-arquivo">
        <p>Envie uma planilha do Excel (<strong>.xlsx</strong>) ou um arquivo <strong>.csv</strong>. A primeira linha precisa ter os títulos das colunas (Nome, Telefone, Bairro…).</p>
        <label>Arquivo<input type="file" name="arquivo" accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" required></label>
        <p class="dica">Ninguém é gravado antes da sua confirmação. Pessoas que já estão no cadastro (mesmo telefone, ou mesmo nome e nascimento) não são duplicadas.</p>
        <div class="linha-botoes"><button class="btn" type="submit">Ler planilha</button></div></form></section>`;
      $("#imp-arquivo").addEventListener("submit", async (e) => {
        e.preventDefault(); const b = e.target.querySelector("button"); b.disabled = true; b.textContent = "Lendo…";
        try { analise = await Painel.enviar(URL_M + "/importar/analisar", new FormData(e.target)); passo2(); }
        catch (err) { toast(err.message); b.disabled = false; b.textContent = "Ler planilha"; }
      });
    };

    const mapaAtual = () => Object.fromEntries([...container.querySelectorAll("[data-campo]")].filter((s) => s.value !== "").map((s) => [s.dataset.campo, Number(s.value)]));

    const passo2 = () => {
      const a = analise;
      container.innerHTML = cabecalho(1) + `<section class="cartao"><header class="cartao__topo"><h2>${esc(a.arquivo)}</h2><span class="dica">${fmt.format(a.total)} linha(s)</span></header>
        <p>Diga qual coluna da planilha corresponde a cada informação. Sugerimos pelo título; confira.</p>
        <div class="form form--grade">${Object.entries(a.campos).map(([k, c]) => `<label>${esc(c.nome)}${c.obrigatorio ? " *" : ""}<select data-campo="${k}">
          <option value="">— não importar —</option>${a.colunas.map((col, i) => `<option value="${i}" ${a.sugestao[k] === i ? "selected" : ""}>${esc(col)}</option>`).join("")}</select></label>`).join("")}
          <label>Etiqueta para todos desta planilha<input id="imp-etiqueta" maxlength="30" placeholder="ex.: reunião bairro X"></label></div>
        <h3 class="sub">Primeiras linhas</h3>
        <div class="tabela-rolagem"><table class="lista lista--compacta"><thead><tr>${a.colunas.map((c) => `<th>${esc(c)}</th>`).join("")}</tr></thead>
          <tbody>${a.amostra.map((l) => `<tr>${l.map((v) => `<td>${esc(v)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>
        <div class="linha-botoes"><button class="btn btn--sec" type="button" id="imp-voltar">Trocar arquivo</button><button class="btn" type="button" id="imp-previa">Ver prévia</button></div></section>`;
      $("#imp-voltar").addEventListener("click", passo1);
      $("#imp-previa").addEventListener("click", async () => {
        const mapa = mapaAtual();
        if (mapa.nome === undefined) { toast("Escolha a coluna do Nome."); return; }
        try { passo3(mapa, $("#imp-etiqueta").value, await post(URL_M + "/importar/previa", { token: a.token, mapa, etiqueta: $("#imp-etiqueta").value })); }
        catch (err) { toast(err.message); if (err.status === 410) passo1(); }
      });
    };

    const NOME_SIT = { novo: "Novo", duplicado: "Já cadastrado", repetido: "Repetido na planilha", invalido: "Com erro" };
    const passo3 = (mapa, etiqueta, p) => {
      container.innerHTML = cabecalho(2) + `<section class="cartao">
        <div class="kpis kpis--4"><div class="kpi"><small>Novos</small><strong>${fmt.format(p.novos)}</strong><span>serão cadastrados</span></div>
          <div class="kpi"><small>Já cadastrados</small><strong>${fmt.format(p.duplicados)}</strong><span>mesmo telefone ou nome + nascimento</span></div>
          <div class="kpi"><small>Repetidos</small><strong>${fmt.format(p.repetidos)}</strong><span>aparecem 2× na planilha</span></div>
          <div class="kpi"><small>Com erro</small><strong>${fmt.format(p.invalidos)}</strong><span>não serão importados</span></div></div>
        ${p.duplicados ? `<fieldset class="form"><legend>O que fazer com quem já está no cadastro?</legend>
          <label class="inline"><input type="radio" name="dup" value="mesclar" checked> Completar o cadastro existente com o que faltar (não apaga nada)</label>
          <label class="inline"><input type="radio" name="dup" value="ignorar"> Ignorar essas linhas</label></fieldset>` : ""}
        <div class="tabela-rolagem"><table class="lista lista--compacta"><thead><tr><th>Linha</th><th>Situação</th><th>Nome</th><th>Telefone</th><th>Nascimento</th><th>Bairro</th><th>Observação</th></tr></thead>
          <tbody>${p.itens.map((i) => `<tr class="imp--${i.situacao}"><td>${i.linha}</td><td><span class="selo selo--imp-${i.situacao}">${NOME_SIT[i.situacao]}</span></td>
            <td>${esc(i.nome || "")}</td><td>${esc(telefone(i.telefone))}</td><td>${esc(i.nascimento ? dataCurta(i.nascimento) : "")}</td><td>${esc(i.bairro || "")}</td>
            <td><small>${esc([i.motivo, i.existente ? "cadastro: " + i.existente.nome : "", ...(i.problemas || [])].filter(Boolean).join(" · "))}</small></td></tr>`).join("")}</tbody></table></div>
        ${p.total > p.itens.length ? `<p class="dica">Mostrando ${p.itens.length} de ${fmt.format(p.total)} linhas.</p>` : ""}
        <div class="linha-botoes"><button class="btn btn--sec" type="button" id="imp-voltar">Voltar às colunas</button>
          <button class="btn" type="button" id="imp-ok" ${p.novos + p.duplicados ? "" : "disabled"}>Importar ${fmt.format(p.novos)} novo(s)${p.duplicados ? " e tratar já cadastrados" : ""}</button></div></section>`;
      $("#imp-voltar").addEventListener("click", passo2);
      $("#imp-ok").addEventListener("click", async (e) => {
        e.target.disabled = true; e.target.textContent = "Importando…";
        const dup = container.querySelector("input[name=dup]:checked")?.value || "ignorar";
        try { passo4(await post(URL_M + "/importar/confirmar", { token: analise.token, mapa, etiqueta, duplicados: dup })); }
        catch (err) { toast(err.message); if (err.status === 410) passo1(); else { e.target.disabled = false; e.target.textContent = "Importar"; } }
      });
    };

    const passo4 = (r) => {
      container.innerHTML = cabecalho(3) + `<section class="cartao"><p class="aviso aviso--ok">Importação concluída: <strong>${esc(r.arquivo)}</strong>.</p>
        <div class="kpis kpis--4"><div class="kpi"><small>Cadastrados</small><strong>${fmt.format(r.criados)}</strong></div>
          <div class="kpi"><small>Completados</small><strong>${fmt.format(r.mesclados)}</strong></div>
          <div class="kpi"><small>Ignorados</small><strong>${fmt.format(r.ignorados + r.repetidos)}</strong><span>já cadastrados ou repetidos</span></div>
          <div class="kpi"><small>Com erro</small><strong>${fmt.format(r.invalidos)}</strong></div></div>
        ${r.linhas_com_erro.length ? `<h3 class="sub">Linhas com erro</h3><ul class="mini-lista">${r.linhas_com_erro.map((l) => `<li>Linha ${l.linha}: ${esc(l.motivo)}</li>`).join("")}</ul>` : ""}
        <div class="linha-botoes"><a class="btn" href="#/municipes">Ver o cadastro</a><button class="btn btn--sec" type="button" id="imp-outra">Importar outra planilha</button></div></section>`;
      $("#imp-outra").addEventListener("click", passo1);
    };
    passo1();
  }

  Painel.modulos.municipes = { render };
})();
