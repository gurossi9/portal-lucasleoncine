/* Módulo Dados do mandato — fase 3: identificação do gabinete, links e QR Codes públicos (para imprimir),
   etapas, tipos e órgãos e modelos de mensagem do WhatsApp. Foto, brasão e modelos de documentos: fase 4. */
(function () {
  "use strict";
  const { $, esc } = Painel;
  const post = Painel.post, toast = Painel.toast;

  /** SVG do QR Code (biblioteca vendorizada em vendor/qrcode.js). */
  function qrSvg(texto, alt) {
    const q = qrcode(0, "M"); q.addData(texto); q.make();
    return q.createSvgTag({ cellSize: 8, margin: 2, scalable: true, alt });
  }
  function baixar(nome, conteudo, tipo) {
    const url = URL.createObjectURL(new Blob([conteudo], { type: tipo }));
    const a = document.createElement("a"); a.href = url; a.download = nome; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  function render(container, ctx) {
    let vivo = true;
    const carregar = async () => {
      const m = await Painel.api("/api/painel/mandato");
      if (!vivo) return;
      const podeEditar = Painel.pode("mandato", "editar");
      const dis = podeEditar ? "" : "disabled";
      const g = m.gabinete;
      const cartazes = [
        ["formulario", "Registre um problema no seu bairro", "Iluminação, buracos, limpeza, saúde e mais. Acompanhe pelo protocolo.", m.links.formulario],
        ["agenda", "Peça uma agenda com o vereador", "Reunião no gabinete, visita ao bairro ou convite para evento.", m.links.agenda],
        ["acompanhamento", "Acompanhe seu pedido", "Digite o protocolo e os 4 últimos dígitos do WhatsApp.", m.links.acompanhamento],
      ];
      container.innerHTML = `<h1 class="titulo-pagina">${esc(ctx.nome)}</h1>
        <div class="grade">
          <section class="cartao"><header class="cartao__topo"><h2>Gabinete</h2></header>
            <form class="form form--grade" id="m-gab">
              <label>Nome<input value="${esc(g.cargo)} ${esc(g.nome)}" disabled title="Definido nas variáveis do servidor"></label>
              <label>Partido<input name="partido" maxlength="40" value="${esc(g.partido || "")}" ${dis}></label>
              <label>Legislatura<input name="legislatura" maxlength="40" value="${esc(g.legislatura || "")}" placeholder="ex.: 2025–2028" ${dis}></label>
              <label>Telefone do gabinete<input name="telefone" maxlength="40" value="${esc(g.telefone || "")}" ${dis}></label>
              <label>E-mail<input name="email" type="email" maxlength="120" value="${esc(g.email || "")}" ${dis}></label>
              <label>Horário de atendimento<input name="horario" maxlength="120" value="${esc(g.horario || "")}" placeholder="ex.: seg a sex, 9h às 17h" ${dis}></label>
              <label class="span-2">Endereço do gabinete<input name="endereco" maxlength="200" value="${esc(g.endereco || "")}" ${dis}></label>
              <label class="span-2">Instagram<input name="instagram" maxlength="200" value="${esc(g.instagram || "")}" ${dis}></label>
              ${podeEditar ? '<div class="linha-botoes span-2"><button class="btn" type="submit">Salvar</button></div>' : ""}
              <p class="dica span-2">Foto, brasão e modelos de documentos entram com o módulo Documentos.</p>
            </form></section>

          <section class="cartao"><header class="cartao__topo"><h2>Cadastros das demandas</h2></header>
            <h3 class="sub">Etapas</h3>
            <ul class="mini-lista">${m.etapas.map((e) => `<li><span class="selo selo--e-${esc(e.id)}">${esc(e.nome)}</span> <small class="dica">o cidadão vê: ${esc({ recebido: "Recebido", em_analise: "Em análise", encaminhado: "Encaminhado ao órgão", concluido: "Concluído" }[e.publico])}</small></li>`).join("")}</ul>
            <p class="dica">As etapas são fixas para manter o acompanhamento público e os links já enviados.</p>
            <div class="linha-botoes"><a class="btn btn--sec" href="#/demandas/config">Tipos de demanda e órgãos</a></div></section>

          <section class="cartao cartao--largo"><header class="cartao__topo"><h2>Links e QR Codes públicos</h2><span class="dica">Imprima e cole no gabinete, em eventos e no bairro</span></header>
            <div class="cartazes">${cartazes.map(([id, titulo, sub, url]) => `<figure class="cartaz" id="cartaz-${id}">
              <div class="cartaz__qr">${qrSvg(url, "QR Code: " + titulo)}</div>
              <figcaption><strong>${esc(titulo)}</strong><span>${esc(sub)}</span><a href="${esc(url)}" target="_blank" rel="noopener">${esc(url.replace(/^https?:\/\//, ""))}</a></figcaption>
              <div class="linha-botoes"><button type="button" class="btn btn--sec" data-copiar="${esc(url)}">Copiar link</button><button type="button" class="btn btn--sec" data-svg="${id}">Baixar QR (SVG)</button><button type="button" class="btn" data-imprimir="${id}">Imprimir cartaz</button></div>
            </figure>`).join("")}</div>
            ${/localhost|127\.0\.0\.1/.test(m.links.formulario) ? '<p class="aviso">O endereço público está como localhost. No servidor, defina a variável URL_PUBLICA com o endereço do site.</p>' : ""}
          </section>

          <section class="cartao cartao--largo"><header class="cartao__topo"><h2>Modelos de mensagem do WhatsApp</h2><span class="dica">Usados no botão "Avisar pelo WhatsApp" da demanda</span></header>
            <p class="dica">Variáveis: ${m.variaveis.map((v) => `<code>${esc(v)}</code>`).join(" ")}. Deixe em branco para voltar ao texto padrão.</p>
            <form class="form" id="m-modelos">${m.modelos.map((x) => `<label>${esc(x.nome)}${x.alterado ? ' <small class="dica">(personalizado)</small>' : ""}
              <textarea name="${esc(x.id)}" rows="3" maxlength="1000" ${dis} data-padrao="${esc(x.padrao)}">${esc(x.texto)}</textarea></label>
              ${podeEditar && x.alterado ? `<button type="button" class="link alinhar-esq" data-restaurar="${esc(x.id)}">voltar ao padrão</button>` : ""}`).join("")}
              ${podeEditar ? '<div class="linha-botoes"><button class="btn" type="submit">Salvar modelos</button></div>' : ""}
            </form></section>

          <section class="cartao cartao--largo" id="m-docs"><header class="cartao__topo"><h2>Modelos de documentos</h2><span class="dica">Indicação, Requerimento, Moção, Projeto de Lei e Ofício</span></header>
            <p class="dica">Carregando…</p></section>
        </div>`;
      modelosDocumentos(podeEditar).catch((e) => { const s = $("#m-docs"); if (s) s.querySelector("p").textContent = e.message; });

      $("#m-gab")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        try { await post("/api/painel/mandato/gabinete", Object.fromEntries(new FormData(e.target)), "PATCH"); toast("Dados do gabinete salvos", "ok"); } catch (err) { toast(err.message); }
      });
      $("#m-modelos")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        try { await post("/api/painel/mandato/modelos", Object.fromEntries(new FormData(e.target)), "PATCH"); toast("Modelos salvos", "ok"); Painel.catalogo(true); carregar(); } catch (err) { toast(err.message); }
      });
      container.querySelectorAll("[data-restaurar]").forEach((b) => b.addEventListener("click", () => {
        const t = container.querySelector(`textarea[name="${b.dataset.restaurar}"]`); t.value = t.dataset.padrao; t.focus();
      }));
      container.querySelectorAll("[data-copiar]").forEach((b) => b.addEventListener("click", async () => {
        try { await navigator.clipboard.writeText(b.dataset.copiar); toast("Link copiado", "ok"); } catch { toast(b.dataset.copiar); }
      }));
      container.querySelectorAll("[data-svg]").forEach((b) => b.addEventListener("click", () => {
        const svg = $(`#cartaz-${b.dataset.svg} svg`).outerHTML;
        baixar(`qrcode-${b.dataset.svg}.svg`, `<?xml version="1.0" encoding="UTF-8"?>\n${svg.includes("xmlns=") ? svg : svg.replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" ')}`, "image/svg+xml");
      }));
      container.querySelectorAll("[data-imprimir]").forEach((b) => b.addEventListener("click", () => {
        document.body.dataset.imprimir = b.dataset.imprimir;
        const fim = () => { delete document.body.dataset.imprimir; window.removeEventListener("afterprint", fim); };
        window.addEventListener("afterprint", fim);
        window.print();
      }));
    };
    carregar().catch((e) => toast(e.message));
    return () => { vivo = false; delete document.body.dataset.imprimir; };
  }

  /** Textos padrão (vocativo, fecho, local e data) e modelo .docx (cabeçalho, brasão) de cada tipo de documento. */
  async function modelosDocumentos(podeEditar) {
    if (!Painel.pode("documentos")) { $("#m-docs").hidden = true; return; }
    const m = await Painel.api("/api/painel/mandato/documentos");
    const sec = $("#m-docs"); if (!sec) return;
    const dis = podeEditar ? "" : "disabled";
    const URL_M = "/api/painel/mandato/documentos";
    sec.innerHTML = `<header class="cartao__topo"><h2>Modelos de documentos</h2><span class="dica">${m.ia.ativa ? `IA ligada: ${esc(m.ia.provedor)} · ${esc(m.ia.modelo)}` : "IA desligada: rascunhos automáticos"}</span></header>
      <p class="dica">O modelo Word define cabeçalho, brasão, marca-d'água, rodapé e fonte. Para trocar, baixe o atual, edite no Word mantendo os marcadores entre chaves (ex.: <code>{ementa}</code>, <code>{dispositivo}</code>) e envie de volta.
        Em "Local e data", use <code>{data}</code> e <code>{cidade}</code>.</p>
      <div class="modelos-doc">${m.tipos.map((t) => `<div class="modelo-doc"><h3>${esc(t.nome)} ${t.modelo_personalizado ? '<small class="dica">(modelo Word personalizado)</small>' : ""}</h3>
        <form class="form form--grade" data-textos="${t.id}">
          ${t.id === "indicacao" ? "" : `<label>Vocativo<textarea name="vocativo" rows="2" maxlength="200" ${dis}>${esc(t.vocativo)}</textarea></label>`}
          ${t.id === "indicacao" ? '<p class="dica span-2">Na Indicação, vocativo, fecho e local/data fazem parte do próprio modelo Word (iguais aos documentos de 2026).</p>' : `<label>Fecho<textarea name="fecho" rows="2" maxlength="1000" ${dis}>${esc(t.fecho)}</textarea></label>`}
          ${t.id === "indicacao" ? "" : `<label class="span-2">Local e data<input name="local" maxlength="200" value="${esc(t.local)}" ${dis}></label>`}
          <div class="linha-botoes span-2">
            ${podeEditar && t.id !== "indicacao" ? '<button class="btn btn--sec" type="submit">Salvar textos</button>' : ""}
            <a class="btn btn--sec" href="${URL_M}/${t.id}/modelo.docx">Baixar modelo Word</a>
            ${podeEditar ? `<label class="btn btn--sec">Enviar modelo Word<input type="file" accept=".docx" hidden data-modelo="${t.id}"></label>` : ""}
            ${podeEditar && t.modelo_personalizado ? `<button class="btn btn--perigo" type="button" data-fica data-padrao-doc="${t.id}">Voltar ao modelo padrão</button>` : ""}
          </div></form></div>`).join("")}</div>`;
    sec.querySelectorAll("[data-textos]").forEach((f) => f.addEventListener("submit", async (e) => {
      e.preventDefault();
      try { await post(`${URL_M}/${f.dataset.textos}`, Object.fromEntries(new FormData(f)), "PATCH"); toast("Textos do modelo salvos", "ok"); } catch (err) { toast(err.message); }
    }));
    sec.querySelectorAll("[data-modelo]").forEach((inp) => inp.addEventListener("change", async () => {
      if (!inp.files[0]) return;
      const fd = new FormData(); fd.append("arquivo", inp.files[0]);
      try { await Painel.enviar(`${URL_M}/${inp.dataset.modelo}/modelo`, fd); toast("Modelo Word atualizado", "ok"); modelosDocumentos(podeEditar); } catch (err) { toast(err.message); }
    }));
    sec.querySelectorAll("[data-padrao-doc]").forEach((b) => b.addEventListener("click", async () => {
      if (!confirm("Voltar ao modelo Word padrão deste tipo?")) return;
      try { await post(`${URL_M}/${b.dataset.padraoDoc}/modelo`, {}, "DELETE"); toast("Modelo padrão restaurado", "ok"); modelosDocumentos(podeEditar); } catch (err) { toast(err.message); }
    }));
  }

  Painel.modulos.mandato = { render };
})();
