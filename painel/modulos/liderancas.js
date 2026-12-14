/* Lideranças (fase 7), aba do módulo Mapa: #/mapa/liderancas e #/mapa/liderancas/12.
   Quem a liderança trouxe ao gabinete = munícipes com "indicado por" apontando para ela. */
(function () {
  "use strict";
  const { $, esc, fmt, dataBR, debounce, api, post, toast } = Painel;
  const URL_L = "/api/painel/liderancas";
  const lerMapa = (k) => { try { const v = JSON.parse(localStorage.getItem("mapa." + k)); localStorage.removeItem("mapa." + k); return v; } catch { return null; } };

  function liderancas(container, ctx, id) {
    if (id) return telaFicha(container, ctx, id);
    return telaLista(container, ctx);
  }
  Painel.liderancas = liderancas;

  /* ----------------------------- Lista ----------------------------- */
  function telaLista(container, ctx) {
    let vivo = true;
    container.innerHTML = `<h1 class="titulo-pagina">${esc(ctx.nome)}</h1>${Painel.mapaAbas("lid")}
      <p class="dica">Lideranças locais: quem atua em cada região e quem cada uma trouxe ao gabinete (munícipes "indicados por").</p>
      <section class="filtros" aria-label="Filtros de lideranças">
        <label class="filtros__busca">Buscar<input type="search" id="lf-busca" placeholder="Nome, bairro, região…"></label>
        <label>Bairro / região<input id="lf-bairro" list="lf-bairros" placeholder="Todos"></label><datalist id="lf-bairros"></datalist>
        <label class="inline"><input type="checkbox" id="lf-inativas"> Mostrar inativas</label>
      </section>
      <section class="cartao cartao--largo"><div class="tabela-rolagem"><table class="lista">
        <thead><tr><th>Nome</th><th>Bairro</th><th>Atua em</th><th>Pessoas trazidas</th><th>Demandas dessas pessoas</th></tr></thead>
        <tbody id="l-linhas"><tr><td colspan="5" class="vazio">Carregando…</td></tr></tbody></table></div></section>`;
    $("#topo-acoes").innerHTML = (Painel.pode("liderancas", "exportar") ? '<a class="btn btn--sec" id="l-csv" href="#">Exportar CSV</a>' : "") +
      (Painel.pode("liderancas", "criar") ? '<button class="btn" type="button" id="l-nova">Nova liderança</button>' : "");
    const bairro = lerMapa("lid.bairro");
    if (bairro) $("#lf-bairro").value = bairro;
    const filtros = () => {
      const p = new URLSearchParams();
      if ($("#lf-busca").value.trim()) p.set("busca", $("#lf-busca").value.trim());
      if ($("#lf-bairro").value.trim()) p.set("bairro", $("#lf-bairro").value.trim());
      if ($("#lf-inativas").checked) p.set("ativos", "todos");
      return p;
    };
    async function carregar() {
      const r = await api(`${URL_L}?${filtros()}`);
      if (!vivo) return;
      $("#l-linhas").innerHTML = r.itens.map((l) => `<tr data-id="${l.id}" tabindex="0">
          <td><strong>${esc(l.nome)}</strong>${l.ativo ? "" : ' <span class="selo">inativa</span>'}${l.demo ? ' <span class="selo selo--demo">exemplo</span>' : ""}<br><small class="dica">${esc(l.telefone_formatado || "")}</small></td>
          <td>${esc(l.bairro || "—")}</td><td>${esc(l.regioes.join(", ") || "—")}</td>
          <td>${fmt.format(l.trazidos)}</td><td>${fmt.format(l.demandas)}${l.demandas_abertas ? ` <small class="dica">(${fmt.format(l.demandas_abertas)} em aberto)</small>` : ""}</td></tr>`).join("")
        || '<tr><td colspan="5" class="vazio">Nenhuma liderança cadastrada ainda.</td></tr>';
      document.querySelectorAll("#l-linhas tr[data-id]").forEach((tr) => {
        const ir = () => (location.hash = "#/mapa/liderancas/" + tr.dataset.id);
        tr.addEventListener("click", ir); tr.addEventListener("keydown", (e) => e.key === "Enter" && ir());
      });
    }
    $("#lf-busca").addEventListener("input", debounce(carregar, 300));
    $("#lf-bairro").addEventListener("change", carregar);
    $("#lf-inativas").addEventListener("change", carregar);
    $("#l-csv")?.addEventListener("click", (e) => { e.preventDefault(); location.href = `${URL_L}.csv?${filtros()}`; });
    $("#l-nova")?.addEventListener("click", () => editar(null).then((l) => l && (location.hash = "#/mapa/liderancas/" + l.id)));
    api("/api/painel/mapa").then((d) => { $("#lf-bairros").innerHTML = d.bairros.map((b) => `<option value="${esc(b.nome)}">`).join(""); }).catch(() => {});
    carregar().catch((e) => toast(e.message));
    return () => { vivo = false; };
  }

  /* ----------------------------- Cadastro ----------------------------- */
  function campos(l = {}) {
    return `<div class="form form--grade">
      <label class="span-2">Nome<input name="nome" required minlength="3" maxlength="120" value="${esc(l.nome || "")}"></label>
      <label>Telefone / WhatsApp<input name="telefone" inputmode="tel" maxlength="20" value="${esc(l.telefone_formatado || "")}"></label>
      <label>E-mail<input name="email" type="email" maxlength="120" value="${esc(l.email || "")}"></label>
      <label class="span-2">Endereço<input name="endereco" maxlength="200" value="${esc(l.endereco || "")}" placeholder="Rua, número (para o ponto no mapa)"></label>
      <label>Bairro<input name="bairro" maxlength="80" list="ld-bairros" value="${esc(l.bairro || "")}"></label>
      <label>Atua em (bairros, separados por vírgula)<input name="regioes" maxlength="800" value="${esc((l.regioes || []).join(", "))}"></label>
      <label class="span-2">Observações<textarea name="observacoes" rows="3" maxlength="2000">${esc(l.observacoes || "")}</textarea></label>
      ${l.id ? `<label class="inline span-2"><input type="checkbox" name="ativo" ${l.ativo ? "checked" : ""}> Liderança ativa</label>` : ""}
      <datalist id="ld-bairros"></datalist>
    </div>`;
  }

  function editar(l) {
    return new Promise((fim) => Painel.dialogo({
      titulo: l ? `Editar ${l.nome}` : "Nova liderança", html: campos(l || {}),
      botoes: [{ valor: "cancelar", texto: "Cancelar", classe: "btn--sec", submit: false }, { valor: "ok", texto: "Salvar" }],
      aoAbrir(dlg) {
        const form = dlg.querySelector("form");
        api("/api/painel/mapa").then((d) => { const dl = dlg.querySelector("#ld-bairros"); if (dl) dl.innerHTML = d.bairros.map((b) => `<option value="${esc(b.nome)}">`).join(""); }).catch(() => {});
        dlg.addEventListener("close", () => fim(null));
        form.addEventListener("submit", async (e) => {
          if (e.submitter && e.submitter.value !== "ok") return;
          e.preventDefault();
          const f = Object.fromEntries(new FormData(form));
          f.regioes = String(f.regioes || "").split(",").map((x) => x.trim()).filter(Boolean);
          if (l) f.ativo = form.querySelector('[name="ativo"]').checked;
          try {
            const r = l ? await post(`${URL_L}/${l.id}`, f, "PATCH") : await post(URL_L, f);
            fim(r); dlg.close("ok"); toast("Liderança salva", "ok");
          } catch (err) { toast(err.message); }
        });
      },
    }));
  }

  /* ----------------------------- Ficha ----------------------------- */
  function telaFicha(container, ctx, id) {
    let vivo = true;
    const carregar = async () => {
      const l = await api(`${URL_L}/${id}`);
      if (!vivo) return;
      document.title = `${l.nome} | Lideranças`;
      const podeEditar = Painel.pode("liderancas", "editar");
      $("#topo-acoes").innerHTML = (l.telefone ? `<a class="btn btn--verde" href="https://wa.me/${esc(l.telefone)}" target="_blank" rel="noopener">WhatsApp</a>` : "") +
        (l.latitude != null && Painel.pode("mapa") ? '<button class="btn btn--sec" type="button" id="lf-mapa">Ver no mapa</button>' : "") +
        (podeEditar ? '<button class="btn btn--sec" type="button" id="lf-editar">Editar</button>' : "") +
        (Painel.pode("liderancas", "excluir") ? '<button class="btn btn--sec btn--perigo" type="button" id="lf-excluir">Excluir</button>' : "");
      container.innerHTML = `<nav class="migalhas"><a href="#/mapa/liderancas">Lideranças</a> › <span>${esc(l.nome)}</span></nav>
        <h1 class="titulo-pagina">${esc(l.nome)} ${l.ativo ? "" : '<span class="selo">inativa</span>'} ${l.demo ? '<span class="selo selo--demo">exemplo</span>' : ""}</h1>
        <div class="ficha">
          <div class="ficha__principal">
            <section class="cartao"><header class="cartao__topo"><h2>Pessoas que trouxe ao gabinete</h2><span class="dica">${fmt.format(l.total_trazidos)}</span></header>
              ${podeEditar && Painel.pode("municipes") ? `<div class="linha-busca"><input type="search" id="lf-busca-mun" placeholder="Vincular munícipe: digite nome ou telefone…" autocomplete="off"><ul class="sugestoes" id="lf-sugestoes" hidden></ul></div>` : ""}
              <ul class="mini-lista">${l.trazidos.map((m) => `<li><a href="#/municipes/${m.id}">${esc(m.nome)}</a> <small class="dica">${esc(m.bairro || "")} · ${fmt.format(m.total_demandas)} demanda(s)</small>
                ${podeEditar ? `<button type="button" class="link" data-tirar="${m.id}" aria-label="Desvincular ${esc(m.nome)}">desvincular</button>` : ""}</li>`).join("") || '<li class="vazio">Ninguém vinculado ainda.</li>'}</ul></section>
            <section class="cartao"><header class="cartao__topo"><h2>Demandas dessas pessoas</h2><span class="dica">${fmt.format(l.demandas)} · ${fmt.format(l.demandas_abertas)} em aberto</span></header>
              <ul class="mini-lista">${l.demandas_lista.map((d) => `<li><a href="#/demandas/${esc(d.protocolo)}"><span class="protocolo">${esc(d.protocolo)}</span> ${esc(d.titulo || "")}</a>
                <small class="dica">${esc(d.bairro)} · ${dataBR(d.criado_em)}</small></li>`).join("") || '<li class="vazio">Nenhuma demanda.</li>'}</ul></section>
          </div>
          <aside class="ficha__lado">
            <section class="cartao"><header class="cartao__topo"><h2>Dados</h2></header>
              <dl class="dados">
                <dt>Telefone</dt><dd>${esc(l.telefone_formatado || "—")}</dd>
                <dt>E-mail</dt><dd>${esc(l.email || "—")}</dd>
                <dt>Endereço</dt><dd>${esc([l.endereco, l.bairro].filter(Boolean).join(" — ") || "—")}</dd>
                <dt>Atua em</dt><dd>${esc(l.regioes.join(", ") || "—")}</dd>
                <dt>Munícipe</dt><dd>${l.municipe ? `<a href="#/municipes/${l.municipe.id}">${esc(l.municipe.nome)}</a>` : "—"}</dd>
                <dt>No mapa</dt><dd>${l.latitude != null ? (l.geo_origem === "geocodificado" ? "ponto aproximado (pelo endereço)" : "sim") : "ainda sem ponto"}</dd>
                ${l.observacoes ? `<dt>Observações</dt><dd class="pre">${esc(l.observacoes)}</dd>` : ""}
              </dl></section>
          </aside>
        </div>`;
      $("#lf-editar")?.addEventListener("click", () => editar(l).then((r) => r && carregar()));
      $("#lf-mapa")?.addEventListener("click", () => { try { localStorage.setItem("mapa.foco", JSON.stringify({ lat: l.latitude, lng: l.longitude })); } catch { /* ok */ } location.hash = "#/mapa"; });
      $("#lf-excluir")?.addEventListener("click", async () => {
        const r = await Painel.dialogo({ titulo: "Excluir liderança", html: `<p>Excluir <strong>${esc(l.nome)}</strong>? Os munícipes que ela trouxe continuam cadastrados, só sem esse vínculo. Para só pausar, edite e desmarque "ativa".</p>`,
          botoes: [{ valor: "cancelar", texto: "Cancelar", classe: "btn--sec", submit: false }, { valor: "ok", texto: "Excluir", classe: "btn--perigo" }] });
        if (r.valor !== "ok") return;
        try { await post(`${URL_L}/${l.id}`, {}, "DELETE"); toast("Liderança excluída", "ok"); location.hash = "#/mapa/liderancas"; } catch (e) { toast(e.message); }
      });
      document.querySelectorAll("[data-tirar]").forEach((b) => b.addEventListener("click", async () => {
        try { await post(`${URL_L}/${l.id}/municipes/${b.dataset.tirar}`, {}, "DELETE"); carregar(); } catch (e) { toast(e.message); }
      }));
      const busca = $("#lf-busca-mun"), sug = $("#lf-sugestoes");
      busca?.addEventListener("input", debounce(async () => {
        const t = busca.value.trim();
        if (t.length < 2) { sug.hidden = true; return; }
        const r = await api(`/api/painel/municipes?busca=${encodeURIComponent(t)}&limite=8`).catch(() => ({ linhas: [] }));
        const itens = (r.linhas || []).filter((m) => !m.anonimizado);
        sug.innerHTML = itens.map((m) => `<li><button type="button" data-mun="${m.id}">${esc(m.nome)} <small>${esc(m.bairro || "")} ${esc(m.telefone_formatado || "")}</small>
          ${m.indicado_por_lideranca_id && m.indicado_por_lideranca_id !== l.id ? '<small class="dica">(já ligado a outra liderança)</small>' : ""}</button></li>`).join("") || '<li class="dica">Ninguém encontrado.</li>';
        sug.hidden = false;
        sug.querySelectorAll("[data-mun]").forEach((b) => b.addEventListener("click", async () => {
          try { await post(`${URL_L}/${l.id}/municipes`, { municipe_id: Number(b.dataset.mun) }); toast("Munícipe vinculado", "ok"); carregar(); } catch (e) { toast(e.message); }
        }));
      }, 300));
    };
    carregar().catch((e) => { container.innerHTML = `<section class="cartao vazio-grande"><h1>Liderança não encontrada</h1><p>${esc(e.message)}</p><a class="btn btn--sec" href="#/mapa/liderancas">Voltar</a></section>`; });
    return () => { vivo = false; };
  }
})();
