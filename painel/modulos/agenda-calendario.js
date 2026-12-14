/* Calendário da Agenda (fase 5): visões mês, semana e lista; legenda Vereador / Equipe / Prazo / Planner;
   arrastar para mudar a data (compromissos e prazos de demandas); filtros por pessoa e com/sem prazos;
   cartão do Google Agenda (conectar, sincronizar, desconectar). Usado por modulos/agenda.js. */
(function () {
  "use strict";
  const { $, esc } = Painel;
  const api = Painel.api, post = Painel.post, toast = Painel.toast;
  const URL_A = "/api/painel/agenda";
  const LEGENDA = { vereador: "Vereador", equipe: "Equipe", prazo: "Prazo", planner: "Planner" };
  const SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
  const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

  /* datas em texto AAAA-MM-DD, sempre ao meio-dia UTC para não cair em outro dia */
  const d2s = (d) => d.toISOString().slice(0, 10);
  const s2d = (s) => new Date(`${s}T12:00:00Z`);
  const soma = (s, n) => d2s(new Date(s2d(s).getTime() + n * 864e5));
  const diaSemana = (s) => s2d(s).getUTCDay();
  const hoje = () => Painel.dataHoje ? Painel.dataHoje() : new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const hora = (ev) => (ev.dia_inteiro ? "" : ev.inicio.slice(11, 16));
  const guardado = (k, padrao) => { try { return localStorage.getItem("agenda." + k) ?? padrao; } catch { return padrao; } };
  const guardar = (k, v) => { try { localStorage.setItem("agenda." + k, v); } catch { /* sem armazenamento */ } };

  function periodo(est) {
    if (est.vista === "mes") {
      const primeiro = est.ref.slice(0, 8) + "01";
      const ultimo = soma(d2s(new Date(Date.UTC(+est.ref.slice(0, 4), +est.ref.slice(5, 7), 0, 12))), 0);
      return { de: soma(primeiro, -diaSemana(primeiro)), ate: soma(ultimo, 6 - diaSemana(ultimo)) };
    }
    if (est.vista === "semana") { const de = soma(est.ref, -diaSemana(est.ref)); return { de, ate: soma(de, 6) }; }
    return { de: est.ref, ate: soma(est.ref, 59) };
  }
  function tituloPeriodo(est, p) {
    if (est.vista === "mes") { const m = MESES[+est.ref.slice(5, 7) - 1]; return `${m[0].toUpperCase()}${m.slice(1)} de ${est.ref.slice(0, 4)}`; }
    const f = (s) => s.split("-").reverse().slice(0, 2).join("/");
    return `${f(p.de)} a ${f(p.ate)}/${p.ate.slice(0, 4)}`;
  }

  Painel.agendaCalendario = function (container, ctx, abrirId) {
    const estreito = window.matchMedia("(max-width: 760px)").matches;
    const est = { vivo: true, vista: guardado("vista", estreito ? "lista" : "mes"), ref: hoje(), pessoa: guardado("pessoa", ""),
      prazos: guardado("prazos", "1") === "1", dados: null };
    if (estreito && est.vista === "mes") est.vista = "lista";
    const podeCriar = Painel.pode("agenda", "criar"), podeEditar = Painel.pode("agenda", "editar");
    container.innerHTML = `<h1 class="titulo-pagina">${esc(ctx.nome)}</h1>${Painel.agendaAbas("cal")}
      <section class="agenda-barra">
        <div class="agenda-nav"><button type="button" class="btn btn--sec" id="ag-ant" aria-label="Anterior">‹</button>
          <button type="button" class="btn btn--sec" id="ag-hoje">Hoje</button>
          <button type="button" class="btn btn--sec" id="ag-prox" aria-label="Próximo">›</button><h2 id="ag-titulo"></h2></div>
        <div class="agenda-vistas" role="group" aria-label="Visão">${[["mes", "Mês"], ["semana", "Semana"], ["lista", "Lista"]].map(([v, n]) =>
          `<button type="button" class="btn btn--sec" data-vista="${v}">${n}</button>`).join("")}</div>
      </section>
      <section class="filtros agenda-filtros" aria-label="Filtros da agenda">
        <label>Pessoa<select id="ag-pessoa"><option value="">Todos</option><option value="vereador">Agenda do vereador</option></select></label>
        <label class="inline"><input type="checkbox" id="ag-prazos" ${est.prazos ? "checked" : ""}> Mostrar prazos das demandas</label>
        <p class="agenda-legenda">${Object.entries(LEGENDA).map(([k, n]) => `<span><span class="ev-cor ev-cor--${k}"></span>${n}</span>`).join("")}</p>
      </section>
      <section class="cartao cartao--largo"><div id="ag-cal" class="agenda-cal"></div></section>
      <section class="cartao" id="ag-google"></section>`;
    $("#topo-acoes").innerHTML = podeCriar ? '<button class="btn" type="button" id="ag-novo">Novo compromisso</button>' : "";
    $("#ag-novo")?.addEventListener("click", () => editarCompromisso(null, { inicio: `${est.ref === hoje() ? hoje() : est.ref}T09:00` }, carregar));

    async function carregar() {
      const p = periodo(est);
      const q = new URLSearchParams({ de: p.de, ate: p.ate, prazos: est.prazos ? "1" : "0" });
      if (est.pessoa) q.set("pessoa", est.pessoa);
      const r = await api(`${URL_A}/eventos?${q}`);
      if (!est.vivo) return;
      est.dados = r;
      const sel = $("#ag-pessoa");
      if (sel.options.length === 2) { sel.insertAdjacentHTML("beforeend", r.pessoas.map((x) => `<option value="${x.id}">${esc(x.nome)}</option>`).join("")); sel.value = est.pessoa; }
      $("#ag-titulo").textContent = tituloPeriodo(est, p);
      document.querySelectorAll("[data-vista]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.vista === est.vista)));
      const cal = $("#ag-cal");
      cal.className = `agenda-cal agenda-cal--${est.vista}`;
      cal.innerHTML = est.vista === "lista" ? vistaLista(r, p) : vistaGrade(r, p, est);
      ligarEventos(cal);
    }

    function chip(ev) {
      const arrasta = ev.categoria !== "planner" && (ev.categoria === "prazo" ? Painel.pode("demandas", "editar") : podeEditar) && !estreito;
      return `<button type="button" class="ev ev--${ev.categoria}" data-chave="${ev.chave}" ${arrasta ? 'draggable="true"' : ""}
        title="${esc([ev.titulo, ev.local, ev.responsavel_nome].filter(Boolean).join(" · "))}">${hora(ev) ? `<b>${hora(ev)}</b> ` : ""}${esc(ev.titulo)}${ev.no_google ? ' <span class="ev__g" title="No Google Agenda">G</span>' : ""}</button>`;
    }
    const doDia = (r, dia) => r.itens.filter((ev) => ev.inicio.slice(0, 10) <= dia && (ev.fim || ev.inicio).slice(0, 10) >= dia);

    function vistaGrade(r, p) {
      const dias = [];
      for (let d = p.de; d <= p.ate; d = soma(d, 1)) dias.push(d);
      const mes = est.ref.slice(0, 7);
      return `<div class="agenda-semana">${SEMANA.map((n) => `<div>${n}</div>`).join("")}</div>
        <div class="agenda-grade">${dias.map((d) => `<div class="dia ${d === hoje() ? "dia--hoje" : ""} ${est.vista === "mes" && d.slice(0, 7) !== mes ? "dia--fora" : ""}" data-dia="${d}">
          <span class="dia__n">${est.vista === "semana" ? `${SEMANA[diaSemana(d)]} ` : ""}${+d.slice(8)}</span>
          ${doDia(r, d).map(chip).join("")}</div>`).join("")}</div>`;
    }

    function vistaLista(r, p) {
      const linhas = [];
      for (let d = p.de; d <= p.ate; d = soma(d, 1)) {
        const evs = doDia(r, d);
        if (!evs.length) continue;
        const dt = s2d(d);
        linhas.push(`<li class="lista-dia ${d === hoje() ? "dia--hoje" : ""}" data-dia="${d}"><h3>${SEMANA[dt.getUTCDay()]}, ${+d.slice(8)} de ${MESES[dt.getUTCMonth()]}</h3>
          ${evs.map((ev) => `<div class="lista-ev">${chip(ev)}<small class="dica">${esc([ev.local, ev.responsavel_nome].filter(Boolean).join(" · "))}</small></div>`).join("")}</li>`);
      }
      return linhas.length ? `<ul class="agenda-lista">${linhas.join("")}</ul>` : '<p class="vazio">Nada marcado nos próximos 60 dias.</p>';
    }

    function ligarEventos(cal) {
      const acha = (chave) => est.dados.itens.find((x) => x.chave === chave);
      cal.querySelectorAll(".ev").forEach((b) => {
        b.addEventListener("click", (e) => {
          e.stopPropagation();
          const ev = acha(b.dataset.chave);
          if (ev.categoria === "prazo") location.hash = `#/demandas/${ev.demanda_protocolo}`;
          else if (ev.categoria === "planner") location.hash = `#/planner/${ev.pagina_id}`;
          else editarCompromisso(ev.id, null, carregar);
        });
        b.addEventListener("dragstart", (e) => { e.dataTransfer.setData("text/plain", b.dataset.chave); e.dataTransfer.effectAllowed = "move"; });
      });
      cal.querySelectorAll("[data-dia]").forEach((cel) => {
        cel.addEventListener("dragover", (e) => { e.preventDefault(); cel.classList.add("dia--alvo"); });
        cel.addEventListener("dragleave", () => cel.classList.remove("dia--alvo"));
        cel.addEventListener("drop", async (e) => {
          e.preventDefault(); cel.classList.remove("dia--alvo");
          const ev = acha(e.dataTransfer.getData("text/plain"));
          if (ev) await mover(ev, cel.dataset.dia);
        });
        if (podeCriar && est.vista !== "lista") cel.addEventListener("click", () => editarCompromisso(null, { inicio: `${cel.dataset.dia}T09:00` }, carregar));
      });
    }

    async function mover(ev, dia) {
      const delta = Math.round((s2d(dia) - s2d(ev.inicio.slice(0, 10))) / 864e5);
      if (!delta) return;
      try {
        if (ev.categoria === "prazo") await post(`/api/painel/demandas/${ev.demanda_id}`, { prazo: dia }, "PATCH");
        else {
          const desloca = (v) => v && soma(v.slice(0, 10), delta) + v.slice(10);
          await post(`${URL_A}/compromissos/${ev.id}`, { inicio: desloca(ev.inicio), fim: desloca(ev.fim) }, "PATCH");
        }
        toast(`Movido para ${dia.split("-").reverse().join("/")}`, "ok");
        await carregar();
      } catch (err) { toast(err.message); }
    }

    const andar = (n) => {
      if (est.vista === "mes") { const d = s2d(est.ref.slice(0, 8) + "15"); d.setUTCMonth(d.getUTCMonth() + n); est.ref = d2s(d); }
      else est.ref = soma(est.ref, n * (est.vista === "semana" ? 7 : 30));
      carregar().catch((e) => toast(e.message));
    };
    $("#ag-ant").addEventListener("click", () => andar(-1));
    $("#ag-prox").addEventListener("click", () => andar(1));
    $("#ag-hoje").addEventListener("click", () => { est.ref = hoje(); carregar().catch((e) => toast(e.message)); });
    document.querySelectorAll("[data-vista]").forEach((b) => b.addEventListener("click", () => { est.vista = b.dataset.vista; guardar("vista", est.vista); carregar().catch((e) => toast(e.message)); }));
    $("#ag-pessoa").addEventListener("change", (e) => { est.pessoa = e.target.value; guardar("pessoa", est.pessoa); carregar().catch((er) => toast(er.message)); });
    $("#ag-prazos").addEventListener("change", (e) => { est.prazos = e.target.checked; guardar("prazos", est.prazos ? "1" : "0"); carregar().catch((er) => toast(er.message)); });

    carregar().then(() => abrirId && editarCompromisso(abrirId, null, carregar)).catch((e) => toast(e.message));
    cartaoGoogle(carregar);
    api(`${URL_A}/pedidos?situacao=novo&limite=1`).then((r) => {
      const n = r.contagem?.novo; const a = container.querySelector('.abas a[href="#/agenda/pedidos"]');
      if (n && a) a.insertAdjacentHTML("beforeend", ` <span class="selo selo--e-recebido">${n}</span>`);
    }).catch(() => {});
    return () => { est.vivo = false; };
  };

  /* ------------------------------ Google Agenda ------------------------------ */
  async function cartaoGoogle(recarregar) {
    const sec = $("#ag-google"); if (!sec) return;
    const g = await api(`${URL_A}/google`).catch(() => null);
    if (!g || !$("#ag-google")) return;
    const pode = Painel.pode("agenda", "editar");
    const quando = g.sincronizado_em ? Painel.dataBR(g.sincronizado_em, true) : "ainda não";
    sec.innerHTML = `<header class="cartao__topo"><h2>Google Agenda</h2>${g.conectado ? `<span class="selo selo--e-resolvido">Conectado</span>` : ""}</header>
      ${!g.configurado ? '<p class="dica">A ligação com o Google Agenda ainda não foi configurada no servidor (variáveis GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET). O calendário funciona normalmente sem ela.</p>'
      : g.conectado ? `<p>Sua agenda ${g.conta ? `<strong>${esc(g.conta)}</strong>` : ""} está ligada. Última sincronização: ${quando}.</p>
          ${g.erro ? `<p class="aviso">${esc(g.erro)}</p>` : ""}
          <p class="dica">Vão para o seu Google Agenda os compromissos em que você é responsável${Painel.eu?.perfil === "titular" ? " e os do vereador sem responsável" : ""}; o que você marcar no Google aparece aqui. Período: 30 dias para trás até 6 meses à frente.</p>
          ${pode ? '<div class="linha-botoes"><button class="btn btn--sec" type="button" id="g-sinc">Sincronizar agora</button><button class="btn btn--perigo" type="button" id="g-sair">Desconectar</button></div>' : ""}`
      : `<p>Ligue o seu Google Agenda para ver e marcar compromissos nos dois lugares.</p>
          <p class="dica">O portal pede só acesso aos <strong>eventos</strong> da agenda (não lê e-mail, contatos nem arquivos). O acesso fica cifrado no servidor e você pode desconectar quando quiser.</p>
          ${pode ? `<a class="btn" href="${URL_A}/google/conectar">Conectar Google Agenda</a>` : ""}`}`;
    $("#g-sinc")?.addEventListener("click", async (e) => {
      e.target.disabled = true; e.target.textContent = "Sincronizando…";
      try { const r = await post(`${URL_A}/google/sincronizar`, {}); toast(`Sincronizado: ${r.enviados} enviado(s), ${r.recebidos + r.atualizados} recebido(s)`, "ok"); await recarregar(); }
      catch (err) { toast(err.message); }
      cartaoGoogle(recarregar);
    });
    $("#g-sair")?.addEventListener("click", async () => {
      if (!confirm("Desconectar o Google Agenda? Os compromissos continuam no portal e os eventos continuam no Google, mas param de sincronizar.")) return;
      try { await post(`${URL_A}/google/desconectar`, {}); toast("Google Agenda desconectado"); } catch (err) { toast(err.message); }
      cartaoGoogle(recarregar);
    });
  }

  /* ------------------------------ Compromisso (criar/editar) ------------------------------ */
  async function editarCompromisso(id, pre, depois) {
    let c = pre || {};
    let pessoas = [];
    try {
      if (id) c = await api(`${URL_A}/compromissos/${id}`);
      const hojeS = hoje();
      pessoas = (await api(`${URL_A}/eventos?de=${hojeS}&ate=${hojeS}&prazos=0`)).pessoas;
    } catch (err) { return toast(err.message); }
    const podeSalvar = id ? Painel.pode("agenda", "editar") : Painel.pode("agenda", "criar");
    const dis = podeSalvar ? "" : "disabled";
    const di = !!c.dia_inteiro;
    const valor = (v) => esc(v ? (di ? v.slice(0, 10) : v) : "");
    const r = await Painel.dialogo({
      titulo: id ? "Compromisso" : "Novo compromisso",
      html: `<div class="form form--grade">
        <label class="span-2">Título<input name="titulo" maxlength="160" required value="${esc(c.titulo || "")}" ${dis} placeholder="ex.: Reunião com moradores do Jardim São Paulo"></label>
        <label>Agenda de<select name="tipo" ${dis}><option value="vereador" ${c.tipo === "vereador" ? "selected" : ""}>Vereador</option><option value="equipe" ${c.tipo !== "vereador" ? "selected" : ""}>Equipe</option></select></label>
        <label>Responsável<select name="responsavel_id" ${dis}><option value="">Ninguém</option>${pessoas.map((u) => `<option value="${u.id}" ${u.id === (c.responsavel_id ?? (id ? null : Painel.eu?.id)) ? "selected" : ""}>${esc(u.nome)}</option>`).join("")}</select></label>
        <label class="inline span-2"><input type="checkbox" name="dia_inteiro" ${di ? "checked" : ""} ${dis}> Dia inteiro</label>
        <label>Início<input name="inicio" type="${di ? "date" : "datetime-local"}" required value="${valor(c.inicio)}" ${dis}></label>
        <label>Fim (opcional)<input name="fim" type="${di ? "date" : "datetime-local"}" value="${valor(c.fim)}" ${dis}></label>
        <label class="span-2">Local<input name="local" maxlength="300" value="${esc(c.local || "")}" ${dis}></label>
        <label class="span-2">Demanda ligada (protocolo, opcional)<input name="demanda_id" value="${esc(c.demanda_protocolo || c.demanda_id || "")}" ${dis} placeholder="LL-2026-000012"></label>
        <label class="span-2">Anotações<textarea name="descricao" rows="3" maxlength="2000" ${dis}>${esc(c.descricao || "")}</textarea></label>
        ${id ? `<p class="dica span-2">${c.no_google ? "Sincronizado com o Google Agenda. " : ""}${c.pedido_protocolo ? `Veio do pedido <a href="#/agenda/pedidos/${c.pedido_agenda_id}">${esc(c.pedido_protocolo)}</a>. ` : ""}${c.demanda_protocolo ? `Demanda <a href="#/demandas/${esc(c.demanda_protocolo)}">${esc(c.demanda_protocolo)}</a>.` : ""}</p>` : ""}
      </div>`,
      botoes: [
        ...(id && Painel.pode("agenda", "excluir") ? [{ valor: "excluir", texto: "Cancelar compromisso", classe: "btn--perigo", submit: false }] : []),
        { valor: "fechar", texto: "Fechar", classe: "btn--sec", submit: false },
        ...(podeSalvar ? [{ valor: "salvar", texto: "Salvar" }] : []),
      ],
      aoAbrir(dlg) {
        const f = dlg.querySelector("form");
        f.elements.dia_inteiro?.addEventListener("change", (e) => {
          for (const k of ["inicio", "fim"]) {
            const inp = f.elements[k], v = inp.value;
            inp.type = e.target.checked ? "date" : "datetime-local";
            inp.value = v ? (e.target.checked ? v.slice(0, 10) : `${v.slice(0, 10)}T${k === "inicio" ? "09:00" : "10:00"}`) : "";
          }
        });
        f.addEventListener("submit", async (e) => {
          if (e.submitter?.value !== "salvar") return;
          e.preventDefault();
          const v = Object.fromEntries(new FormData(f));
          const corpo = { ...v, dia_inteiro: !!f.elements.dia_inteiro.checked, responsavel_id: v.responsavel_id ? Number(v.responsavel_id) : null, demanda_id: v.demanda_id.trim() || null };
          try {
            if (id) await post(`${URL_A}/compromissos/${id}`, corpo, "PATCH"); else await post(`${URL_A}/compromissos`, corpo);
            dlg.close("ok"); toast(id ? "Compromisso atualizado" : "Compromisso marcado", "ok"); depois && depois();
          } catch (err) { toast(err.message); }
        });
      },
    });
    if (r.valor === "excluir") {
      if (!confirm(`Cancelar "${c.titulo}"? ${c.no_google ? "O evento também sai do Google Agenda." : ""}`)) return;
      try { await post(`${URL_A}/compromissos/${id}`, {}, "DELETE"); toast("Compromisso cancelado"); depois && depois(); } catch (err) { toast(err.message); }
    }
    if (location.hash.startsWith("#/agenda/compromisso/")) history.replaceState(null, "", "#/agenda");
  }

  /** Atalho para outros módulos (ex.: "Agendar visita" na ficha da demanda). */
  Painel.novoCompromisso = (pre = {}, depois) => editarCompromisso(null, pre, depois);
})();
