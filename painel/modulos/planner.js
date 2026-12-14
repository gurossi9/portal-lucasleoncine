/* Módulo "Planner" (fase 8): páginas em blocos no estilo Notion.
   Rotas: #/planner (lista) · #/planner/12 (página)
   Atalhos no editor: "/" (tipos de bloco), "@" (citar munícipe), "#" (citar demanda ou documento),
   "# " "## " "- " "1. " "[] " "> " "---" no começo da linha, Enter (novo bloco), Shift+Enter (quebra de linha),
   Backspace no começo (junta com o anterior), Alt+↑/↓ (mover bloco).
   O texto guarda citações como @[rótulo](tipo:id); datas escritas (15/12/2026 às 14h) vão para a Agenda. */
(function () {
  "use strict";
  const { $, esc, dataBR, debounce, api, post, toast } = Painel;
  const URL_P = "/api/painel/planner";
  const RE_CIT = /@\[([^\]\n]{1,160})\]\((municipe|demanda|documento):(\d{1,10})\)/g;
  const TIPOS = [
    ["paragrafo", "Texto", "¶"], ["titulo1", "Título", "H1"], ["titulo2", "Subtítulo", "H2"], ["lista", "Lista", "•"],
    ["numerada", "Lista numerada", "1."], ["checklist", "Checklist", "☑"], ["citacao", "Citação", "❝"], ["tabela", "Tabela", "▦"], ["divisor", "Divisor", "—"],
  ];
  const NOME_TIPO = Object.fromEntries(TIPOS.map(([k, n]) => [k, n]));
  const LINK = { municipe: (id) => `#/municipes/${id}`, demanda: (id, r) => `#/demandas/${encodeURIComponent(r)}`, documento: (id) => `#/documentos/${id}` };
  const novoId = () => Math.random().toString(36).slice(2, 10);
  const textoPuro = (t) => String(t || "").replace(RE_CIT, (_, r) => r);

  function render(container, ctx) {
    const id = ctx.params[0];
    if (/^\d+$/.test(id || "")) return telaPagina(container, ctx, Number(id));
    return telaLista(container, ctx);
  }

  /* =============================== Lista =============================== */
  function telaLista(container, ctx) {
    let vivo = true;
    container.innerHTML = `<h1 class="titulo-pagina">${esc(ctx.nome)}</h1>
      <p class="dica">Atas, pautas, planos de visita e listas de pedidos. Cite munícipes com <kbd>@</kbd> e demandas ou documentos com <kbd>#</kbd>;
        datas escritas (ex.: 15/12/2026 às 14h) aparecem na Agenda; itens de checklist podem virar demanda.</p>
      <section class="filtros" aria-label="Filtros do planner">
        <label class="filtros__busca">Buscar<input type="search" id="pf-busca" placeholder="Título ou texto…"></label>
        <label>Modelo<select id="pf-modelo"><option value="">Todos</option></select></label>
        <label class="inline"><input type="checkbox" id="pf-arquivadas"> Arquivadas</label>
      </section>
      <div class="planner-cartoes" id="p-lista"><p class="dica">Carregando…</p></div>`;
    $("#topo-acoes").innerHTML = Painel.pode("planner", "criar") ? '<button class="btn" type="button" id="p-nova">Nova página</button>' : "";
    let modelos = [];
    const filtros = () => {
      const p = new URLSearchParams();
      if ($("#pf-busca").value.trim()) p.set("busca", $("#pf-busca").value.trim());
      if ($("#pf-modelo").value) p.set("modelo", $("#pf-modelo").value);
      if ($("#pf-arquivadas").checked) p.set("arquivadas", "1");
      return p;
    };
    async function carregar() {
      const r = await api(`${URL_P}?${filtros()}`);
      if (!vivo) return;
      $("#p-lista").innerHTML = r.itens.map((p) => `<a class="cartao planner-cartao" href="#/planner/${p.id}">
          <strong>${esc(p.titulo)}</strong>
          <span class="planner-cartao__meta">${p.modelo_nome ? `<span class="selo">${esc(p.modelo_nome)}</span>` : ""}${p.demo ? ' <span class="selo selo--demo">exemplo</span>' : ""}
            ${p.checklist.total ? `<span class="dica">☑ ${p.checklist.feitos}/${p.checklist.total}</span>` : ""}</span>
          <span class="planner-cartao__resumo">${esc(p.resumo || "Página em branco")}</span>
          <small class="dica">Atualizada ${dataBR(p.atualizado_em, true)}${p.editor ? ` por ${esc(p.editor)}` : ""}</small></a>`).join("")
        || `<section class="cartao vazio-grande"><h2>Nenhuma página ${$("#pf-arquivadas").checked ? "arquivada" : "ainda"}</h2>
            ${Painel.pode("planner", "criar") && !$("#pf-arquivadas").checked ? "<p>Comece por um modelo: ata de reunião, pauta, plano de visita ou lista de pedidos.</p>" : ""}</section>`;
    }
    $("#pf-busca").addEventListener("input", debounce(carregar, 300));
    $("#pf-modelo").addEventListener("change", carregar);
    $("#pf-arquivadas").addEventListener("change", carregar);
    $("#p-nova")?.addEventListener("click", () => novaPagina(modelos));
    api(`${URL_P}/modelos`).then((r) => { modelos = r.modelos; modelos.forEach((m) => $("#pf-modelo")?.add(new Option(m.nome, m.id))); }).catch(() => {});
    carregar().catch((e) => toast(e.message));
    return () => { vivo = false; };
  }

  async function novaPagina(modelos) {
    if (!modelos.length) modelos = (await api(`${URL_P}/modelos`)).modelos;
    const r = await Painel.dialogo({
      titulo: "Nova página",
      html: `<div class="planner-modelos">
        <label class="planner-modelo"><input type="radio" name="modelo" value="" checked><strong>Em branco</strong><small>Comece do zero.</small></label>
        ${modelos.map((m) => `<label class="planner-modelo"><input type="radio" name="modelo" value="${esc(m.id)}"><strong>${esc(m.nome)}</strong><small>${esc(m.descricao)}</small></label>`).join("")}
      </div>`,
      botoes: [{ valor: "cancelar", texto: "Cancelar", classe: "btn--sec", submit: false }, { valor: "ok", texto: "Criar página" }],
    });
    if (r.valor !== "ok") return;
    try {
      const p = await post(URL_P, { modelo: new FormData(r.form).get("modelo") || null });
      location.hash = `#/planner/${p.id}`;
    } catch (e) { toast(e.message); }
  }

  /* =============================== Texto rico (citações) =============================== */
  function htmlDoTexto(t) {
    let html = "", ultimo = 0;
    const s = String(t || "");
    for (const m of s.matchAll(RE_CIT)) {
      html += esc(s.slice(ultimo, m.index)).replace(/\n/g, "<br>");
      const [, rotulo, tipo, id] = m;
      html += `<a class="ref ref--${tipo}" contenteditable="false" data-ref="${tipo}:${id}" data-rotulo="${esc(rotulo)}" href="${LINK[tipo](id, rotulo)}">${tipo === "municipe" ? "@" : "#"}${esc(rotulo)}</a>`;
      ultimo = m.index + m[0].length;
    }
    html += esc(s.slice(ultimo)).replace(/\n/g, "<br>");
    return html;
  }
  /** DOM → texto com marcações. */
  function textoDoHtml(el) {
    let out = "";
    const andar = (no) => {
      for (const n of no.childNodes) {
        if (n.nodeType === 3) out += n.nodeValue.replace(/ /g, " ");
        else if (n.nodeType === 1) {
          if (n.dataset?.ref) { const [tipo, id] = n.dataset.ref.split(":"); out += `@[${n.dataset.rotulo.replace(/[\]\n]/g, " ")}](${tipo}:${id})`; }
          else if (n.tagName === "BR") out += "\n";
          else { if ((n.tagName === "DIV" || n.tagName === "P") && out && !out.endsWith("\n")) out += "\n"; andar(n); }
        }
      }
    };
    andar(el);
    return out.replace(/\n$/, "");
  }
  /** Tamanho "visível" até o cursor (citação conta como bloco único). */
  function offsetCursor(el) {
    const sel = getSelection();
    if (!sel.rangeCount) return 0;
    const r = sel.getRangeAt(0).cloneRange();
    r.selectNodeContents(el); r.setEnd(sel.getRangeAt(0).startContainer, sel.getRangeAt(0).startOffset);
    return r.toString().length;
  }
  function colocarCursor(el, pos = "fim") {
    el.focus();
    const sel = getSelection(), r = document.createRange();
    if (pos === "inicio") { r.setStart(el, 0); r.collapse(true); }
    else if (pos === "fim") { r.selectNodeContents(el); r.collapse(false); }
    else {
      let resta = pos, feito = false;
      const andar = (no) => {
        for (const n of no.childNodes) {
          if (feito) return;
          const tam = n.textContent.length;
          if (n.nodeType === 3 && resta <= tam) { r.setStart(n, resta); feito = true; return; }
          if (n.nodeType === 1 && n.dataset?.ref) { if (resta <= tam) { r.setStartAfter(n); feito = true; return; } resta -= tam; continue; }
          if (n.nodeType === 1) { andar(n); continue; }
          resta -= tam;
        }
      };
      andar(el);
      if (!feito) { r.selectNodeContents(el); r.collapse(false); } else r.collapse(true);
    }
    sel.removeAllRanges(); sel.addRange(r);
  }
  const noInicio = (el) => offsetCursor(el) === 0 && getSelection().isCollapsed;
  const noFim = (el) => offsetCursor(el) >= el.textContent.length && getSelection().isCollapsed;

  /* =============================== Página =============================== */
  function telaPagina(container, ctx, id) {
    const est = { vivo: true, pg: null, blocos: [], versao: 0, sujo: false, salvando: null, conflito: false, popup: null };
    let podeEditar = false;

    async function carregar() {
      const pg = await api(`${URL_P}/${id}`);
      if (!est.vivo) return;
      est.pg = pg; est.blocos = pg.blocos.length ? pg.blocos : [{ id: novoId(), tipo: "paragrafo", texto: "" }]; est.versao = pg.versao;
      podeEditar = Painel.pode("planner", "editar") && !pg.arquivada;
      document.title = `${pg.titulo} | Planner`;
      $("#topo-acoes").innerHTML = `<a class="btn btn--sec" href="${URL_P}/${id}/arquivo?formato=pdf" id="pp-pdf">PDF</a>
        <a class="btn btn--sec" href="${URL_P}/${id}/arquivo?formato=docx">Word</a>
        ${Painel.pode("planner", "editar") ? `<button class="btn btn--sec" type="button" id="pp-arquivar">${pg.arquivada ? "Desarquivar" : "Arquivar"}</button>` : ""}
        ${Painel.pode("planner", "excluir") ? '<button class="btn btn--sec btn--perigo" type="button" id="pp-excluir">Excluir</button>' : ""}`;
      container.innerHTML = `<nav class="migalhas"><a href="#/planner">Planner</a> › <span id="pp-migalha">${esc(pg.titulo)}</span></nav>
        ${pg.arquivada ? '<p class="aviso">Página arquivada: só leitura. Desarquive para editar.</p>' : ""}
        <div class="ficha planner">
          <div class="ficha__principal">
            <section class="cartao planner-folha">
              <div class="planner-topo"><input class="planner-titulo" id="pp-titulo" maxlength="160" value="${esc(pg.titulo)}" ${podeEditar ? "" : "readonly"} aria-label="Título da página">
                <span class="dica" id="pp-estado" aria-live="polite">${pg.modelo_nome ? esc(pg.modelo_nome) + " · " : ""}salva ${dataBR(pg.atualizado_em, true)}</span></div>
              <div class="planner-blocos" id="pp-blocos"></div>
              ${podeEditar ? '<button type="button" class="link planner-mais" id="pp-mais">+ Adicionar bloco</button>' : ""}
            </section>
          </div>
          <aside class="ficha__lado">
            <section class="cartao"><header class="cartao__topo"><h2>Ligações</h2></header><div id="pp-vinculos"></div></section>
            <section class="cartao"><header class="cartao__topo"><h2>Na agenda</h2></header><div id="pp-datas"></div></section>
            ${podeEditar ? `<section class="cartao planner-dicas"><header class="cartao__topo"><h2>Atalhos</h2></header>
              <ul><li><kbd>/</kbd> tipos de bloco</li><li><kbd>@</kbd> citar munícipe</li><li><kbd>#</kbd> citar demanda ou documento</li>
              <li><kbd># </kbd> título · <kbd>- </kbd> lista · <kbd>1. </kbd> numerada · <kbd>[] </kbd> checklist · <kbd>&gt; </kbd> citação</li>
              <li><kbd>Shift</kbd>+<kbd>Enter</kbd> quebra de linha · <kbd>Alt</kbd>+<kbd>↑/↓</kbd> mover bloco</li>
              <li>Escreva datas como 15/12/2026 às 14h para aparecerem na Agenda.</li></ul></section>` : ""}
          </aside>
        </div>`;
      desenhar(); lado();
      $("#pp-titulo").addEventListener("input", () => { $("#pp-migalha").textContent = $("#pp-titulo").value; sujar(); });
      $("#pp-mais")?.addEventListener("click", () => { const b = { id: novoId(), tipo: "paragrafo", texto: "" }; est.blocos.push(b); desenhar(); focar(b.id, "fim"); sujar(); });
      $("#pp-arquivar")?.addEventListener("click", async () => {
        try { await salvar(); const r = await post(`${URL_P}/${id}`, { arquivada: !pg.arquivada }, "PATCH"); toast(r.arquivada ? "Página arquivada" : "Página desarquivada", "ok"); carregar(); } catch (e) { toast(e.message); }
      });
      $("#pp-excluir")?.addEventListener("click", async () => {
        const r = await Painel.dialogo({ titulo: "Excluir página", html: `<p>Excluir <strong>${esc(pg.titulo)}</strong> de vez? As demandas criadas a partir dela continuam. Se quiser só tirar da lista, use Arquivar.</p>`,
          botoes: [{ valor: "cancelar", texto: "Cancelar", classe: "btn--sec", submit: false }, { valor: "ok", texto: "Excluir", classe: "btn--perigo" }] });
        if (r.valor !== "ok") return;
        try { est.sujo = false; await post(`${URL_P}/${id}`, {}, "DELETE"); toast("Página excluída", "ok"); location.hash = "#/planner"; } catch (e) { toast(e.message); }
      });
      $("#pp-pdf").addEventListener("click", async (e) => {
        e.preventDefault();
        await salvar().catch(() => {});
        const r = await fetch(e.currentTarget.href, { credentials: "same-origin" });
        if (!r.ok) { toast((await r.json().catch(() => ({}))).erro || "Não foi possível gerar o PDF."); return; }
        location.href = e.currentTarget.href;
      });
    }

    /* ---------- desenho ---------- */
    function htmlBloco(b, i) {
      const menu = podeEditar ? `<button type="button" class="pb__menu" data-menu aria-label="Opções do bloco (${esc(NOME_TIPO[b.tipo])})" title="Opções do bloco">⋮⋮</button>` : "";
      const edit = podeEditar ? 'contenteditable="true"' : "";
      const ph = { paragrafo: podeEditar ? "Escreva, ou / para escolher o tipo…" : "", titulo1: "Título", titulo2: "Subtítulo", lista: "Item", numerada: "Item", checklist: "Tarefa", citacao: "Citação" }[b.tipo] || "";
      let corpo;
      if (b.tipo === "divisor") corpo = "<hr>";
      else if (b.tipo === "tabela") {
        corpo = `<div class="tabela-rolagem"><table class="pb-tabela"><tbody>${b.linhas.map((l, li) => `<tr>${l.map((c, ci) =>
          `<td><div class="pb-edit pb-celula" ${edit} data-l="${li}" data-c="${ci}">${htmlDoTexto(c)}</div></td>`).join("")}</tr>`).join("")}</tbody></table></div>
          ${podeEditar ? `<div class="pb-tabela__acoes"><button type="button" class="link" data-tab="+l">+ linha</button><button type="button" class="link" data-tab="+c">+ coluna</button>
            <button type="button" class="link" data-tab="-l">− linha</button><button type="button" class="link" data-tab="-c">− coluna</button></div>` : ""}`;
      } else {
        const n = b.tipo === "numerada" ? (() => { let k = 1; for (let j = i - 1; j >= 0 && est.blocos[j].tipo === "numerada"; j--) k++; return k; })() : 0;
        const prefixo = b.tipo === "lista" ? '<span class="pb__marca">•</span>' : b.tipo === "numerada" ? `<span class="pb__marca">${n}.</span>`
          : b.tipo === "checklist" ? `<input type="checkbox" class="pb__check" ${b.feito ? "checked" : ""} ${podeEditar ? "" : "disabled"} aria-label="Concluído">` : "";
        const dem = b.tipo === "checklist" ? (b.demanda ? `<a class="selo selo--e-encaminhado pb__demanda" href="#/demandas/${esc(b.demanda.protocolo)}" title="Demanda criada a partir deste item">${esc(b.demanda.protocolo)}</a>`
          : podeEditar && Painel.pode("demandas", "criar") ? '<button type="button" class="link pb__virar" data-virar title="Registrar este item como demanda">virar demanda</button>' : "") : "";
        corpo = `${prefixo}<div class="pb-edit pb__texto" ${edit} data-ph="${esc(ph)}">${htmlDoTexto(b.texto)}</div>${dem}`;
      }
      return `<div class="pb pb--${b.tipo}${b.feito ? " pb--feito" : ""}" data-id="${b.id}">${menu}<div class="pb__corpo">${corpo}</div></div>`;
    }
    function desenhar() {
      const caixa = $("#pp-blocos");
      if (!caixa) return;
      caixa.innerHTML = est.blocos.map(htmlBloco).join("");
      caixa.querySelectorAll(".pb-edit").forEach((el) => { if (!el.textContent) el.classList.add("vazio"); });
    }
    const elBloco = (bid) => document.querySelector(`.pb[data-id="${bid}"]`);
    const blocoDe = (el) => est.blocos.find((b) => b.id === el.closest(".pb")?.dataset.id);
    function focar(bid, pos) { const el = elBloco(bid)?.querySelector(".pb-edit"); if (el) colocarCursor(el, pos); }

    /** Lê do DOM o texto de um bloco para o modelo. */
    function lerBloco(el) {
      const b = blocoDe(el);
      if (!b) return;
      if (el.classList.contains("pb-celula")) b.linhas[el.dataset.l][el.dataset.c] = textoDoHtml(el);
      else b.texto = textoDoHtml(el);
      el.classList.toggle("vazio", !el.textContent);
    }

    /* ---------- salvar ---------- */
    const salvarDepois = debounce(() => salvar().catch(() => {}), 1200);
    function sujar() {
      if (!podeEditar || est.conflito) return;
      est.sujo = true; $("#pp-estado").textContent = "Alterações não salvas…"; salvarDepois();
    }
    async function salvar() {
      if (!est.sujo || est.conflito) return est.salvando;
      if (est.salvando) { await est.salvando; return salvar(); }
      est.sujo = false;
      $("#pp-estado").textContent = "Salvando…";
      est.salvando = (async () => {
        try {
          const r = await post(`${URL_P}/${id}`, { titulo: $("#pp-titulo")?.value ?? est.pg.titulo, blocos: est.blocos, versao: est.versao }, "PATCH");
          est.versao = r.versao; est.pg = { ...est.pg, ...r, blocos: est.blocos };
          if (est.vivo && $("#pp-estado")) { $("#pp-estado").textContent = `salva às ${new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`; lado(); }
        } catch (e) {
          if (e.status === 409) {
            est.conflito = true;
            const aviso = document.createElement("div");
            aviso.className = "aviso"; aviso.setAttribute("role", "alert");
            aviso.innerHTML = `${esc(e.message)} <button type="button" class="btn btn--sec" id="pp-recarregar">Recarregar a página</button>`;
            $(".planner-folha")?.prepend(aviso);
            $("#pp-recarregar")?.addEventListener("click", () => { est.conflito = false; carregar(); });
            $("#pp-estado").textContent = "Não salvo (conflito)";
          } else { est.sujo = true; $("#pp-estado").textContent = "Não salvo — tentando de novo…"; toast(e.message); setTimeout(() => salvar().catch(() => {}), 5000); }
          throw e;
        } finally { est.salvando = null; }
      })();
      return est.salvando;
    }

    /* ---------- painel lateral ---------- */
    function lado() {
      const v = est.pg.vinculos || [];
      const grupo = (tipo, titulo) => {
        const itens = v.filter((x) => x.tipo === tipo);
        return itens.length ? `<h3 class="planner-lado__titulo">${titulo}</h3><ul class="mini-lista">${itens.map((x) =>
          `<li><a href="${LINK[tipo](x.ref_id, x.protocolo)}">${esc(tipo === "demanda" ? `${x.protocolo || "#" + x.ref_id}${x.nome ? " · " + x.nome : ""}` : x.nome || `#${x.ref_id}`)}</a></li>`).join("")}</ul>` : "";
      };
      $("#pp-vinculos").innerHTML = (grupo("municipe", "Munícipes") + grupo("demanda", "Demandas") + grupo("documento", "Documentos"))
        || '<p class="dica">Nada citado ainda. Use @ e # no texto.</p>';
      const d = est.pg.datas || [];
      $("#pp-datas").innerHTML = d.length ? `<ul class="mini-lista">${d.map((x) => `<li><a href="#/agenda"><strong>${x.data.split("-").reverse().join("/")}${x.hora ? " às " + x.hora : ""}</strong></a><br><small>${esc(x.texto)}</small></li>`).join("")}</ul>`
        : '<p class="dica">Nenhuma data escrita na página.</p>';
    }

    /* ---------- edição ---------- */
    function mudarTipo(b, tipo) {
      const el = elBloco(b.id)?.querySelector(".pb__texto");
      if (el) b.texto = textoDoHtml(el);
      if (tipo === "tabela") { b.linhas = [[textoPuro(b.texto) || "", ""], ["", ""]]; delete b.texto; }
      else if (b.tipo === "tabela") { b.texto = b.linhas.map((l) => l.join(" | ")).join("\n"); delete b.linhas; }
      if (tipo === "divisor") delete b.texto;
      else if (b.texto === undefined && tipo !== "tabela") b.texto = "";
      b.tipo = tipo;
      if (tipo === "checklist") b.feito = !!b.feito;
      let alvo = b;
      if (tipo === "divisor" && est.blocos.at(-1) === b) { alvo = { id: novoId(), tipo: "paragrafo", texto: "" }; est.blocos.push(alvo); }
      desenhar(); focar(alvo.id, "fim"); sujar();
    }
    function mover(b, d) {
      const i = est.blocos.indexOf(b), j = i + d;
      if (j < 0 || j >= est.blocos.length) return;
      [est.blocos[i], est.blocos[j]] = [est.blocos[j], est.blocos[i]];
      desenhar(); focar(b.id, "fim"); sujar();
    }
    function remover(b) {
      const i = est.blocos.indexOf(b);
      est.blocos.splice(i, 1);
      if (!est.blocos.length) est.blocos.push({ id: novoId(), tipo: "paragrafo", texto: "" });
      desenhar(); focar(est.blocos[Math.max(0, i - 1)].id, "fim"); sujar();
    }

    const ATALHOS = [[/^#\s$/, "titulo1"], [/^##\s$/, "titulo2"], [/^[-*]\s$/, "lista"], [/^1[.)]\s$/, "numerada"], [/^\[\s?\]\s$/, "checklist"], [/^>\s$/, "citacao"], [/^---$/, "divisor"]];

    function aoDigitar(e) {
      const el = e.target.closest(".pb-edit");
      if (!el) return;
      const b = blocoDe(el);
      if (el.classList.contains("pb__texto")) {
        const t = el.textContent.replace(/ /g, " ");
        const atalho = ATALHOS.find(([re, tipo]) => re.test(t) && tipo !== b.tipo);
        if (atalho) { el.textContent = ""; b.texto = ""; mudarTipo(b, atalho[1]); return; }
        if (t === "/") { abrirMenuTipos(el, b, true); }
      }
      lerBloco(el);
      verificarCitacao(el);
      sujar();
    }

    function aoTeclar(e) {
      if (est.popup && ["ArrowDown", "ArrowUp", "Enter", "Escape", "Tab"].includes(e.key)) { teclaPopup(e); return; }
      const el = e.target.closest(".pb-edit");
      if (!el) return;
      const b = blocoDe(el), i = est.blocos.indexOf(b);
      if (el.classList.contains("pb-celula")) {
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          const l = Number(el.dataset.l) + 1, c = Number(el.dataset.c);
          if (l >= b.linhas.length) { b.linhas.push(b.linhas[0].map(() => "")); desenhar(); sujar(); }
          colocarCursor(elBloco(b.id).querySelector(`.pb-celula[data-l="${l}"][data-c="${c}"]`), "fim");
        }
        return;
      }
      if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) { e.preventDefault(); lerBloco(el); mover(b, e.key === "ArrowUp" ? -1 : 1); return; }
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        lerBloco(el);
        const listas = ["lista", "numerada", "checklist"];
        if (listas.includes(b.tipo) && !el.textContent.trim()) { mudarTipo(b, "paragrafo"); return; }
        // divide no cursor: o que está depois vai para o bloco novo
        const sel = getSelection(), r = sel.getRangeAt(0);
        r.deleteContents();
        const resto = document.createRange(); resto.setStart(r.startContainer, r.startOffset); resto.setEnd(el, el.childNodes.length);
        const frag = resto.extractContents(), tmp = document.createElement("div"); tmp.append(frag);
        b.texto = textoDoHtml(el);
        const novo = { id: novoId(), tipo: listas.includes(b.tipo) ? b.tipo : "paragrafo", texto: textoDoHtml(tmp) };
        if (novo.tipo === "checklist") novo.feito = false;
        est.blocos.splice(i + 1, 0, novo);
        desenhar(); focar(novo.id, "inicio"); sujar();
        return;
      }
      if (e.key === "Backspace" && noInicio(el)) {
        if (b.tipo !== "paragrafo" && b.tipo !== "tabela") { e.preventDefault(); lerBloco(el); mudarTipo(b, "paragrafo"); focar(b.id, "inicio"); return; }
        const ant = est.blocos[i - 1];
        if (!ant) return;
        e.preventDefault(); lerBloco(el);
        if (ant.tipo === "divisor") { est.blocos.splice(i - 1, 1); desenhar(); focar(b.id, "inicio"); sujar(); return; }
        if (ant.tipo === "tabela") { if (!el.textContent) remover(b); return; }
        const junta = textoPuro(ant.texto).length;
        ant.texto = (ant.texto || "") + (b.texto || "");
        est.blocos.splice(i, 1);
        desenhar(); focar(ant.id, junta); sujar();
        return;
      }
      if (e.key === "ArrowUp" && noInicio(el) && i > 0) { const a = est.blocos.slice(0, i).reverse().find((x) => x.texto !== undefined); if (a) { e.preventDefault(); focar(a.id, "fim"); } }
      if (e.key === "ArrowDown" && noFim(el) && i < est.blocos.length - 1) { const p = est.blocos.slice(i + 1).find((x) => x.texto !== undefined); if (p) { e.preventDefault(); focar(p.id, "inicio"); } }
    }

    /** Colar: só texto (sem formatação de fora). */
    function aoColar(e) {
      if (!e.target.closest(".pb-edit")) return;
      e.preventDefault();
      const t = (e.clipboardData.getData("text/plain") || "").replace(/\r/g, "");
      document.execCommand("insertText", false, t);
    }

    async function aoClicar(e) {
      const ref = e.target.closest("a.ref");
      if (ref) { e.preventDefault(); await salvar().catch(() => {}); location.hash = ref.getAttribute("href"); return; }
      const bEl = e.target.closest(".pb");
      if (!bEl) return;
      const b = est.blocos.find((x) => x.id === bEl.dataset.id);
      if (e.target.matches(".pb__check")) { b.feito = e.target.checked; bEl.classList.toggle("pb--feito", b.feito); sujar(); return; }
      if (e.target.closest("[data-menu]")) { const el = bEl.querySelector(".pb-edit"); if (el) lerBloco(el); abrirMenuBloco(e.target.closest("[data-menu]"), b); return; }
      if (e.target.closest("[data-virar]")) { virarDemanda(b); return; }
      const tab = e.target.closest("[data-tab]")?.dataset.tab;
      if (tab) {
        if (tab === "+l") b.linhas.push(b.linhas[0].map(() => ""));
        if (tab === "+c" && b.linhas[0].length < 8) b.linhas.forEach((l) => l.push(""));
        if (tab === "-l" && b.linhas.length > 1) b.linhas.pop();
        if (tab === "-c" && b.linhas[0].length > 1) b.linhas.forEach((l) => l.pop());
        desenhar(); sujar();
      }
    }

    /* ---------- menus ---------- */
    function fecharPopup() { est.popup?.el.remove(); est.popup = null; }
    function abrirPopup(ancora, itens, aoEscolher, { porCursor = false, titulo = "" } = {}) {
      fecharPopup();
      const el = document.createElement("div");
      el.className = "planner-popup"; el.setAttribute("role", "listbox");
      document.body.append(el);
      const rect = porCursor && getSelection().rangeCount ? getSelection().getRangeAt(0).getBoundingClientRect() : ancora.getBoundingClientRect();
      const base = rect.height ? rect : ancora.getBoundingClientRect();
      el.style.left = Math.min(base.left, innerWidth - 300) + "px";
      el.style.top = Math.min(base.bottom + 4, innerHeight - 280) + "px";
      est.popup = { el, itens, ativo: 0, aoEscolher, titulo };
      pintarPopup();
      el.addEventListener("mousedown", (e) => { e.preventDefault(); const li = e.target.closest("[data-i]"); if (li) escolher(Number(li.dataset.i)); });
    }
    function pintarPopup() {
      const p = est.popup;
      p.el.innerHTML = (p.titulo ? `<div class="planner-popup__titulo">${esc(p.titulo)}</div>` : "") + (p.itens.length
        ? p.itens.map((x, i) => `<div class="planner-popup__item${i === p.ativo ? " ativo" : ""}" role="option" data-i="${i}">${x.html}</div>`).join("")
        : '<div class="planner-popup__vazio">Nada encontrado</div>');
    }
    function escolher(i) { const p = est.popup; if (!p || !p.itens[i]) return; fecharPopup(); p.aoEscolher(p.itens[i]); }
    function teclaPopup(e) {
      const p = est.popup;
      if (e.key === "Escape") { e.preventDefault(); fecharPopup(); return; }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); p.ativo = (p.ativo + (e.key === "ArrowDown" ? 1 : -1) + p.itens.length) % Math.max(1, p.itens.length); pintarPopup(); return; }
      if (e.key === "Enter" || e.key === "Tab") { if (p.itens.length) { e.preventDefault(); escolher(p.ativo); } else fecharPopup(); }
    }

    function abrirMenuTipos(el, b, doBarra) {
      abrirPopup(el, TIPOS.map(([k, nome, ic]) => ({ k, html: `<span class="planner-popup__ic">${ic}</span>${nome}` })), (x) => {
        if (doBarra) { el.textContent = ""; b.texto = ""; }
        mudarTipo(b, x.k);
      }, { porCursor: true, titulo: "Tipo de bloco" });
    }
    function abrirMenuBloco(botao, b) {
      const i = est.blocos.indexOf(b);
      const itens = [
        ...TIPOS.filter(([k]) => k !== b.tipo).map(([k, nome, ic]) => ({ acao: () => mudarTipo(b, k), html: `<span class="planner-popup__ic">${ic}</span>Virar ${nome.toLowerCase()}` })),
        ...(i > 0 ? [{ acao: () => mover(b, -1), html: '<span class="planner-popup__ic">↑</span>Mover para cima' }] : []),
        ...(i < est.blocos.length - 1 ? [{ acao: () => mover(b, 1), html: '<span class="planner-popup__ic">↓</span>Mover para baixo' }] : []),
        { acao: () => { const c = JSON.parse(JSON.stringify(b)); c.id = novoId(); delete c.demanda; est.blocos.splice(i + 1, 0, c); desenhar(); sujar(); }, html: '<span class="planner-popup__ic">⧉</span>Duplicar' },
        { acao: () => remover(b), html: '<span class="planner-popup__ic">✕</span>Excluir bloco' },
      ];
      abrirPopup(botao, itens, (x) => x.acao(), { titulo: NOME_TIPO[b.tipo] });
    }

    /* ---------- citações @ e # ---------- */
    async function verificarCitacao(el) {
      const sel = getSelection();
      if (!sel.rangeCount || !sel.isCollapsed) return;
      const no = sel.anchorNode;
      if (!no || no.nodeType !== 3) { if (est.popup?.cit) fecharPopup(); return; }
      const antes = no.nodeValue.slice(0, sel.anchorOffset);
      const m = antes.match(/(?:^|[\s(])([@#])([^\s@#][^@#\n]{0,30})?$/u);
      if (!m || (m[1] === "#" && /^#\s?$/.test(antes.trim()) && el.closest(".pb--paragrafo") && el.textContent.trim().length <= 2)) { if (est.popup?.cit) fecharPopup(); return; }
      const termo = (m[2] || "").trim();
      const pedido = (est.pedidoCit = Symbol());
      const itens = await buscarCitacoes(m[1], termo);
      if (pedido !== est.pedidoCit || !est.vivo) return;
      abrirPopup(el, itens, (x) => inserirCitacao(no, sel.anchorOffset - m[1].length - (m[2] || "").length, x), { porCursor: true,
        titulo: m[1] === "@" ? (termo.length < 2 ? "Citar munícipe: digite o nome" : "Citar munícipe") : (termo.length < 2 ? "Citar demanda ou documento: digite" : "Citar demanda ou documento") });
      est.popup.cit = true;
      est.popup.no = no; est.popup.fim = sel.anchorOffset;
    }
    async function buscarCitacoes(gatilho, termo) {
      if (termo.length < 2) return [];
      const q = encodeURIComponent(termo);
      if (gatilho === "@") {
        if (!Painel.pode("municipes")) return [];
        const r = await api(`/api/painel/municipes?limite=6&busca=${q}`).catch(() => ({ linhas: [] }));
        return r.linhas.filter((x) => !x.anonimizado).map((x) => ({ tipo: "municipe", id: x.id, rotulo: x.nome, html: `<strong>@${esc(x.nome)}</strong><small>${esc([x.bairro, x.telefone_formatado].filter(Boolean).join(" · "))}</small>` }));
      }
      const [d, doc] = await Promise.all([
        Painel.pode("demandas") ? api(`/api/painel/demandas?limite=5&busca=${q}`).catch(() => ({ linhas: [] })) : { linhas: [] },
        Painel.pode("documentos") ? api(`/api/painel/documentos?busca=${q}`).catch(() => ({ itens: [] })) : { itens: [] },
      ]);
      return [
        ...d.linhas.map((x) => ({ tipo: "demanda", id: x.id, rotulo: x.protocolo, html: `<strong>#${esc(x.protocolo)}</strong><small>${esc(x.titulo || "")}</small>` })),
        ...doc.itens.slice(0, 5).map((x) => ({ tipo: "documento", id: x.id, rotulo: x.rotulo, html: `<strong>#${esc(x.rotulo)}</strong><small>${esc(x.assunto || "")}</small>` })),
      ];
    }
    function inserirCitacao(no, inicio, x) {
      const fim = est.popup?.fim ?? no.nodeValue.length;
      const el = no.parentElement?.closest(".pb-edit");
      if (!el) return;
      const depois = no.splitText(Math.max(0, inicio));
      depois.nodeValue = depois.nodeValue.slice(Math.max(0, (fim || depois.nodeValue.length) - inicio));
      const a = document.createElement("template");
      a.innerHTML = htmlDoTexto(`@[${x.rotulo.replace(/[\]\n]/g, " ")}](${x.tipo}:${x.id})`);
      const ref = a.content.firstChild;
      depois.before(ref);
      const espaco = document.createTextNode(" ");
      ref.after(espaco);
      const r = document.createRange(); r.setStartAfter(espaco); r.collapse(true);
      getSelection().removeAllRanges(); getSelection().addRange(r);
      el.focus();
      lerBloco(el); sujar();
    }

    /* ---------- checklist → demanda ---------- */
    async function virarDemanda(b) {
      const el = elBloco(b.id).querySelector(".pb__texto");
      lerBloco(el);
      const texto = textoPuro(b.texto).trim();
      if (texto.length < 4) { toast("Escreva o pedido no item antes de virar demanda."); colocarCursor(el, "fim"); return; }
      try { est.sujo = true; await salvar(); } catch { return; }
      const mun = [...String(b.texto).matchAll(RE_CIT)].find((m) => m[2] === "municipe");
      const municipe = mun ? await api(`/api/painel/municipes/${mun[3]}`).catch(() => null) : null;
      await Painel.novaDemanda({
        titulo: texto.slice(0, 140), descricao: `${texto}\n\n(Registrado no Planner, página "${est.pg.titulo}".)`, origem: "planner", municipe: municipe || undefined,
        aoCriar: async (d) => {
          try {
            const r = await post(`${URL_P}/${id}/blocos/${b.id}/demanda`, { demanda_id: d.id });
            est.versao = r.versao; b.demanda = { id: d.id, protocolo: d.protocolo };
            est.pg = { ...est.pg, ...r, blocos: est.blocos };
            desenhar(); lado();
          } catch (e) { toast(`Demanda ${d.protocolo} criada, mas não foi ligada à página: ${e.message}`); }
        },
      });
    }

    // eventos delegados (a página é redesenhada sem perder os ouvintes)
    container.addEventListener("input", aoDigitar);
    container.addEventListener("keydown", aoTeclar);
    container.addEventListener("paste", aoColar);
    container.addEventListener("click", aoClicar);
    container.addEventListener("focusout", (e) => { if (e.target.closest?.(".pb-edit")) setTimeout(() => { if (!document.activeElement?.closest?.(".pb-edit")) fecharPopup(); }, 150); });
    const antesDeSair = (e) => { if (est.sujo) { e.preventDefault(); e.returnValue = ""; } };
    window.addEventListener("beforeunload", antesDeSair);

    carregar().catch((e) => { container.innerHTML = `<section class="cartao vazio-grande"><h1>Página não encontrada</h1><p>${esc(e.message)}</p><a class="btn btn--sec" href="#/planner">Voltar</a></section>`; });
    return () => {
      est.vivo = false; fecharPopup();
      window.removeEventListener("beforeunload", antesDeSair);
      if (est.sujo) salvar().catch(() => {});
    };
  }

  Painel.modulos.planner = { render };
})();
