/* Módulo Agenda — calendário do vereador e da equipe (mês, semana, lista; arrastar para mudar a data; prazos das
   demandas; Google Agenda) e pedidos públicos de agenda.
   Rotas: #/agenda · #/agenda/compromisso/7 · #/agenda/pedidos · #/agenda/pedidos/12 · #/agenda/google/conectado */
(function () {
  "use strict";
  const { $, esc, fmt, dataBR, debounce } = Painel;
  const api = Painel.api, post = Painel.post, toast = Painel.toast;
  const URL_P = "/api/painel/agenda/pedidos";
  const SITUACOES = { novo: "Novo", em_analise: "Em análise", agendado: "Agendado", recusado: "Não foi possível agendar", cancelado: "Cancelado" };
  const COR = { novo: "e-recebido", em_analise: "e-em_analise", agendado: "e-resolvido", recusado: "e-nao_atendido", cancelado: "p-baixa" };
  const selo = (p) => `<span class="selo selo--${COR[p.situacao]}">${esc(p.situacao_nome)}</span>`;
  const quando = (v) => (v ? new Date(v + ":00-03:00").toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "");

  function render(container, ctx) {
    if (ctx.params[0] === "pedidos" && /^\d+$/.test(ctx.params[1] || "")) return telaPedido(container, Number(ctx.params[1]));
    if (ctx.params[0] === "pedidos") return telaLista(container, ctx);
    if (ctx.params[0] === "google") {
      if (ctx.params[1] === "conectado") setTimeout(() => toast("Google Agenda conectado e sincronizado", "ok"), 300);
      else if (ctx.params[1] === "erro") setTimeout(() => toast(decodeURIComponent(ctx.params.slice(2).join("/")) || "Não foi possível conectar"), 300);
      history.replaceState(null, "", "#/agenda");
    }
    return Painel.agendaCalendario(container, ctx, ctx.params[0] === "compromisso" ? Number(ctx.params[1]) : null);
  }
  const abas = (atual, novos) => `<nav class="abas" aria-label="Agenda"><a href="#/agenda" ${atual === "cal" ? 'aria-current="page"' : ""}>Calendário</a>
    <a href="#/agenda/pedidos" ${atual === "ped" ? 'aria-current="page"' : ""}>Pedidos de agenda${novos ? ` <span class="selo selo--e-recebido">${novos}</span>` : ""}</a></nav>`;
  Painel.agendaAbas = abas;

  function telaLista(container, ctx) {
    const est = { pagina: 1, vivo: true };
    container.innerHTML = `<h1 class="titulo-pagina">${esc(ctx.nome)}</h1>${abas("ped")}
      <p class="dica">Pedidos feitos pelos cidadãos na página pública. Um pedido aceito vira compromisso no calendário (e no Google Agenda de quem estiver conectado).</p>
      <section class="kpis kpis--4" id="a-cont"></section>
      <section class="filtros" aria-label="Filtros de pedidos">
        <label class="filtros__busca">Buscar<input type="search" id="af-busca" placeholder="Número, nome, assunto, bairro, telefone…"></label>
        <label>Situação<select id="af-situacao"><option value="abertos">Em aberto</option><option value="">Todos</option>${Object.entries(SITUACOES).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select></label>
        <label>Tipo<select id="af-tipo"><option value="">Todos</option><option value="reuniao">Reunião no gabinete</option><option value="visita">Visita ao bairro</option><option value="evento">Convite para evento</option><option value="outro">Outro</option></select></label>
      </section>
      <section class="cartao cartao--largo"><header class="cartao__topo"><h2>Pedidos de agenda</h2><span class="dica" id="a-total"></span></header>
        <div class="tabela-rolagem"><table class="lista"><thead><tr><th>Número</th><th>Pedido</th><th>Quem pediu</th><th>Preferência</th><th>Situação</th><th>Recebido</th></tr></thead><tbody id="a-linhas"></tbody></table></div>
        <div class="paginacao"><button type="button" id="a-ant">‹ Anterior</button><span id="a-pag"></span><button type="button" id="a-prox">Próxima ›</button></div></section>`;
    $("#topo-acoes").innerHTML = '<a class="btn btn--sec" href="/agenda.html" target="_blank" rel="noopener">Abrir a página pública</a>';
    const carregar = async () => {
      const p = new URLSearchParams({ pagina: est.pagina });
      ["busca", "situacao", "tipo"].forEach((c) => { const v = $("#af-" + c).value.trim(); if (v) p.set(c, v); });
      const r = await api(URL_P + "?" + p);
      if (!est.vivo) return;
      const c = r.contagem;
      $("#a-cont").innerHTML = [["Novos", c.novo], ["Em análise", c.em_analise], ["Agendados", c.agendado], ["Não agendados", (c.recusado || 0) + (c.cancelado || 0)]]
        .map(([t, n]) => `<div class="kpi"><small>${t}</small><strong>${fmt.format(n || 0)}</strong></div>`).join("");
      $("#a-total").textContent = `${fmt.format(r.total)} pedido(s)`;
      $("#a-linhas").innerHTML = r.linhas.length ? r.linhas.map((x) => `<tr data-id="${x.id}" tabindex="0">
        <td class="protocolo" data-label="Número">${esc(x.protocolo)}</td>
        <td data-label="Pedido"><strong>${esc(x.assunto)}</strong><br><small class="dica">${esc(x.tipo_nome)}${x.bairro ? " · " + esc(x.bairro) : ""}</small></td>
        <td data-label="Quem pediu">${esc(x.nome)}${x.demo ? ' <span class="selo selo--demo">exemplo</span>' : ""}</td>
        <td data-label="Preferência">${x.situacao === "agendado" ? `<strong>${esc(quando(x.data_agendada))}</strong>` : `${x.data_preferida ? Painel.dataCurta(x.data_preferida) + " · " : ""}${esc(x.periodo_nome)}`}</td>
        <td data-label="Situação">${selo(x)}</td><td data-label="Recebido">${dataBR(x.criado_em)}</td></tr>`).join("")
        : '<tr><td colspan="6" class="vazio">Nenhum pedido por aqui.</td></tr>';
      document.querySelectorAll("#a-linhas tr[data-id]").forEach((tr) => { const ir = () => (location.hash = "#/agenda/pedidos/" + tr.dataset.id); tr.addEventListener("click", ir); tr.addEventListener("keydown", (e) => e.key === "Enter" && ir()); });
      const pags = Math.max(1, Math.ceil(r.total / r.limite));
      $("#a-pag").textContent = `Página ${est.pagina} de ${pags}`; $("#a-ant").disabled = est.pagina <= 1; $("#a-prox").disabled = est.pagina >= pags;
    };
    ["busca", "situacao", "tipo"].forEach((c) => $("#af-" + c).addEventListener(c === "busca" ? "input" : "change", debounce(() => { est.pagina = 1; carregar().catch((e) => toast(e.message)); }, c === "busca" ? 300 : 0)));
    $("#a-ant").addEventListener("click", () => { est.pagina--; carregar(); });
    $("#a-prox").addEventListener("click", () => { est.pagina++; carregar(); });
    carregar().catch((e) => toast(e.message));
    return () => { est.vivo = false; };
  }

  function telaPedido(container, id) {
    let vivo = true;
    const carregar = async () => {
      const [p, cat] = await Promise.all([api(`${URL_P}/${id}`), Painel.pode("demandas") ? Painel.catalogo() : Promise.resolve({ pessoas: [] })]);
      if (!vivo) return;
      const podeEditar = Painel.pode("agenda", "editar");
      document.title = `${p.protocolo} | Agenda`;
      $("#topo-acoes").innerHTML = (podeEditar && !p.compromisso_id ? '<button class="btn" type="button" id="p-comp">Criar compromisso</button> ' : "")
        + (p.compromisso_id ? `<a class="btn btn--sec" href="#/agenda/compromisso/${p.compromisso_id}">Ver na agenda</a> ` : "")
        + (podeEditar && p.tem_whatsapp ? '<button class="btn btn--verde" type="button" id="p-zap">Responder pelo WhatsApp</button>' : "");
      const dis = podeEditar ? "" : "disabled";
      container.innerHTML = `<nav class="migalhas"><a href="#/agenda">Agenda</a> › <a href="#/agenda/pedidos">Pedidos</a> › <span>${esc(p.protocolo)}</span></nav>
        <p class="protocolo protocolo--grande">${esc(p.protocolo)}</p>
        <h1 class="titulo-pagina">${esc(p.assunto)}</h1>
        <p class="ficha__selos">${selo(p)} <span class="selo">${esc(p.tipo_nome)}</span> ${p.demo ? '<span class="selo selo--demo">Dado de exemplo</span>' : ""}<small class="dica">Recebido em ${dataBR(p.criado_em, true)}</small></p>
        <div class="ficha">
          <div class="ficha__principal">
            <section class="cartao"><header class="cartao__topo"><h2>O pedido</h2></header>
              <dl class="dados">
                <dt>Tipo</dt><dd>${esc(p.tipo_nome)}</dd>
                ${p.descricao ? `<dt>Detalhes</dt><dd class="pre">${esc(p.descricao)}</dd>` : ""}
                <dt>Local</dt><dd>${esc([p.endereco, p.bairro].filter(Boolean).join(" — ") || "—")}</dd>
                <dt>Preferência</dt><dd>${p.data_preferida ? Painel.dataCurta(p.data_preferida) + " · " : ""}${esc(p.periodo_nome)}</dd>
              </dl></section>
            <section class="cartao"><header class="cartao__topo"><h2>Resposta do gabinete</h2>${p.tratado_por_nome ? `<span class="dica">por ${esc(p.tratado_por_nome)} em ${dataBR(p.tratado_em, true)}</span>` : ""}</header>
              <form class="form form--grade" id="p-form">
                <label>Situação<select name="situacao" ${dis}>${Object.entries(SITUACOES).map(([k, v]) => `<option value="${k}" ${k === p.situacao ? "selected" : ""}>${v}</option>`).join("")}</select></label>
                <label>Data e hora combinadas<input type="datetime-local" name="data_agendada" value="${esc(p.data_agendada || "")}" ${dis}></label>
                <label>Responsável<select name="responsavel_id" ${dis}><option value="">Ninguém</option>${(cat.pessoas || []).map((u) => `<option value="${u.id}" ${u.id === p.responsavel_id ? "selected" : ""}>${esc(u.nome)}</option>`).join("")}</select></label>
                <span></span>
                <label class="span-2">Resposta ao cidadão (entra na mensagem do WhatsApp)<textarea name="resposta" rows="3" maxlength="1000" ${dis} placeholder="ex.: O vereador pode receber vocês na quinta às 15h, no gabinete (Câmara, 2º andar).">${esc(p.resposta || "")}</textarea></label>
                <label class="span-2">Observação interna<textarea name="observacao" rows="2" maxlength="1000" ${dis}>${esc(p.observacao || "")}</textarea></label>
                ${podeEditar ? '<div class="linha-botoes span-2"><button class="btn" type="submit">Salvar</button></div>' : ""}
              </form>
              <p class="dica">${p.compromisso_id ? "Este pedido já está no calendário." : "Use \"Criar compromisso\" para colocar no calendário: o pedido passa a Agendado."}</p></section>
          </div>
          <aside class="ficha__lado">
            <section class="cartao"><header class="cartao__topo"><h2>Quem pediu</h2>${p.municipe_id && Painel.pode("municipes") ? `<a class="dica" href="#/municipes/${p.municipe_id}">abrir ficha</a>` : ""}</header>
              <dl class="dados dados--1"><dt>Nome</dt><dd>${esc(p.nome)}</dd><dt>Telefone</dt><dd>${esc(p.telefone_formatado)}</dd>${p.email ? `<dt>E-mail</dt><dd>${esc(p.email)}</dd>` : ""}</dl></section>
          </aside>
        </div>`;
      $("#p-form")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const f = Object.fromEntries(new FormData(e.target));
        f.responsavel_id = f.responsavel_id ? Number(f.responsavel_id) : null;
        try { await post(`${URL_P}/${id}`, f, "PATCH"); toast("Pedido atualizado", "ok"); carregar(); } catch (err) { toast(err.message); }
      });
      $("#p-zap")?.addEventListener("click", () => responder(p));
      $("#p-comp")?.addEventListener("click", async () => {
        const r = await Painel.dialogo({
          titulo: "Criar compromisso a partir do pedido",
          html: `<div class="form"><label>Data e hora<input type="datetime-local" name="inicio" required value="${esc(p.data_agendada || (p.data_preferida ? p.data_preferida + "T" + ({ manha: "09", tarde: "14", noite: "19" }[p.periodo] || "10") + ":00" : ""))}"></label>
            <label>Agenda de<select name="tipo"><option value="vereador">Vereador</option><option value="equipe">Equipe</option></select></label>
            <p class="dica">O pedido passa para "Agendado". Depois, use "Responder pelo WhatsApp" para avisar ${esc(p.nome.split(" ")[0])}.</p></div>`,
          botoes: [{ valor: "cancelar", texto: "Cancelar", classe: "btn--sec", submit: false }, { valor: "ok", texto: "Criar compromisso" }],
        });
        if (r.valor !== "ok" || !r.form.elements.inicio.value) return;
        try { const c = await post(`${URL_P}/${id}/compromisso`, { inicio: r.form.elements.inicio.value, tipo: r.form.elements.tipo.value }); toast("Compromisso criado", "ok"); location.hash = `#/agenda/compromisso/${c.id}`; }
        catch (err) { toast(err.message); }
      });
    };
    carregar().catch((e) => { container.innerHTML = `<section class="cartao vazio-grande"><h1>Pedido não encontrado</h1><p>${esc(e.message)}</p><a class="btn btn--sec" href="#/agenda">Voltar</a></section>`; });
    return () => { vivo = false; };
  }

  async function responder(p) {
    const { texto } = await api(`${URL_P}/${p.id}/mensagem`);
    await Painel.dialogo({
      titulo: `Responder ${p.nome.split(" ")[0]} pelo WhatsApp`,
      html: `<div class="form"><label>Mensagem (pode ajustar)<textarea name="texto" rows="7" maxlength="2000">${esc(texto)}</textarea></label>
        <p class="dica">Salve a situação e a resposta antes, para a mensagem sair completa. Abre o WhatsApp para ${esc(p.telefone_formatado)}.</p></div>`,
      botoes: [{ valor: "cancelar", texto: "Cancelar", classe: "btn--sec", submit: false }, { valor: "enviar", texto: "Abrir WhatsApp", classe: "btn--verde" }],
      aoAbrir(dlg) {
        const form = dlg.querySelector("form");
        form.addEventListener("submit", async (e) => {
          if (e.submitter?.value !== "enviar") return;
          e.preventDefault();
          const janela = window.open("about:blank", "_blank");
          try {
            const r = await post(`${URL_P}/${p.id}/mensagem`, { texto: form.elements.texto.value });
            if (janela) { janela.opener = null; janela.location.href = r.url; } else location.href = r.url;
            dlg.close("ok"); toast("Resposta registrada na auditoria", "ok");
          } catch (err) { janela?.close(); toast(err.message); }
        });
      },
    });
  }

  Painel.modulos.agenda = { render };
})();
