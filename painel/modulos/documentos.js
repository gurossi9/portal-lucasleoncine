/* Módulo Documentos — fase 4: Indicação, Requerimento, Moção, Projeto de Lei e Ofício.
   Fluxo: pedido em uma frase → rascunho (IA ou automático) → revisão humana → pronto → protocolado.
   Rotas: #/documentos · #/documentos/12 */
(function () {
  "use strict";
  const { $, esc, fmt, dataBR, debounce } = Painel;
  const api = Painel.api, post = Painel.post, toast = Painel.toast;
  const URL_DOC = "/api/painel/documentos";
  const COR = { rascunho: "e-recebido", revisao: "e-em_analise", pronto: "e-resolvido", protocolado: "e-aguardando" };
  const selo = (d) => `<span class="selo selo--${COR[d.status]}">${esc(d.status_nome)}</span>`;
  const ORIGEM = { ia: "Rascunho redigido por IA", modelo: "Rascunho automático (modelo do gabinete)", manual: "Escrito pela equipe" };
  let catalogo = null;
  const carregarCatalogo = async () => (catalogo ||= await api(`${URL_DOC}/catalogo`));

  function render(container, ctx) {
    if (/^\d+$/.test(ctx.params[0] || "")) return telaDocumento(container, Number(ctx.params[0]));
    return telaLista(container, ctx);
  }

  /* ------------------------------ Lista ------------------------------ */
  function telaLista(container, ctx) {
    const est = { vivo: true };
    container.innerHTML = `<h1 class="titulo-pagina">${esc(ctx.nome)}</h1>
      <section class="kpis kpis--4" id="d-cont"></section>
      <section class="filtros" aria-label="Filtros de documentos">
        <label class="filtros__busca">Buscar<input type="search" id="df-busca" placeholder="Assunto, ementa, destinatário ou número…"></label>
        <label>Tipo<select id="df-tipo"><option value="">Todos</option></select></label>
        <label>Status<select id="df-status"><option value="">Todos</option></select></label>
        <label>Ano<input id="df-ano" inputmode="numeric" maxlength="4" placeholder="AAAA"></label>
      </section>
      <section class="cartao cartao--largo"><header class="cartao__topo"><h2>Documentos</h2><span class="dica" id="d-total"></span></header>
        <div class="tabela-rolagem"><table class="lista"><thead><tr><th>Documento</th><th>Assunto</th><th>Status</th><th>Demandas</th><th>Atualizado</th></tr></thead><tbody id="d-linhas"></tbody></table></div></section>`;
    $("#topo-acoes").innerHTML = Painel.pode("documentos", "criar") ? '<button class="btn" type="button" id="d-novo">Novo documento</button>' : "";
    $("#d-novo")?.addEventListener("click", () => Painel.novoDocumento());

    const carregar = async () => {
      const cat = await carregarCatalogo();
      if ($("#df-tipo").options.length === 1) {
        $("#df-tipo").insertAdjacentHTML("beforeend", cat.tipos.map((t) => `<option value="${t.id}">${esc(t.nome)}</option>`).join(""));
        $("#df-status").insertAdjacentHTML("beforeend", cat.status.map((s) => `<option value="${s.id}">${esc(s.nome)}</option>`).join(""));
      }
      const p = new URLSearchParams();
      ["busca", "tipo", "status", "ano"].forEach((c) => { const v = $("#df-" + c).value.trim(); if (v) p.set(c, v); });
      const r = await api(`${URL_DOC}?${p}`);
      if (!est.vivo) return;
      const c = r.contagem;
      $("#d-cont").innerHTML = [["Rascunhos", c.rascunho], ["Em revisão", c.revisao], ["Prontos para assinar", c.pronto], ["Protocolados", c.protocolado]]
        .map(([t, n]) => `<div class="kpi"><small>${t}</small><strong>${fmt.format(n || 0)}</strong></div>`).join("");
      $("#d-total").textContent = `${fmt.format(r.itens.length)} documento(s)`;
      $("#d-linhas").innerHTML = r.itens.length ? r.itens.map((d) => `<tr data-id="${d.id}" tabindex="0">
        <td data-label="Documento"><strong>${esc(d.rotulo)}</strong>${d.demo ? ' <span class="selo selo--demo">exemplo</span>' : ""}</td>
        <td data-label="Assunto">${esc(d.assunto)}${d.ementa ? `<br><small class="dica">${esc(d.ementa.slice(0, 140))}</small>` : ""}</td>
        <td data-label="Status">${selo(d)}${d.origem === "ia" && ["rascunho", "revisao"].includes(d.status) ? ' <span class="selo selo--p-alta">IA · revisar</span>' : ""}</td>
        <td data-label="Demandas">${d.n_demandas || "—"}</td>
        <td data-label="Atualizado">${dataBR(d.atualizado_em)}</td></tr>`).join("")
        : '<tr><td colspan="5" class="vazio">Nenhum documento por aqui. Use "Novo documento" ou os botões na ficha de uma demanda.</td></tr>';
      document.querySelectorAll("#d-linhas tr[data-id]").forEach((tr) => { const ir = () => (location.hash = "#/documentos/" + tr.dataset.id); tr.addEventListener("click", ir); tr.addEventListener("keydown", (e) => e.key === "Enter" && ir()); });
    };
    ["busca", "tipo", "status", "ano"].forEach((c) => $("#df-" + c).addEventListener(["busca", "ano"].includes(c) ? "input" : "change", debounce(() => carregar().catch((e) => toast(e.message)), ["busca", "ano"].includes(c) ? 300 : 0)));
    carregar().catch((e) => toast(e.message));
    return () => { est.vivo = false; };
  }

  /* ------------------------------ Novo documento ------------------------------ */
  /** pre: { tipo, pedido, destinatario, demandas: ["LL-2026-000001"] } */
  Painel.novoDocumento = async function novoDocumento(pre = {}) {
    const cat = await carregarCatalogo();
    const iaTxt = cat.ia.ativa
      ? `O rascunho será redigido por IA (${esc(cat.ia.modelo)}). <strong>É só um rascunho</strong>: alguém da equipe precisa revisar antes de ficar pronto.`
      : "A IA não está configurada: o gabinete monta um <strong>rascunho automático</strong> com a estrutura regimental e os dados das demandas vinculadas, para a equipe completar.";
    await Painel.dialogo({
      titulo: "Novo documento",
      html: `<div class="form">
        <label>Tipo<select name="tipo">${cat.tipos.map((t) => `<option value="${t.id}" ${t.id === (pre.tipo || "indicacao") ? "selected" : ""}>${esc(t.nome)}</option>`).join("")}</select></label>
        <label>Descreva o pedido em uma frase<textarea name="pedido" rows="3" maxlength="1000" required placeholder="ex.: Troca das lâmpadas queimadas da Praça Comendador Müller, no Centro">${esc(pre.pedido || "")}</textarea></label>
        <label data-so-oficio>Destinatário (nome, cargo e órgão)<textarea name="destinatario" rows="2" maxlength="400" placeholder="ex.: Ao Senhor Secretário de Obras e Serviços Urbanos">${esc(pre.destinatario || "")}</textarea></label>
        <label>Demandas vinculadas (protocolos, opcional)<input name="demandas" value="${esc((pre.demandas || []).join(", "))}" placeholder="LL-2026-000012, LL-2026-000020"></label>
        <p class="dica">${iaTxt} Nome, telefone e e-mail dos munícipes nunca entram no texto.</p></div>`,
      botoes: [{ valor: "cancelar", texto: "Cancelar", classe: "btn--sec", submit: false }, { valor: "criar", texto: "Gerar rascunho" }],
      aoAbrir(dlg) {
        const form = dlg.querySelector("form");
        const ofic = () => { form.querySelector("[data-so-oficio]").hidden = form.elements.tipo.value !== "oficio"; };
        form.elements.tipo.addEventListener("change", ofic); ofic();
        form.addEventListener("submit", async (e) => {
          if (e.submitter?.value !== "criar") return;
          e.preventDefault();
          const b = e.submitter; b.disabled = true; b.textContent = "Redigindo…";
          try {
            const f = Object.fromEntries(new FormData(form));
            const d = await post(URL_DOC, f);
            dlg.close("ok");
            toast(d.origem === "ia" ? "Rascunho redigido pela IA — revise com atenção" : d.ia_info?.erro ? "A IA falhou; saiu o rascunho automático" : "Rascunho criado", "ok");
            location.hash = "#/documentos/" + d.id;
          } catch (err) { toast(err.message); b.disabled = false; b.textContent = "Gerar rascunho"; }
        });
      },
    });
  };

  /* ------------------------------ Editor ------------------------------ */
  const CAMPOS = [
    ["assunto", "Assunto (uso interno e nome do arquivo)", 1, 200],
    ["destinatario", "Destinatário", 2, 400, ["oficio"]],
    ["ementa", "Ementa", 3, 800],
    ["vocativo", "Vocativo", 2, 200, null, ["indicacao"]],
    ["considerandos", "Considerandos (um por linha)", 6, 6000],
    ["dispositivo", "Parte dispositiva", 8, 8000],
    ["justificativa", "Justificativa", 6, 8000],
    ["fecho", "Fecho", 3, 1000, null, ["indicacao"]],
    ["local_data", "Local e data", 1, 200, null, ["indicacao"]],
  ];

  function telaDocumento(container, id) {
    let vivo = true;
    const carregar = async () => {
      const [d, cat] = await Promise.all([api(`${URL_DOC}/${id}`), carregarCatalogo()]);
      if (!vivo) return;
      document.title = `${d.rotulo} | Documentos`;
      const podeEditar = Painel.pode("documentos", "editar");
      const travado = d.status === "protocolado";
      const dis = podeEditar && !travado ? "" : "disabled";
      $("#topo-acoes").innerHTML = podeEditar ? `<button class="btn" type="button" id="d-gerar">Gerar Word e PDF</button>` : "";
      const ia = d.ia_info;
      container.innerHTML = `<nav class="migalhas"><a href="#/documentos">Documentos</a> › <span>${esc(d.rotulo)}</span></nav>
        <h1 class="titulo-pagina">${esc(d.rotulo)}</h1>
        <p class="ficha__selos">${selo(d)} <span class="selo">${esc(ORIGEM[d.origem] || d.origem)}</span> ${d.demo ? '<span class="selo selo--demo">Dado de exemplo</span>' : ""}
          <small class="dica">Criado por ${esc(d.autor_nome || "—")} em ${dataBR(d.criado_em, true)}</small></p>
        ${["rascunho", "revisao"].includes(d.status) && d.origem !== "manual" ? `<p class="aviso">Este texto é um <strong>rascunho</strong>${d.origem === "ia" ? " redigido por IA" : " automático"}. Confira fatos, números e nomes, complete os trechos marcados com [COMPLETAR] e só então marque como pronto.</p>` : ""}
        ${ia?.erro ? `<p class="aviso">A IA não conseguiu redigir (${esc(ia.erro)}). Saiu o rascunho automático.</p>` : ""}
        <div class="ficha">
          <div class="ficha__principal">
            <section class="cartao"><header class="cartao__topo"><h2>Texto</h2>${travado ? '<span class="dica">Protocolado: texto travado</span>' : ""}</header>
              <form class="form" id="d-form">
                ${d.tipo === "indicacao" ? '<p class="dica">Na Indicação, vocativo, fecho e local/data vêm do modelo Word oficial (iguais aos documentos de 2026).</p>' : ""}
                ${CAMPOS.filter(([k, , , , so, exceto]) => (!so || so.includes(d.tipo) || d[k]) && !(exceto || []).includes(d.tipo)).map(([k, rot, linhas, max]) => linhas === 1
                  ? `<label>${rot}<input name="${k}" maxlength="${max}" value="${esc(d[k] || "")}" ${dis}></label>`
                  : `<label>${rot}<textarea name="${k}" rows="${linhas}" maxlength="${max}" ${dis}>${esc(d[k] || "")}</textarea></label>`).join("")}
                ${podeEditar && !travado ? `<div class="linha-botoes"><button class="btn" type="submit">Salvar texto</button>
                  <button class="btn btn--sec" type="button" id="d-reescrever">${cat.ia.ativa ? "Reescrever com IA" : "Refazer rascunho automático"}</button></div>
                  <p class="dica">Trechos entre colchetes em MAIÚSCULAS, como [COMPLETAR: …], saem grifados em amarelo no Word.</p>` : ""}
              </form></section>
          </div>
          <aside class="ficha__lado">
            <section class="cartao"><header class="cartao__topo"><h2>Andamento</h2></header>${painelStatus(d, podeEditar)}</section>
            <section class="cartao"><header class="cartao__topo"><h2>Numeração</h2></header>
              <form class="form form--grade" id="d-num">
                <label>Número<input name="numero" inputmode="numeric" value="${d.numero ?? ""}" placeholder="automático" ${podeEditar && !travado ? "" : "disabled"}></label>
                <label>Ano<input name="ano" inputmode="numeric" maxlength="4" value="${d.ano}" ${podeEditar && !travado ? "" : "disabled"}></label>
                <label class="span-2">Nº/protocolo na Câmara (se diferente)<input name="numero_camara" maxlength="60" value="${esc(d.numero_camara || "")}" ${podeEditar ? "" : "disabled"}></label>
                ${podeEditar ? '<div class="linha-botoes span-2"><button class="btn btn--sec" type="submit">Salvar numeração</button></div>' : ""}
              </form>
              <p class="dica">O número é dado automaticamente quando o documento fica pronto (sequência por tipo e ano). Ajuste à mão se precisar.</p></section>
            <section class="cartao"><header class="cartao__topo"><h2>Arquivos</h2>${d.gerado_em ? `<span class="dica">${dataBR(d.gerado_em, true)}</span>` : ""}</header>
              ${d.arquivo_docx ? `<div class="pilha"><a class="btn btn--sec" href="${URL_DOC}/${d.id}/documento.docx">Baixar Word</a>${d.arquivo_pdf ? `<a class="btn btn--sec" href="${URL_DOC}/${d.id}/documento.pdf" target="_blank" rel="noopener">Abrir PDF</a>` : ""}</div>
                ${d.gerado_em < d.atualizado_em ? '<p class="aviso">O texto mudou depois do último arquivo. Gere de novo.</p>' : ""}`
                : '<p class="dica">Ainda não gerado. Use "Gerar Word e PDF" no topo.</p>'}
              ${["rascunho", "revisao"].includes(d.status) ? '<p class="dica">Enquanto não estiver pronto, o arquivo sai com a marca "RASCUNHO EM REVISÃO".</p>' : ""}</section>
            <section class="cartao"><header class="cartao__topo"><h2>Demandas vinculadas</h2></header>
              <ul class="mini-lista">${d.demandas.length ? d.demandas.map((m) => `<li><a href="#/demandas/${esc(m.protocolo)}">${esc(m.protocolo)}</a> · ${esc(m.titulo || m.categoria_nome)}<br><small class="dica">${esc(m.logradouro)} — ${esc(m.bairro)}</small></li>`).join("") : '<li class="vazio">Nenhuma.</li>'}</ul>
              ${podeEditar && !travado ? `<form class="form" id="d-dem"><label>Protocolos (separados por vírgula)<input name="demandas" value="${esc(d.demandas.map((m) => m.protocolo).join(", "))}"></label>
                <div class="linha-botoes"><button class="btn btn--sec" type="submit">Salvar vínculos</button></div></form>` : ""}
              <p class="dica">O Planner (fase 8) também poderá ser vinculado aqui.</p></section>
            ${Painel.pode("documentos", "excluir") && !travado ? '<button type="button" class="btn btn--perigo" id="d-excluir">Excluir documento</button>' : ""}
          </aside>
        </div>`;
      ligar(d, cat, carregar);
    };
    carregar().catch((e) => { container.innerHTML = `<section class="cartao vazio-grande"><h1>Documento não encontrado</h1><p>${esc(e.message)}</p><a class="btn btn--sec" href="#/documentos">Voltar</a></section>`; });
    return () => { vivo = false; };
  }

  function painelStatus(d, podeEditar) {
    const passos = [["rascunho", "Rascunho"], ["revisao", "Revisão"], ["pronto", "Pronto para assinar"], ["protocolado", "Protocolado"]];
    const idx = passos.findIndex(([s]) => s === d.status);
    const linha = `<ol class="etapas-doc">${passos.map(([s, n], i) => `<li class="${i < idx ? "feito" : i === idx ? "atual" : ""}">${n}</li>`).join("")}</ol>`;
    const rev = d.revisado_em ? `<p class="dica">Revisado por ${esc(d.revisado_por_nome || "—")} em ${dataBR(d.revisado_em, true)}.</p>` : "";
    const prot = d.protocolado_em ? `<p class="dica">Protocolado em ${Painel.dataCurta(d.protocolado_em)}.</p>` : "";
    if (!podeEditar) return linha + rev + prot;
    const acoes = {
      rascunho: '<button class="btn" type="button" data-status="revisao">Enviar para revisão</button>',
      revisao: `<form class="form" id="d-revisar"><label class="check"><input type="checkbox" name="revisado" required> Li e revisei todo o texto (fatos, números, nomes e trechos [COMPLETAR])</label>
        <div class="linha-botoes"><button class="btn" type="submit">Marcar como pronto para assinar</button><button class="btn btn--sec" type="button" data-status="rascunho">Voltar a rascunho</button></div></form>`,
      pronto: `<form class="form" id="d-protocolar"><label>Data do protocolo<input type="date" name="protocolado_em" value="${new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" })}" required></label>
        <div class="linha-botoes"><button class="btn" type="submit">Registrar protocolo</button><button class="btn btn--sec" type="button" data-status="revisao">Reabrir revisão</button></div></form>`,
      protocolado: '<button class="btn btn--sec" type="button" data-status="pronto">Desfazer protocolo</button>',
    };
    return linha + rev + prot + `<div class="pilha">${acoes[d.status]}</div>`;
  }

  function ligar(d, cat, recarregar) {
    const ref = `${URL_DOC}/${d.id}`;
    const seguro = (fn) => async (e) => { try { await fn(e); } catch (err) { toast(err.message); } };
    const salvar = async (corpo, msg) => { await post(ref, corpo, "PATCH"); if (msg) toast(msg, "ok"); await recarregar(); };

    $("#d-form")?.addEventListener("submit", seguro(async (e) => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(e.target));
      const mud = Object.fromEntries(Object.entries(f).filter(([k, v]) => (d[k] || "") !== v));
      if (!Object.keys(mud).length) return toast("Nada mudou");
      await salvar(mud, d.status === "pronto" ? "Texto salvo — voltou para revisão" : "Texto salvo");
    }));
    $("#d-reescrever")?.addEventListener("click", seguro(async () => {
      const r = await Painel.dialogo({
        titulo: cat.ia.ativa ? "Reescrever com IA" : "Refazer rascunho automático",
        html: `<div class="form"><label>Pedido em uma frase<textarea name="pedido" rows="3" maxlength="1000">${esc(d.pedido || d.assunto)}</textarea></label>
          <p class="aviso">O texto atual será substituído e o documento volta para rascunho.</p></div>`,
        botoes: [{ valor: "cancelar", texto: "Cancelar", classe: "btn--sec", submit: false }, { valor: "ok", texto: "Reescrever" }],
      });
      if (r.valor !== "ok") return;
      toast("Redigindo…");
      const novo = await post(`${ref}/rascunho`, { pedido: r.form.elements.pedido.value });
      toast(novo.origem === "ia" ? "Novo rascunho da IA — revise" : "Novo rascunho automático", "ok");
      await recarregar();
    }));
    document.querySelectorAll("[data-status]").forEach((b) => b.addEventListener("click", seguro(() => salvar({ status: b.dataset.status }, "Andamento atualizado"))));
    $("#d-revisar")?.addEventListener("submit", seguro(async (e) => {
      e.preventDefault();
      await salvar({ status: "pronto", revisado: e.target.elements.revisado.checked }, "Pronto para assinar");
    }));
    $("#d-protocolar")?.addEventListener("submit", seguro(async (e) => {
      e.preventDefault();
      await salvar({ status: "protocolado", protocolado_em: e.target.elements.protocolado_em.value }, "Protocolo registrado");
    }));
    $("#d-num")?.addEventListener("submit", seguro(async (e) => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(e.target));
      const corpo = { numero_camara: f.numero_camara };
      if (f.numero !== undefined) corpo.numero = f.numero.trim() === "" ? null : Number(f.numero);
      if (f.ano !== undefined) corpo.ano = Number(f.ano);
      await salvar(corpo, "Numeração salva");
    }));
    $("#d-dem")?.addEventListener("submit", seguro(async (e) => { e.preventDefault(); await salvar({ demandas: e.target.elements.demandas.value }, "Vínculos salvos"); }));
    $("#d-gerar")?.addEventListener("click", seguro(async (e) => {
      const b = e.target; b.disabled = true; b.textContent = "Gerando…";
      try { await post(`${ref}/arquivos`, {}); toast("Word e PDF gerados", "ok"); await recarregar(); }
      finally { b.disabled = false; b.textContent = "Gerar Word e PDF"; }
    }));
    $("#d-excluir")?.addEventListener("click", seguro(async () => {
      if (!confirm(`Excluir ${d.rotulo}? Esta ação não pode ser desfeita.`)) return;
      await post(ref, {}, "DELETE"); toast("Documento excluído"); location.hash = "#/documentos";
    }));
  }

  Painel.modulos.documentos = { render };
})();
