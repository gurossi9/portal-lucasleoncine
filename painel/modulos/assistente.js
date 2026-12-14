/* Módulo "Assistente" (fase 11): conversa com números reais do gabinete, leitura de PDF/planilha (lançar demandas em lote)
   e ações que só acontecem depois de Confirmar (e podem ser desfeitas).
   Rotas: #/assistente · #/assistente/12 (conversa). Pergunta pronta: sessionStorage "assistente.pergunta". */
(function () {
  "use strict";
  const { $, esc, fmt, dataBR, api, post, toast } = Painel;
  const URL_A = "/api/painel/assistente";
  const FONTES = { contar_demandas: "demandas", listar_demandas: "demandas", demandas_paradas: "demandas", detalhar_demanda: "demanda",
    numeros_municipes: "munícipes", agenda: "agenda", na_camara: "Câmara", emendas: "emendas", prestacao_de_contas: "prestação de contas", arquivo: "arquivo enviado" };

  /** Markdown simples e seguro: escapa tudo e só depois aplica negrito, itálico, listas e links de protocolo. */
  function texto(t) {
    const linhas = esc(t).split("\n");
    let html = "", lista = false;
    for (const l of linhas) {
      const item = /^\s*[-•]\s+(.*)$/.exec(l);
      if (item && !lista) { html += "<ul>"; lista = true; }
      if (!item && lista) { html += "</ul>"; lista = false; }
      html += item ? `<li>${item[1]}</li>` : l.trim() ? `<p>${l}</p>` : "";
    }
    if (lista) html += "</ul>";
    html = html.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/(^|[\s(>])_(.+?)_(?=[\s).,<]|$)/g, "$1<em>$2</em>");
    if (Painel.pode("demandas")) html = html.replace(/\b([A-Z]{2}-\d{4}-\d{6})\b/g, '<a href="#/demandas/$1">$1</a>');
    return html;
  }

  function render(container, ctx) {
    const est = { vivo: true, conversa: ctx.params[0] ? Number(ctx.params[0]) : null, info: null, enviando: false, selecao: {} };
    container.innerHTML = `<h1 class="titulo-pagina">${esc(ctx.nome)}</h1>
      <div class="as-layout">
        <aside class="as-lado cartao">
          <button class="btn as-nova" type="button" id="as-nova">Nova conversa</button>
          <ul class="as-conversas" id="as-conversas"></ul>
          <p class="dica" id="as-retencao"></p>
        </aside>
        <section class="as-chat cartao" aria-label="Conversa">
          <header class="as-topo"><span id="as-modo" class="dica"></span></header>
          <div class="as-mensagens" id="as-mensagens" aria-live="polite"></div>
          <form class="as-compor" id="as-form">
            <label class="btn btn--sec as-clipe" id="as-clipe" title="Enviar PDF ou planilha (abaixo-assinado, lista de pedidos)" hidden>
              <span aria-hidden="true">📎</span><span class="sr">Anexar arquivo</span><input type="file" id="as-arquivo" accept=".pdf,.xlsx,.csv,.txt" hidden></label>
            <textarea id="as-texto" rows="1" maxlength="4000" placeholder="Pergunte sobre demandas, bairros, agenda, Câmara, emendas…" aria-label="Pergunta"></textarea>
            <button class="btn" type="submit" id="as-enviar">Enviar</button>
          </form>
        </section>
      </div>`;
    $("#topo-acoes").innerHTML = "";
    const lista = $("#as-mensagens");

    async function carregarInicio() {
      est.info = await api(URL_A);
      if (!est.vivo) return;
      const ia = est.info.ia;
      $("#as-modo").innerHTML = ia.ativa ? `IA ligada (${esc(ia.provedor)}) · números consultados no banco do gabinete`
        : "Modo automático (IA desligada): entendo perguntas diretas · números do banco do gabinete";
      $("#as-retencao").textContent = `Conversas ficam guardadas por ${est.info.retencao_dias} dias e só você as vê.`;
      $("#as-clipe").hidden = !(est.info.pode_importar && Painel.pode("assistente", "criar"));
      if (!Painel.pode("assistente", "criar")) { $("#as-texto").disabled = true; $("#as-enviar").disabled = true; $("#as-texto").placeholder = "Seu perfil só pode ver conversas."; }
      conversas();
    }

    function conversas() {
      const l = est.info?.conversas || [];
      $("#as-conversas").innerHTML = l.map((c) => `<li><a href="#/assistente/${c.id}" ${c.id === est.conversa ? 'aria-current="page"' : ""}>${esc(c.titulo)}</a>
        <small class="dica">${dataBR(c.atualizado_em)}</small><button type="button" class="link as-apagar" data-apagar="${c.id}" aria-label="Apagar conversa ${esc(c.titulo)}">apagar</button></li>`).join("")
        || '<li class="vazio">Nenhuma conversa ainda.</li>';
      document.querySelectorAll("[data-apagar]").forEach((b) => b.addEventListener("click", async () => {
        const r = await Painel.dialogo({ titulo: "Apagar conversa", html: "<p>Apagar esta conversa? As ações já confirmadas continuam valendo.</p>",
          botoes: [{ valor: "cancelar", texto: "Cancelar", classe: "btn--sec", submit: false }, { valor: "ok", texto: "Apagar", classe: "btn--perigo" }] });
        if (r.valor !== "ok") return;
        await post(`${URL_A}/conversas/${b.dataset.apagar}`, {}, "DELETE").catch((e) => toast(e.message));
        if (Number(b.dataset.apagar) === est.conversa) { location.hash = "#/assistente"; return; }
        await carregarInicio();
      }));
    }

    function boasVindas() {
      const i = est.info;
      lista.innerHTML = `<div class="as-boas-vindas">
        <h2>Como posso ajudar?</h2>
        <p class="dica">Pergunto ao banco do gabinete e respondo com números reais. Ações (lançar demandas, mudar etapa) só acontecem depois que você confirmar.</p>
        ${i?.paradas ? `<p><button type="button" class="chip as-sug" data-sug="O que está parado há mais de 15 dias?">⚠ ${fmt.format(i.paradas)} demanda(s) parada(s) há 15+ dias</button></p>` : ""}
        <div class="as-sugestoes">${(i?.sugestoes || []).map((s) => `<button type="button" class="chip as-sug" data-sug="${esc(s)}">${esc(s)}</button>`).join("")}</div>
        ${i?.pode_importar ? '<p class="dica">Tem um abaixo-assinado ou lista de pedidos? Use o 📎 para enviar o PDF ou a planilha.</p>' : ""}
      </div>`;
      lista.querySelectorAll(".as-sug").forEach((b) => b.addEventListener("click", () => perguntar(b.dataset.sug)));
    }

    async function abrir() {
      if (!est.conversa) { boasVindas(); return; }
      try {
        const r = await api(`${URL_A}/conversas/${est.conversa}`);
        if (!est.vivo) return;
        lista.innerHTML = "";
        r.mensagens.forEach(mostrar);
        rolar();
      } catch (e) { lista.innerHTML = `<p class="aviso">${esc(e.message)}</p>`; }
    }

    const rolar = () => { lista.scrollTop = lista.scrollHeight; };

    function mostrar(m) {
      const el = document.createElement("div");
      el.className = `as-msg as-msg--${m.papel}`;
      el.dataset.id = m.id;
      const fontes = [...new Set((m.fontes || []).map((f) => FONTES[f]).filter(Boolean))];
      el.innerHTML = `<div class="as-balao">${texto(m.texto)}</div>
        ${m.papel === "assistente" && (fontes.length || m.modo) ? `<small class="as-fonte">${fontes.length ? `Consultou: ${esc(fontes.join(", "))}` : ""}${m.modo === "automatico" ? `${fontes.length ? " · " : ""}modo automático` : ""}</small>` : ""}`;
      for (const c of m.cartoes || []) el.append(cartao(c));
      lista.append(el);
    }

    /* ----------------------------- Cartões ----------------------------- */
    function cartao(c) {
      const div = document.createElement("div");
      div.className = "as-cartao";
      if (c.tipo === "resposta") {
        div.innerHTML = `<label>Mensagem para o cidadão (${esc(c.protocolo)})<textarea rows="5" maxlength="1500">${esc(c.texto)}</textarea></label>
          <div class="linha-botoes"><button type="button" class="btn btn--sec" data-copiar>Copiar</button>
          ${c.whatsapp ? '<a class="btn btn--verde" target="_blank" rel="noopener" data-wa>Abrir no WhatsApp</a>' : '<span class="dica">Sem WhatsApp do cidadão nesta demanda.</span>'}</div>`;
        const ta = div.querySelector("textarea"), wa = div.querySelector("[data-wa]");
        const link = () => { if (wa) wa.href = c.whatsapp.replace(/\?text=.*$/, "") + "?text=" + encodeURIComponent(ta.value); };
        link(); ta.addEventListener("input", link);
        div.querySelector("[data-copiar]").addEventListener("click", () => navigator.clipboard?.writeText(ta.value).then(() => toast("Mensagem copiada", "ok"), () => toast("Não foi possível copiar")));
        return div;
      }
      if (c.tipo === "acao") desenharAcao(div, c.acao);
      return div;
    }

    function desenharAcao(div, a) {
      const lote = a.tipo === "criar_demandas";
      const st = { proposta: "Aguardando sua confirmação", executada: "Feito", desfeita: "Desfeito", descartada: "Descartado" }[a.status];
      let corpo = `<p><strong>${esc(a.resumo)}</strong> <span class="selo selo--acao-${esc(a.status)}">${esc(st)}</span></p>`;
      if (lote && a.status === "proposta") {
        corpo += `<div class="form form--grade as-lote">
            <label>Assunto (tipo da demanda)<select data-tipo><option value="">Conforme cada pedido${a.dados.tipos?.length ? ` (${esc(a.dados.tipos.join(", "))})` : ""}</option></select></label>
            <label>Bairro (para quem não informou)<input data-bairro maxlength="80" value="${esc(a.dados.bairro_sugerido || "")}" list="as-bairros"></label></div>
          <p class="dica" data-sel>${fmt.format(a.dados.total)} pedido(s) selecionado(s)${a.dados.com_aviso ? ` · ${fmt.format(a.dados.com_aviso)} com informação faltando` : ""}.</p>`;
      }
      if (a.status === "executada" || a.status === "desfeita") {
        const r = a.resultado || {};
        if (lote) {
          corpo += `<p class="dica">${a.status === "executada" ? `Criadas: ${(r.criadas || []).map((x) => Painel.pode("demandas") ? `<a href="#/demandas/${esc(x.protocolo)}">${esc(x.protocolo)}</a>` : esc(x.protocolo)).join(", ")}` : ""}
            ${r.falhas?.length ? `<br>${fmt.format(r.falhas.length)} não lançada(s): ${esc(r.falhas.slice(0, 3).map((f) => `#${f.n} ${f.erro}`).join("; "))}` : ""}
            ${r.desfeito ? `<br>Desfeito: ${fmt.format(r.desfeito.apagadas.length)} apagada(s)${r.desfeito.mantidas.length ? `, ${fmt.format(r.desfeito.mantidas.length)} mantida(s) porque já foram mexidas (${esc(r.desfeito.mantidas.join(", "))})` : ""}.` : ""}</p>`;
        } else if (r.desfeito) corpo += `<p class="dica">Voltou para a etapa anterior.</p>`;
      }
      const botoes = [];
      if (a.status === "proposta") {
        botoes.push('<button type="button" class="btn" data-acao="confirmar">Confirmar</button>');
        if (lote) botoes.push('<button type="button" class="btn btn--sec" data-acao="lista">Ver lista</button>');
        botoes.push('<button type="button" class="btn btn--sec" data-acao="descartar">Descartar</button>');
      }
      if (a.pode_desfazer) botoes.push('<button type="button" class="btn btn--sec" data-acao="desfazer">Desfazer</button>');
      div.innerHTML = corpo + (botoes.length ? `<div class="linha-botoes">${botoes.join("")}</div>` : "") + '<datalist id="as-bairros"></datalist>';
      if (lote && a.status === "proposta") {
        Painel.catalogo().then((cat) => { const s = div.querySelector("[data-tipo]"); cat?.tipos.filter((t) => t.ativo).forEach((t) => s.add(new Option(t.nome, t.id))); }).catch(() => {});
      }
      div.querySelectorAll("[data-acao]").forEach((b) => b.addEventListener("click", () => agir(div, a, b.dataset.acao, b)));
    }

    async function agir(div, a, acao, botao) {
      if (acao === "lista") return verLista(div, a);
      if (acao === "desfazer") {
        const r = await Painel.dialogo({ titulo: "Desfazer", html: a.tipo === "criar_demandas"
            ? "<p>Apagar as demandas lançadas por esta ação? As que alguém já mexeu (mudou etapa, anotou) ficam, e eu aviso quais.</p>"
            : "<p>Voltar a demanda para a etapa anterior?</p>",
          botoes: [{ valor: "cancelar", texto: "Cancelar", classe: "btn--sec", submit: false }, { valor: "ok", texto: "Desfazer" }] });
        if (r.valor !== "ok") return;
      }
      const corpo = {};
      if (acao === "confirmar" && a.tipo === "criar_demandas") {
        corpo.tipo_id = div.querySelector("[data-tipo]")?.value || undefined;
        corpo.bairro = div.querySelector("[data-bairro]")?.value.trim() || undefined;
        if (est.selecao[a.id]) corpo.selecionados = [...est.selecao[a.id]];
      }
      botao.disabled = true;
      try {
        const n = await post(`${URL_A}/acoes/${a.id}/${acao}`, corpo);
        desenharAcao(div, { ...n, dados: a.dados, pode_desfazer: n.status === "executada" });
        toast({ confirmar: "Feito", desfazer: "Desfeito", descartar: "Descartado" }[acao], "ok");
      } catch (e) { toast(e.message); botao.disabled = false; }
    }

    async function verLista(div, a) {
      let completa;
      try { completa = await api(`${URL_A}/acoes/${a.id}`); } catch (e) { toast(e.message); return; }
      const itens = completa.dados.itens;
      const marcados = est.selecao[a.id] || new Set(itens.map((i) => i.n));
      const r = await Painel.dialogo({ titulo: `Pedidos encontrados (${itens.length})`,
        html: `<p class="dica">Desmarque o que não deve virar demanda. CPF, RG e assinaturas do arquivo não são guardados.</p>
          <div class="tabela-rolagem as-tabela"><table class="tabela"><thead><tr><th><input type="checkbox" data-todos checked aria-label="Marcar todos"></th><th>#</th><th>Nome</th><th>Telefone</th><th>Bairro</th><th>Endereço</th><th>Pedido</th></tr></thead>
          <tbody>${itens.map((i) => `<tr><td><input type="checkbox" data-n="${i.n}" ${marcados.has(i.n) ? "checked" : ""} aria-label="Incluir ${esc(i.nome || "#" + i.n)}"></td><td>${i.n}</td>
            <td>${esc(i.nome || "—")}</td><td>${esc(i.telefone || "—")}</td><td>${esc(i.bairro || "—")}</td><td>${esc(i.endereco || "—")}</td>
            <td><small>${esc(i.descricao.slice(0, 120))}${i.descricao.length > 120 ? "…" : ""}</small>${i.avisos.length ? `<br><span class="selo selo--atencao">${esc(i.avisos.join(", "))}</span>` : ""}</td></tr>`).join("")}</tbody></table></div>`,
        botoes: [{ valor: "cancelar", texto: "Cancelar", classe: "btn--sec", submit: false }, { valor: "ok", texto: "Usar seleção" }],
        aoAbrir(dlg) {
          dlg.classList.add("dialogo--largo");
          dlg.querySelector("[data-todos]").addEventListener("change", (e) => dlg.querySelectorAll("[data-n]").forEach((c) => (c.checked = e.target.checked)));
          dlg.querySelector("form").addEventListener("submit", () => { est.selecao[a.id] = new Set([...dlg.querySelectorAll("[data-n]:checked")].map((c) => Number(c.dataset.n))); });
        },
      });
      if (r.valor === "ok") {
        const n = est.selecao[a.id]?.size ?? itens.length;
        const p = div.querySelector("[data-sel]");
        if (p) p.textContent = `${fmt.format(n)} de ${fmt.format(itens.length)} pedido(s) selecionado(s).`;
      }
    }

    /* ----------------------------- Enviar ----------------------------- */
    function pensando(liga) {
      $("#as-pensando")?.remove();
      if (liga) { lista.insertAdjacentHTML("beforeend", '<div class="as-msg as-msg--assistente" id="as-pensando"><div class="as-balao as-pensando"><span></span><span></span><span></span> Consultando…</div></div>'); rolar(); }
    }

    async function perguntar(t) {
      t = String(t || "").trim();
      if (!t || est.enviando) return;
      est.enviando = true; $("#as-enviar").disabled = true;
      if (!est.conversa) lista.innerHTML = "";
      mostrar({ id: 0, papel: "usuario", texto: t });
      $("#as-texto").value = ""; ajustar();
      pensando(true);
      try {
        const r = await post(`${URL_A}/mensagens`, { conversa_id: est.conversa, texto: t });
        if (!est.vivo) return;
        pensando(false);
        lista.querySelector('.as-msg[data-id="0"]')?.remove();
        r.novas.forEach(mostrar); rolar();
        if (!est.conversa) { est.conversa = r.conversa.id; history.replaceState(null, "", `#/assistente/${r.conversa.id}`); carregarInicio(); }
      } catch (e) { pensando(false); toast(e.message); }
      finally { est.enviando = false; $("#as-enviar").disabled = false; $("#as-texto").focus(); }
    }

    async function enviarArquivo(arq) {
      if (!arq || est.enviando) return;
      est.enviando = true;
      if (!est.conversa) lista.innerHTML = "";
      mostrar({ id: 0, papel: "usuario", texto: `📎 ${arq.name}` });
      pensando(true);
      const fd = new FormData();
      fd.append("arquivo", arq);
      if (est.conversa) fd.append("conversa_id", est.conversa);
      try {
        const r = await Painel.enviar(`${URL_A}/arquivo`, fd);
        pensando(false);
        lista.querySelector('.as-msg[data-id="0"]')?.remove();
        r.novas.forEach(mostrar); rolar();
        if (!est.conversa) { est.conversa = r.conversa.id; history.replaceState(null, "", `#/assistente/${r.conversa.id}`); carregarInicio(); }
      } catch (e) { pensando(false); lista.querySelector('.as-msg[data-id="0"]')?.remove(); toast(e.message); if (!est.conversa) boasVindas(); }
      finally { est.enviando = false; $("#as-arquivo").value = ""; }
    }

    const ajustar = () => { const t = $("#as-texto"); t.style.height = "auto"; t.style.height = Math.min(t.scrollHeight, 160) + "px"; };
    $("#as-texto").addEventListener("input", ajustar);
    $("#as-texto").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); perguntar($("#as-texto").value); } });
    $("#as-form").addEventListener("submit", (e) => { e.preventDefault(); perguntar($("#as-texto").value); });
    $("#as-arquivo").addEventListener("change", (e) => enviarArquivo(e.target.files[0]));
    $("#as-nova").addEventListener("click", () => { location.hash = "#/assistente"; if (!est.conversa) { boasVindas(); $("#as-texto").focus(); } });

    carregarInicio().then(abrir).then(() => {
      let pronta = null;
      try { pronta = sessionStorage.getItem("assistente.pergunta"); sessionStorage.removeItem("assistente.pergunta"); } catch { /* ok */ }
      if (pronta) { est.conversa = null; history.replaceState(null, "", "#/assistente"); perguntar(pronta); }
    }).catch((e) => { lista.innerHTML = `<p class="aviso">${esc(e.message)}</p>`; });
    return () => { est.vivo = false; };
  }

  /** Atalho usado na ficha da demanda: abre o Assistente já com a pergunta. */
  Painel.perguntarAssistente = (pergunta) => {
    try { sessionStorage.setItem("assistente.pergunta", pergunta); } catch { /* ok */ }
    location.hash = "#/assistente";
  };

  Painel.modulos.assistente = { render };
})();
