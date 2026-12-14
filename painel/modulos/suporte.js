/* Módulo "Suporte" (fase 13): a equipe abre chamados (dúvida, problema, sugestão); quem atende (Titular/Chefe) responde.
   Rotas: #/suporte · #/suporte/12. Link no rodapé do menu ("Ajuda e suporte"). */
(function () {
  "use strict";
  const { $, esc, dataBR, api, post, toast } = Painel;
  const URL_S = "/api/painel/suporte";
  const SELO = { aberto: "selo--atencao", em_andamento: "selo--atencao", respondido: "selo--acao-executada", fechado: "" };

  function render(container, ctx) {
    let vivo = true;
    const origem = sessionStorage.getItem("suporte.origem") || "";
    sessionStorage.removeItem("suporte.origem");
    container.innerHTML = `<h1 class="titulo-pagina">Ajuda e suporte</h1>
      <div class="sp-layout">
        <section class="cartao sp-novo" id="sp-novo" hidden>
          <h2>Novo chamado</h2>
          <form class="form" id="sp-form">
            <label>Tipo<select name="tipo"></select></label>
            <label>Assunto<input name="assunto" maxlength="120" required placeholder="Ex.: Não consigo baixar o PDF da Indicação"></label>
            <label>O que aconteceu ou o que você precisa<textarea name="mensagem" rows="6" maxlength="4000" required></textarea></label>
            <p class="dica">Não escreva dados pessoais de munícipes aqui (nome, telefone, endereço). Para citar uma demanda, use o protocolo.</p>
            <button class="btn" type="submit">Enviar</button>
          </form>
        </section>
        <section class="cartao sp-lista"><h2 id="sp-lista-titulo">Chamados</h2><div id="sp-lista"><p class="dica">Carregando…</p></div></section>
      </div>`;

    async function carregar() {
      const r = await api(URL_S);
      if (!vivo) return;
      $("#sp-lista-titulo").textContent = r.atende ? "Chamados da equipe" : "Meus chamados";
      if (Painel.pode("suporte", "criar")) {
        $("#sp-novo").hidden = false;
        const sel = $("#sp-form [name=tipo]");
        if (!sel.options.length) sel.innerHTML = Object.entries(r.tipos).map(([k, n]) => `<option value="${k}">${esc(n)}</option>`).join("");
      }
      $("#sp-lista").innerHTML = r.chamados.length ? `<ul class="sp-itens">${r.chamados.map((c) => `<li><a href="#/suporte/${c.id}">
          <span><strong>${esc(c.assunto)}</strong><small class="dica">${esc(c.tipo_nome)} · ${dataBR(c.criado_em, true)}${r.atende && c.autor_nome ? " · " + esc(c.autor_nome) : ""}</small></span>
          <span class="selo ${SELO[c.status] || ""}">${esc(c.status_nome)}</span></a></li>`).join("")}</ul>`
        : '<p class="dica">Nenhum chamado ainda.</p>';
      if (ctx.params[0]) abrir(Number(ctx.params[0]), r);
    }

    async function abrir(id, info) {
      try {
        const c = await api(`${URL_S}/${id}`);
        const pode = info.atende && Painel.pode("suporte", "editar");
        const { valor, form } = await Painel.dialogo({
          titulo: `#${c.id} · ${c.assunto}`,
          html: `<p class="dica">${esc(c.tipo_nome)} · ${esc(c.autor_nome || "—")} · ${dataBR(c.criado_em, true)}${c.pagina ? ` · tela ${esc(c.pagina)}` : ""}</p>
            <div class="sp-msg">${esc(c.mensagem).replace(/\n/g, "<br>")}</div>
            ${c.resposta ? `<h3>Resposta${c.respondido_por_nome ? " de " + esc(c.respondido_por_nome) : ""}</h3><div class="sp-msg sp-msg--resposta">${esc(c.resposta).replace(/\n/g, "<br>")}</div>` : ""}
            ${pode ? `<div class="form"><label>Responder<textarea name="resposta" rows="4" maxlength="4000"></textarea></label>
              <label>Situação<select name="status">${Object.entries(info.status).map(([k, n]) => `<option value="${k}" ${k === c.status ? "selected" : ""}>${esc(n)}</option>`).join("")}</select></label></div>`
              : `<p>Situação: <span class="selo ${SELO[c.status] || ""}">${esc(c.status_nome)}</span></p>`}`,
          botoes: pode ? [{ valor: "fechar", texto: "Fechar", classe: "btn--sec", submit: false }, { valor: "ok", texto: "Salvar" }] : [{ valor: "fechar", texto: "Fechar" }],
        });
        if (location.hash !== "#/suporte") history.replaceState(null, "", "#/suporte");
        if (valor !== "ok") return;
        const fd = new FormData(form);
        await post(`${URL_S}/${id}`, { resposta: fd.get("resposta") || undefined, status: fd.get("status") }, "PATCH");
        toast("Chamado atualizado."); ctx.params = []; carregar();
      } catch (e) { toast(e.message); }
    }

    $("#sp-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target); const b = e.target.querySelector("button"); b.disabled = true;
      try {
        await post(URL_S, { tipo: fd.get("tipo"), assunto: fd.get("assunto"), mensagem: fd.get("mensagem"), pagina: origem, navegador: navigator.userAgent.slice(0, 200) });
        e.target.reset(); toast("Chamado enviado. Você recebe um aviso quando houver resposta."); ctx.params = []; carregar();
      } catch (x) { toast(x.message); } finally { b.disabled = false; }
    });
    carregar().catch((e) => { $("#sp-lista").innerHTML = `<p class="aviso">${esc(e.message)}</p>`; });
    return () => { vivo = false; };
  }
  Painel.modulos.suporte = { render };
})();
