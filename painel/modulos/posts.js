/* Módulo "Posts e stories" (fase 12): artes informativas a partir de 8 modelos (desenho em modulos/posts-modelos.js).
   Rotas: #/posts (lista + aniversariantes do dia) · #/posts/12 (editor: arrastar foto/texto/marca, legenda, downloads).
   Sem promoção pessoal: o painel mostra alertas quando o texto parece campanha ou "eu fiz". */
(function () {
  "use strict";
  const { $, esc, fmt, dataBR, api, post, toast, debounce } = Painel;
  const URL_P = "/api/painel/posts";
  const SLOTS = { acao: ["foto"], projeto: ["foto"], evento: ["foto"], aniversario: ["foto"], antes_depois: ["antes", "depois"], agenda: [], recado: [], numero: [],
    indicacao_atendida: ["foto"], solicitacao_atendida: ["foto", "foto2", "vereador"],
    emenda_entregue: ["foto", "icone", "vereador"], data_comemorativa: ["foto", "destaque"], projeto_foto: ["foto"], noticia: ["foto"] };
  const OPCIONAL = { foto2: "opcional: divide a arte em duas fotos", vereador: "opcional", icone: "opcional: logo ou ícone da entidade, de preferência PNG sem fundo",
    destaque: "opcional: personagem ou símbolo, de preferência PNG sem fundo" };
  const NOME_SLOT = { icone: "Logo / ícone", destaque: "Imagem em destaque", foto: "Foto", foto2: "Segunda foto (embaixo)", vereador: "Foto do vereador", antes: "Foto de antes", depois: "Foto de depois" };
  const NOME_EL = { redes: "Siga nas redes", destaque: "Imagem em destaque", coautor: "Coautor", foto: "Foto", foto2: "Segunda foto", vereador: "Vereador presente", selo: "Carimbo “atendida”", antes: "Foto de antes", depois: "Foto de depois", texto: "Texto", logo: "Marca do gabinete" };
  const CAMPO = {
    titulo: { rotulo: "Título", max: 120 }, texto: { rotulo: "Texto", max: 400, area: true }, local: { rotulo: "Local (rua e bairro)", max: 120 },
    data: { rotulo: "Data", max: 60, dica: "Ex.: 15/12 ou Segunda, 15 de dezembro" }, hora: { rotulo: "Horário", max: 40 },
    itens: { rotulo: "Compromissos (um por linha)", max: 800, area: true, dica: "Ex.: 9h — Visita à UBS do Jardim América" },
    numero: { rotulo: "Número", max: 40 }, situacao: { rotulo: "Situação", max: 80 }, nome: { rotulo: "Primeiro nome", max: 60 },
    rua: { rotulo: "Rua / avenida", max: 60, dica: "Ex.: Av. Rafael Vitta (sem número de casa)" }, bairro: { rotulo: "Bairro", max: 50, dica: "Sai como “Bairro: Vila Jones”" },
    servico: { rotulo: "Serviço feito", max: 50, dica: "Ex.: Roçagem · Manutenção em vazamento" },
    destaque: { rotulo: "Destaque", max: 40 }, coautor: { rotulo: "Coautor (opcional)", max: 40, dica: "Nome de outro vereador que assina junto" },
  };
  const ROTULO_MODELO = { projeto: { numero: "Número do projeto (ex.: PL 45/2026)" }, numero: { numero: "Número em destaque (ex.: 1.234 ou 87%)", titulo: "O que o número mede" },
    emenda_entregue: { titulo: "Faixa azul (ex.: Emenda impositiva)", destaque: "Faixa amarela (ex.: Entregue!)", texto: "Texto (ex.: Novos materiais esportivos para a)",
      local: "Destaque em amarelo (ex.: Ginástica Rítmica da AGRA)" },
    data_comemorativa: { data: "Data (ex.: 15 de novembro)", titulo: "Título (ex.: Proclamação da *República*)", texto: "Texto (use **negrito** se quiser)" },
    projeto_foto: { titulo: "Tipo (ex.: Projeto de lei)", numero: "Número (ex.: Nº 104/2026)", texto: "Texto (**negrito** e *DESTAQUE SUBLINHADO*)" },
    noticia: { titulo: "Manchete", texto: "Rodapé (ex.: Saiba mais na legenda.)" } };
  const SELO_STATUS = { rascunho: "selo--atencao", pronto: "selo--acao-executada", publicado: "selo--acao-executada" };

  const imagens = new Map();
  const carregarImg = (src) => {
    if (!src) return Promise.resolve(null);
    if (!imagens.has(src)) imagens.set(src, new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; }));
    return imagens.get(src);
  };
  let info = null;
  const carregarInfo = async (forcar) => (info && !forcar ? info : (info = await api(URL_P)));
  const slug = (s) => String(s || "arte").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "arte";
  function baixar(blob, nome) {
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = nome;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  const blobDe = (canvas, tipo, q) => new Promise((ok) => canvas.toBlob(ok, tipo, q));

  /** Desenha a arte (sem marcas do editor) num canvas próprio, já com as fotos carregadas. */
  async function desenharArte(p, { indice = 0, t = 1, canvas = document.createElement("canvas"), editor = false, selecionado = null } = {}) {
    const d = p.dados || {};
    const [W, H] = PostsArte.TAMANHOS[p.formato] || PostsArte.TAMANHOS.feed;
    if (canvas.width !== W) canvas.width = W;
    if (canvas.height !== H) canvas.height = H;
    const slide = indice > 0 ? (d.slides || [])[indice - 1] || {} : null;
    const fonte = slide ? slide.imagens || {} : d.imagens || {};
    const imgs = {};
    for (const k of ["foto", "foto2", "vereador", "icone", "destaque", "antes", "depois"]) imgs[k] = await carregarImg(fonte[k]?.src);
    const total = p.formato === "carrossel" ? 1 + (d.slides || []).length : 0;
    const caixas = PostsArte.desenhar(canvas.getContext("2d"), { modelo: p.modelo, formato: p.formato, campos: d.campos || {}, imagens: imgs,
      elementos: slide ? slide.elementos || {} : d.elementos || {}, gabinete: info?.gabinete || {}, t, editor, selecionado, indice, total, slide });
    return { canvas, caixas, imgs };
  }

  function render(container, ctx) {
    return ctx.params[0] ? editor(container, ctx, Number(ctx.params[0])) : lista(container, ctx);
  }

  /* ------------------------------ Lista ------------------------------ */
  function lista(container, ctx) {
    let vivo = true;
    const filtro = { modelo: "", status: "", q: "" };
    container.innerHTML = `<h1 class="titulo-pagina">${esc(ctx.nome)}</h1>
      <p class="dica ps-regra">Artes <strong>informativas</strong> sobre o trabalho do gabinete. Por ser estrutura pública, nada de promoção pessoal,
        pedido de voto ou partido; o painel avisa quando o texto parece campanha.</p>
      <section class="cartao ps-aniv" id="ps-aniv" hidden></section>
      <div class="filtros">
        <label>Modelo<select id="ps-f-modelo"><option value="">Todos</option></select></label>
        <label>Situação<select id="ps-f-status"><option value="">Todas</option></select></label>
        <label class="filtros__busca">Buscar<input type="search" id="ps-f-q" placeholder="Título da arte"></label>
      </div>
      <div class="ps-grade" id="ps-grade"><p class="dica">Carregando…</p></div>`;
    if (Painel.pode("posts", "criar")) {
      $("#topo-acoes").innerHTML = '<button type="button" class="btn" id="ps-nova">Nova arte</button>';
      $("#ps-nova").addEventListener("click", () => novaArte());
    }

    async function carregar() {
      const qs = new URLSearchParams(Object.entries(filtro).filter(([, v]) => v));
      const r = await api(`${URL_P}?${qs}`);
      info = r;
      if (!vivo) return;
      const selM = $("#ps-f-modelo"), selS = $("#ps-f-status");
      if (selM.options.length === 1) {
        selM.insertAdjacentHTML("beforeend", r.modelos.map((m) => `<option value="${m.id}">${esc(m.nome)}</option>`).join(""));
        selS.insertAdjacentHTML("beforeend", Object.entries(r.status).map(([id, n]) => `<option value="${id}">${esc(n)}</option>`).join(""));
      }
      const grade = $("#ps-grade");
      grade.innerHTML = r.posts.length ? r.posts.map((p) => `<a class="ps-card cartao" href="#/posts/${p.id}">
          <canvas class="ps-mini ps-mini--${p.formato}" data-id="${p.id}" width="216" height="${p.formato === "story" ? 384 : 270}" aria-hidden="true"></canvas>
          <span class="ps-card__corpo"><strong>${esc(p.titulo)}</strong>
            <small>${esc(p.modelo_nome)} · ${esc(r.formatos[p.formato] || p.formato)}</small>
            <small><span class="selo ${SELO_STATUS[p.status] || ""}">${esc(r.status[p.status])}</span> ${dataBR(p.atualizado_em)}${p.demo ? ' · <span class="selo selo--demo">exemplo</span>' : ""}</small></span></a>`).join("")
        : Object.values(filtro).some(Boolean)
          ? `<div class="vazio cartao"><p>Nenhuma arte com esses filtros.</p><p class="dica"><button type="button" class="btn btn--sec" id="ps-limpar-filtros">Mostrar todas</button></p></div>`
          : `<div class="vazio cartao"><p>Nenhuma arte ainda.</p>${Painel.pode("posts", "criar") ? "<p class=\"dica\">Clique em <strong>Nova arte</strong> ou, numa demanda resolvida, em <strong>Criar arte</strong>.</p>" : ""}</div>`;
      $("#ps-limpar-filtros")?.addEventListener("click", () => {
        filtro.modelo = filtro.status = filtro.q = ""; $("#ps-f-modelo").value = ""; $("#ps-f-status").value = ""; $("#ps-f-q").value = ""; carregar();
      });
      await PostsArte.carregarFontes();
      for (const p of r.posts.slice(0, 40)) { // miniaturas
        if (!vivo) return;
        const c = grade.querySelector(`canvas[data-id="${p.id}"]`); if (!c) continue;
        const { canvas } = await desenharArte(p);
        c.getContext("2d").drawImage(canvas, 0, 0, c.width, c.height);
      }
    }

    async function aniversariantes() {
      if (!Painel.pode("municipes")) return;
      const caixa = $("#ps-aniv");
      try {
        const r = await api(`${URL_P}/aniversariantes`);
        if (!vivo) return;
        caixa.hidden = false;
        caixa.innerHTML = `<h2>Aniversariantes de hoje</h2>${r.aniversariantes.length ? `<ul class="ps-aniv__lista">${r.aniversariantes.map((a) => `<li>
            <span><strong>${esc(a.nome)}</strong> <small class="dica">${[a.bairro, a.idade ? a.idade + " anos" : ""].filter(Boolean).map(esc).join(" · ")}</small></span>
            ${a.post_id ? `<a class="btn btn--sec" href="#/posts/${a.post_id}">Abrir arte</a>`
              : Painel.pode("posts", "criar") ? `<button type="button" class="btn btn--sec" data-aniv="${a.id}">Arte em 1 clique</button>` : ""}</li>`).join("")}</ul>
          <p class="dica">A arte de aniversário é para enviar à pessoa (WhatsApp). Não publique nome ou foto de munícipe sem a autorização dela.</p>`
          : '<p class="dica">Ninguém faz aniversário hoje entre os munícipes cadastrados.</p>'}`;
        caixa.querySelectorAll("[data-aniv]").forEach((b) => b.addEventListener("click", async () => {
          b.disabled = true;
          try {
            const r2 = await post(`${URL_P}/aniversario`, { municipe_id: Number(b.dataset.aniv) });
            if (r2.whatsapp?.url) sessionStorage.setItem("posts.whatsapp." + r2.post.id, r2.whatsapp.url);
            location.hash = "#/posts/" + r2.post.id;
          } catch (e) { toast(e.message); b.disabled = false; }
        }));
      } catch (e) { caixa.hidden = true; }
    }

    $("#ps-f-modelo").addEventListener("change", (e) => { filtro.modelo = e.target.value; carregar().catch((x) => toast(x.message)); });
    $("#ps-f-status").addEventListener("change", (e) => { filtro.status = e.target.value; carregar().catch((x) => toast(x.message)); });
    $("#ps-f-q").addEventListener("input", debounce((e) => { filtro.q = e.target.value.trim(); carregar().catch((x) => toast(x.message)); }, 300));
    carregar().catch((e) => { $("#ps-grade").innerHTML = `<p class="aviso">${esc(e.message)}</p>`; });
    aniversariantes();
    return () => { vivo = false; };
  }

  async function novaArte() {
    const i = await carregarInfo();
    const aberto = Painel.dialogo({
      titulo: "Nova arte",
      html: `<fieldset class="ps-modelos"><legend>Modelo</legend>${i.modelos.filter((m) => m.id !== "aniversario").map((m, n) => `
          <label class="ps-modelo"><input type="radio" name="modelo" value="${m.id}" ${n === 0 ? "checked" : ""}><span>${esc(m.nome)}</span></label>`).join("")}
          <label class="ps-modelo"><input type="radio" name="modelo" value="aniversario"><span>Aniversário</span></label></fieldset>
        <fieldset class="ps-modelos"><legend>Formato</legend>${Object.entries(i.formatos).map(([id, n], k) => `
          <label class="ps-modelo"><input type="radio" name="formato" value="${id}" ${k === 0 ? "checked" : ""}><span>${esc(n)}</span></label>`).join("")}</fieldset>`,
      botoes: [{ valor: "cancelar", texto: "Cancelar", classe: "btn--sec", submit: false }, { valor: "ok", texto: "Criar" }],
    });
    // os stories de "atendida" já escolhem o formato story
    document.querySelectorAll('input[name="modelo"]').forEach((r) => r.addEventListener("change", () => {
      const f = i.modelos.find((m) => m.id === r.value)?.formato;
      const alvo = f && document.querySelector(`input[name="formato"][value="${f}"]`); if (alvo) alvo.checked = true;
    }));
    const { valor, form } = await aberto;
    if (valor !== "ok") return;
    try {
      const fd = new FormData(form);
      const modelo = fd.get("modelo"), formato = fd.get("formato");
      const imagens = (SLOTS[modelo] || []).includes("vereador") && i.foto_vereador ? { vereador: { src: i.foto_vereador } } : {};
      const p = await post(URL_P, { modelo, formato, dados: { campos: {}, imagens, slides: formato === "carrossel" ? [{ titulo: "", texto: "" }] : [] } });
      location.hash = "#/posts/" + p.id;
    } catch (e) { toast(e.message); }
  }

  /* ------------------------------ Editor ------------------------------ */
  function editor(container, ctx, id) {
    const est = { vivo: true, p: null, sel: null, slide: 0, salvando: false, pendente: false, arraste: null, gravando: false };
    container.innerHTML = '<p class="dica">Carregando…</p>';
    const podeEditar = Painel.pode("posts", "editar");

    const dados = () => est.p.dados;
    const slideAtual = () => (est.slide > 0 ? dados().slides[est.slide - 1] : null);
    const elementos = () => { const s = slideAtual(); return s ? (s.elementos ||= {}) : (dados().elementos ||= {}); };
    const imagensAtuais = () => { const s = slideAtual(); return s ? (s.imagens ||= {}) : (dados().imagens ||= {}); };
    const slotsAtuais = () => (est.slide > 0 ? ["foto"] : SLOTS[est.p.modelo] || []);

    async function carregar() {
      await carregarInfo();
      const p = await api(`${URL_P}/${id}`);
      if (!est.vivo) return;
      p.dados ||= {}; p.dados.campos ||= {}; p.dados.slides ||= [];
      est.p = p;
      montar();
    }

    function montar() {
      const p = est.p;
      document.title = `${p.titulo} | Posts e stories`;
      const whats = sessionStorage.getItem("posts.whatsapp." + p.id);
      $("#topo-acoes").innerHTML = (whats ? `<a class="btn btn--verde" href="${esc(whats)}" target="_blank" rel="noopener">Mensagem no WhatsApp</a>` : "") +
        (Painel.pode("posts", "excluir") ? '<button type="button" class="btn btn--sec" id="ps-excluir">Excluir</button>' : "");
      container.innerHTML = `
        <nav class="migalhas" aria-label="Caminho"><a href="#/posts">Posts e stories</a> › <span id="ps-migalha">${esc(p.titulo)}</span></nav>
        <div class="ps-editor">
          <section class="ps-palco cartao" aria-label="Arte">
            <div class="ps-laminas" id="ps-laminas" hidden></div>
            <div class="ps-tela"><canvas id="ps-canvas" tabindex="0" aria-label="Prévia da arte. Use as setas para mover o elemento escolhido."></canvas></div>
            <p class="dica">Arraste a foto, o texto e a marca na arte. Clique num elemento para escolher; setas do teclado movem; ajuste o tamanho abaixo.</p>
            <div class="ps-ajuste">
              <span>Elemento: <strong id="ps-sel">nenhum</strong></span>
              <label>Tamanho <input type="range" id="ps-escala" min="40" max="250" value="100" disabled></label>
              <button type="button" class="btn btn--sec" id="ps-restaurar">Restaurar posições</button>
            </div>
            <div class="linha-botoes ps-baixar" id="ps-baixar"></div>
            <p class="dica" id="ps-video-situacao" role="status"></p>
          </section>
          <div class="ps-lado">
            <section class="cartao ps-secao">
              <h2>Arte</h2>
              <div class="form ps-form">
                <label>Nome interno<input id="ps-titulo" maxlength="120" value="${esc(p.titulo)}"></label>
                <label>Modelo<select id="ps-modelo">${info.modelos.map((m) => `<option value="${m.id}" ${m.id === p.modelo ? "selected" : ""}>${esc(m.nome)}</option>`).join("")}</select></label>
                <label>Formato<select id="ps-formato">${Object.entries(info.formatos).map(([k, n]) => `<option value="${k}" ${k === p.formato ? "selected" : ""}>${esc(n)}</option>`).join("")}</select></label>
                <label>Situação<select id="ps-status">${Object.entries(info.status).map(([k, n]) => `<option value="${k}" ${k === p.status ? "selected" : ""}>${esc(n)}</option>`).join("")}</select></label>
              </div>
              ${p.protocolo ? `<p class="dica">Feita a partir da demanda <a href="#/demandas/${esc(p.protocolo)}">${esc(p.protocolo)}</a> (sem nome nem endereço do munícipe).</p>` : ""}
              ${p.municipe_id ? '<p class="dica">Arte de aniversário: para enviar à pessoa. Não publique sem autorização dela.</p>' : ""}
            </section>
            <section class="cartao ps-secao"><h2 id="ps-campos-titulo">Textos</h2><div class="form ps-form" id="ps-campos"></div></section>
            <section class="cartao ps-secao" id="ps-fotos-secao"><h2>Fotos</h2><div id="ps-fotos"></div></section>
            <section class="cartao ps-secao">
              <h2>Legenda e hashtags</h2>
              <div class="form ps-form">
                <label>Legenda<textarea id="ps-legenda" rows="6" maxlength="2200">${esc(p.legenda)}</textarea></label>
                <label>Hashtags<input id="ps-hashtags" maxlength="500" value="${esc(p.hashtags)}"></label>
              </div>
              <div class="linha-botoes">
                ${Painel.pode("posts", "criar") ? '<button type="button" class="btn btn--sec" id="ps-gerar">Gerar legenda</button>' : ""}
                <button type="button" class="btn btn--sec" id="ps-copiar">Copiar legenda</button>
              </div>
              <p class="dica" id="ps-legenda-modo"></p>
              <div id="ps-alertas" role="status"></div>
            </section>
            <p class="dica ps-salvo" id="ps-salvo" role="status">${podeEditar ? "Alterações são salvas sozinhas." : "Você pode ver e baixar, mas não editar."}</p>
          </div>
        </div>`;
      if (!podeEditar) container.querySelectorAll(".ps-lado input, .ps-lado select, .ps-lado textarea").forEach((e) => { if (e.id !== "ps-legenda") e.disabled = true; });
      ligar();
      montarLaminas(); montarCampos(); montarFotos(); montarBaixar(); mostrarAlertas(p.alertas || []);
      PostsArte.carregarFontes().then(() => desenhar());
    }

    /* ---------- desenho do editor ---------- */
    let caixas = {};
    let pedido = 0;
    async function desenhar() {
      if (!est.vivo || est.gravando) return;
      const n = ++pedido;
      const tmp = document.createElement("canvas");
      const r = await desenharArte(est.p, { indice: est.slide, editor: true, selecionado: est.sel, canvas: tmp });
      if (n !== pedido || !est.vivo || est.gravando) return;
      const c = $("#ps-canvas"); if (!c) return;
      c.width = tmp.width; c.height = tmp.height; c.getContext("2d").drawImage(tmp, 0, 0);
      caixas = r.caixas;
    }

    function montarLaminas() {
      const caixa = $("#ps-laminas"); const p = est.p;
      caixa.hidden = p.formato !== "carrossel";
      if (caixa.hidden) { est.slide = 0; return; }
      const total = 1 + dados().slides.length;
      if (est.slide >= total) est.slide = total - 1;
      caixa.innerHTML = `<span class="dica">Lâminas:</span>${Array.from({ length: total }, (_, i) => `<button type="button" class="chip${i === est.slide ? " ativo" : ""}" data-lamina="${i}" ${i === est.slide ? 'aria-current="true"' : ""}>${i === 0 ? "Capa" : i + 1}</button>`).join("")}
        ${podeEditar && total < 10 ? '<button type="button" class="chip" id="ps-mais-lamina">+ lâmina</button>' : ""}`;
      caixa.querySelectorAll("[data-lamina]").forEach((b) => b.addEventListener("click", () => { est.slide = Number(b.dataset.lamina); est.sel = null; montarLaminas(); montarCampos(); montarFotos(); seletor(); desenhar(); }));
      $("#ps-mais-lamina")?.addEventListener("click", () => { dados().slides.push({ titulo: "", texto: "" }); est.slide = dados().slides.length; alterou(); montarLaminas(); montarCampos(); montarFotos(); desenhar(); });
    }

    function montarCampos() {
      const p = est.p; const s = slideAtual();
      $("#ps-campos-titulo").textContent = s ? `Textos da lâmina ${est.slide + 1}` : "Textos";
      const lista = s ? ["titulo", "texto"] : (info.modelos.find((m) => m.id === p.modelo)?.campos || []);
      const fonte = s || dados().campos;
      $("#ps-campos").innerHTML = lista.map((k) => {
        const c = CAMPO[k] || { rotulo: k, max: 200 }; const rot = (!s && ROTULO_MODELO[p.modelo]?.[k]) || c.rotulo;
        return `<label>${esc(rot)}${c.area ? `<textarea data-campo="${k}" rows="${k === "itens" ? 6 : 3}" maxlength="${c.max}">${esc(fonte[k] || "")}</textarea>`
          : `<input data-campo="${k}" maxlength="${c.max}" value="${esc(fonte[k] || "")}">`}${c.dica ? `<small class="dica">${esc(c.dica)}</small>` : ""}</label>`;
      }).join("") + (s && podeEditar ? '<button type="button" class="btn btn--sec" id="ps-remover-lamina">Remover esta lâmina</button>' : "");
      $("#ps-campos").querySelectorAll("[data-campo]").forEach((e) => { e.disabled = !podeEditar; e.addEventListener("input", () => {
        const k = e.dataset.campo;
        // o nome interno acompanha o título enquanto for o nome do modelo ou o título anterior
        if (!s && (k === "titulo" || (k === "nome" && p.modelo === "aniversario") || (k === "servico" && !lista.includes("titulo")))) {
          const padrao = info.modelos.find((m) => m.id === p.modelo)?.nome;
          if (p.titulo === padrao || p.titulo === (fonte[k] || "")) { p.titulo = e.value.slice(0, 120) || padrao; $("#ps-titulo").value = p.titulo; $("#ps-migalha").textContent = p.titulo; }
        }
        fonte[k] = e.value; alterou(); desenharLogo();
      }); });
      $("#ps-remover-lamina")?.addEventListener("click", () => { dados().slides.splice(est.slide - 1, 1); est.slide -= 1; alterou(); montarLaminas(); montarCampos(); montarFotos(); desenhar(); });
    }
    const desenharLogo = debounce(desenhar, 120);

    function montarFotos() {
      const p = est.p; const slots = slotsAtuais();
      $("#ps-fotos-secao").hidden = !slots.length;
      if (!slots.length) return;
      const opcoes = [...(info.foto_vereador ? [{ src: info.foto_vereador, nome: "Foto do vereador (site)" }] : []), ...p.imagens.map((i, n) => ({ src: i.src, nome: `Foto enviada ${n + 1}` })),
        ...(p.fotos_demanda || []).map((f, n) => ({ src: f.src, nome: `Demanda: ${f.momento === "depois" ? "depois" : "antes"} ${n + 1}` }))];
      const im = imagensAtuais();
      $("#ps-fotos").innerHTML = slots.map((sl) => `<label class="ps-slot"><span>${esc(NOME_SLOT[sl])}${["projeto", "evento", "aniversario"].includes(p.modelo) && est.slide === 0 ? " (opcional)" : OPCIONAL[sl] && est.slide === 0 ? ` (${esc(OPCIONAL[sl])})` : ""}</span>
          <select data-slot="${sl}" ${podeEditar ? "" : "disabled"}><option value="">Sem foto</option>${opcoes.map((o) => `<option value="${esc(o.src)}" ${im[sl]?.src === o.src ? "selected" : ""}>${esc(o.nome)}</option>`).join("")}</select></label>`).join("") +
        (podeEditar ? `<label class="btn btn--sec ps-enviar">Enviar foto<input type="file" id="ps-arquivo" accept="image/jpeg,image/png,image/webp" hidden></label>
          <p class="dica">Use fotos do gabinete ou com autorização de quem aparece nelas.</p>` : "");
      $("#ps-fotos").querySelectorAll("[data-slot]").forEach((s) => s.addEventListener("change", () => {
        if (s.value) im[s.dataset.slot] = { src: s.value }; else delete im[s.dataset.slot];
        alterou(); desenhar();
      }));
      $("#ps-arquivo")?.addEventListener("change", async (e) => {
        const f = e.target.files[0]; if (!f) return;
        const fd = new FormData(); fd.append("foto", f);
        try {
          const r = await Painel.enviar(`${URL_P}/${p.id}/imagens`, fd);
          p.imagens.push(r);
          const vazio = slots.find((sl) => !["vereador", "icone", "destaque"].includes(sl) && !im[sl]) || slots[0];
          im[vazio] = { src: r.src };
          alterou(); montarFotos(); desenhar();
          toast("Foto enviada.");
        } catch (x) { toast(x.message); }
        e.target.value = "";
      });
    }

    function montarBaixar() {
      const p = est.p; const b = [];
      b.push('<button type="button" class="btn" data-baixar="png">Baixar PNG</button>', '<button type="button" class="btn btn--sec" data-baixar="jpg">Baixar JPG</button>');
      if (p.formato === "carrossel") b.push('<button type="button" class="btn btn--sec" data-baixar="zip">Carrossel (.zip)</button>');
      if (p.formato === "story") b.push('<button type="button" class="btn btn--sec" data-baixar="ver">Ver animação</button>', '<button type="button" class="btn" data-baixar="mp4">Baixar vídeo MP4</button>');
      $("#ps-baixar").innerHTML = b.join("");
      $("#ps-baixar").querySelectorAll("[data-baixar]").forEach((x) => x.addEventListener("click", () => baixarArte(x.dataset.baixar, x)));
    }

    async function baixarArte(tipo, botao) {
      const p = est.p; const nome = `${slug(p.titulo)}`;
      botao.disabled = true;
      try {
        if (tipo === "png" || tipo === "jpg") {
          const { canvas } = await desenharArte(p, { indice: est.slide });
          const blob = await blobDe(canvas, tipo === "png" ? "image/png" : "image/jpeg", 0.92);
          baixar(blob, `${nome}${p.formato === "carrossel" ? "-" + String(est.slide + 1).padStart(2, "0") : ""}.${tipo}`);
        } else if (tipo === "zip") {
          const arquivos = [];
          for (let i = 0; i < 1 + dados().slides.length; i++) {
            const { canvas } = await desenharArte(p, { indice: i });
            arquivos.push({ nome: `${nome}-${String(i + 1).padStart(2, "0")}.png`, blob: await blobDe(canvas, "image/png") });
          }
          baixar(await PostsArte.zip(arquivos), `${nome}-carrossel.zip`);
        } else if (tipo === "ver" || tipo === "mp4") {
          await animar(tipo === "mp4");
        }
      } catch (e) { toast(e.message); }
      finally { botao.disabled = false; }
    }

    /** Toca a animação do story no próprio canvas; com `gravar`, grava e baixa o vídeo. */
    async function animar(gravar) {
      const p = est.p; const c = $("#ps-canvas"); const sit = $("#ps-video-situacao");
      const base = await desenharArte(p, { canvas: document.createElement("canvas") }); // carrega fotos antes
      const ctx2 = c.getContext("2d"); est.gravando = true;
      const quadro = (t) => PostsArte.desenhar(ctx2, { modelo: p.modelo, formato: p.formato, campos: dados().campos, imagens: base.imgs,
        elementos: dados().elementos || {}, gabinete: info.gabinete, t, editor: false });
      try {
        if (!gravar) {
          await new Promise((ok) => { const ini = performance.now(); (function passo() { const t = (performance.now() - ini) / 7000; quadro(Math.min(1, t)); if (t < 1 && est.vivo) requestAnimationFrame(passo); else ok(); })(); });
          return;
        }
        sit.textContent = "Gravando o vídeo (7 segundos)…";
        let blob = await PostsArte.gravar(c, quadro, 7000);
        let ext = blob.type.includes("mp4") ? "mp4" : "webm";
        if (ext === "webm" && info.video_servidor) {
          sit.textContent = "Convertendo para MP4…";
          const fd = new FormData(); fd.append("video", blob, "story.webm");
          const r = await fetch(`${URL_P}/video`, { method: "POST", credentials: "same-origin", body: fd });
          if (r.ok) { blob = await r.blob(); ext = "mp4"; } else toast((await r.json().catch(() => ({}))).erro || "Não foi possível converter; baixando em WebM.");
        }
        baixar(blob, `${slug(p.titulo)}-story.${ext}`);
        sit.textContent = ext === "mp4" ? "Vídeo MP4 baixado." : "Vídeo baixado em WebM (este navegador não grava MP4 e o servidor não tem o conversor). O Instagram aceita WebM em alguns aparelhos; no Chrome, Edge ou Safari sai em MP4.";
      } finally { est.gravando = false; desenhar(); }
    }

    function mostrarAlertas(lista) {
      $("#ps-alertas").innerHTML = lista.length ? `<p class="aviso">Atenção (estrutura pública): o texto parece ter ${lista.map(esc).join(", ")}. Revise para manter o caráter informativo.</p>` : "";
    }

    /* ---------- seleção e arraste ---------- */
    const ORDEM_HIT = ["selo", "redes", "coautor", "vereador", "destaque", "logo", "texto", "depois", "antes", "foto2", "foto"];
    function seletor() {
      $("#ps-sel").textContent = est.sel ? NOME_EL[est.sel] : "nenhum";
      const r = $("#ps-escala"); r.disabled = !est.sel || !podeEditar;
      r.value = Math.round(((est.sel && elementos()[est.sel]?.s) || 1) * 100);
    }
    function pontoCanvas(ev) {
      const c = $("#ps-canvas"); const r = c.getBoundingClientRect();
      return [(ev.clientX - r.left) * (c.width / r.width), (ev.clientY - r.top) * (c.height / r.height)];
    }
    function ligar() {
      const c = $("#ps-canvas");
      c.addEventListener("pointerdown", (ev) => {
        if (est.gravando) return;
        const [x, y] = pontoCanvas(ev);
        const nome = ORDEM_HIT.find((n) => { const b = caixas[n]; return b && x >= b[0] && x <= b[0] + b[2] && y >= b[1] && y <= b[1] + b[3]; }) || null;
        est.sel = nome; seletor(); desenhar();
        if (!nome || !podeEditar) return;
        const e = (elementos()[nome] ||= {});
        est.arraste = { x, y, dx: e.dx || 0, dy: e.dy || 0, nome };
        c.setPointerCapture(ev.pointerId); ev.preventDefault();
      });
      c.addEventListener("pointermove", (ev) => {
        const a = est.arraste; if (!a) return;
        const [x, y] = pontoCanvas(ev); const e = elementos()[a.nome];
        e.dx = Math.round(a.dx + x - a.x); e.dy = Math.round(a.dy + y - a.y);
        desenhar();
      });
      const soltar = () => { if (est.arraste) { est.arraste = null; alterou(); } };
      c.addEventListener("pointerup", soltar); c.addEventListener("pointercancel", soltar);
      c.addEventListener("keydown", (ev) => {
        const passo = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] }[ev.key];
        if (ev.key === "Tab" || !podeEditar) return;
        if (!est.sel && passo) { est.sel = "texto"; seletor(); }
        if (!passo) return;
        ev.preventDefault();
        const e = (elementos()[est.sel] ||= {}); e.dx = (e.dx || 0) + passo[0]; e.dy = (e.dy || 0) + passo[1];
        alterou(); desenhar();
      });
      $("#ps-escala").addEventListener("input", (ev) => { if (!est.sel) return; (elementos()[est.sel] ||= {}).s = Number(ev.target.value) / 100; alterou(); desenhar(); });
      $("#ps-restaurar").addEventListener("click", () => { const s = slideAtual(); if (s) s.elementos = {}; else dados().elementos = {}; est.sel = null; seletor(); alterou(); desenhar(); });
      $("#ps-restaurar").disabled = !podeEditar;

      $("#ps-titulo").addEventListener("input", (e) => { est.p.titulo = e.target.value; $("#ps-migalha").textContent = e.target.value; alterou(); });
      $("#ps-modelo").addEventListener("change", (e) => { est.p.modelo = e.target.value; est.sel = null; alterou(); montarCampos(); montarFotos(); seletor(); desenhar(); });
      $("#ps-formato").addEventListener("change", (e) => {
        est.p.formato = e.target.value; est.slide = 0; est.sel = null;
        if (est.p.formato === "carrossel" && !dados().slides.length) dados().slides.push({ titulo: "", texto: "" });
        alterou(); montarLaminas(); montarCampos(); montarFotos(); montarBaixar(); seletor(); desenhar();
      });
      $("#ps-status").addEventListener("change", (e) => { est.p.status = e.target.value; alterou(); });
      $("#ps-legenda").addEventListener("input", (e) => { est.p.legenda = e.target.value; alterou(); });
      $("#ps-hashtags").addEventListener("input", (e) => { est.p.hashtags = e.target.value; alterou(); });
      $("#ps-copiar").addEventListener("click", async () => {
        const t = [est.p.legenda, est.p.hashtags].filter(Boolean).join("\n\n");
        try { await navigator.clipboard.writeText(t); toast("Legenda copiada."); } catch { toast("Não foi possível copiar; selecione o texto e copie."); }
      });
      $("#ps-gerar")?.addEventListener("click", async (ev) => {
        const b = ev.currentTarget; b.disabled = true; $("#ps-legenda-modo").textContent = "Gerando…";
        try {
          const r = await post(`${URL_P}/legenda`, { modelo: est.p.modelo, campos: dados().campos, slides: dados().slides });
          est.p.legenda = r.legenda; est.p.hashtags = (r.hashtags || []).join(" ");
          $("#ps-legenda").value = est.p.legenda; $("#ps-hashtags").value = est.p.hashtags;
          $("#ps-legenda-modo").textContent = r.aviso || (r.modo === "ia" ? "Legenda sugerida pela IA. Revise antes de publicar." : "Legenda automática (IA desligada). Revise antes de publicar.");
          mostrarAlertas(r.alertas || []);
          if (podeEditar) alterou();
        } catch (e) { $("#ps-legenda-modo").textContent = ""; toast(e.message); }
        finally { b.disabled = false; }
      });
      $("#ps-excluir")?.addEventListener("click", async () => {
        const { valor } = await Painel.dialogo({ titulo: "Excluir arte", html: `<p>Excluir <strong>${esc(est.p.titulo)}</strong> e as fotos enviadas para ela?</p>`,
          botoes: [{ valor: "nao", texto: "Cancelar", classe: "btn--sec", submit: false }, { valor: "ok", texto: "Excluir", classe: "btn--perigo" }] });
        if (valor !== "ok") return;
        try { await post(`${URL_P}/${est.p.id}`, {}, "DELETE"); est.pendente = false; toast("Arte excluída."); location.hash = "#/posts"; } catch (e) { toast(e.message); }
      });
    }

    /* ---------- gravação automática ---------- */
    const salvarDepois = debounce(() => salvar(), 1200);
    function alterou() {
      if (!podeEditar) return;
      est.pendente = true; $("#ps-salvo").textContent = "Alterações não salvas…"; salvarDepois();
    }
    async function salvar() {
      if (!est.pendente || !est.vivo && !est.pendente) return;
      if (est.salvando) { salvarDepois(); return; }
      est.salvando = true; est.pendente = false;
      const p = est.p;
      try {
        const r = await post(`${URL_P}/${p.id}`, { titulo: p.titulo, modelo: p.modelo, formato: p.formato, status: p.status, dados: p.dados,
          legenda: p.legenda, hashtags: p.hashtags, versao: p.versao }, "PATCH");
        p.versao = r.versao;
        if (est.vivo) { $("#ps-salvo").textContent = `Salvo às ${new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}.`; mostrarAlertas(r.alertas || []); }
      } catch (e) {
        if (e.status === 409) { toast(e.message); if (est.vivo) carregar(); }
        else { est.pendente = true; if (est.vivo) $("#ps-salvo").textContent = "Não foi possível salvar: " + e.message; }
      } finally { est.salvando = false; }
    }

    carregar().catch((e) => { container.innerHTML = `<p class="aviso">${esc(e.message)}</p>`; });
    return () => { est.vivo = false; if (est.pendente) salvar(); };
  }

  Painel.modulos.posts = { render };
})();
