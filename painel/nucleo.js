/* Núcleo do painel: login, menu lateral, rotas (#/modulo/...), busca global e utilitários.
   Sem dependências. Todo conteúdo vindo do banco é escapado com Painel.esc(). */
(function () {
  "use strict";
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = new Intl.NumberFormat("pt-BR");
  const dataBR = (iso, hora = false) => iso ? new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", ...(hora ? { hour: "2-digit", minute: "2-digit" } : {}) }) : "—";
  const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

  const moeda = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 2 });
  const brl = (v) => moeda.format(Number(v) || 0);
  const Painel = window.Painel = { $, esc, fmt, brl, dataBR, debounce, modulos: {}, eu: null };

  /* ------------------------------ API ------------------------------ */
  class ErroApi extends Error { constructor(msg, status, corpo) { super(msg); this.status = status; this.corpo = corpo; } }
  Painel.api = async function api(url, opcoes = {}) {
    const r = await fetch(url, { credentials: "same-origin", ...opcoes, headers: { "Content-Type": "application/json", ...(opcoes.headers || {}) } });
    const d = await r.json().catch(() => ({}));
    if (r.status === 401 && !url.startsWith("/api/auth/")) { mostrarEntrar("Sua sessão terminou. Entre de novo."); throw new ErroApi(d.erro || "Sessão encerrada", 401, d); }
    if (r.status === 403 && d.pendencias?.length) { iniciar(); throw new ErroApi(d.erro, 403, d); }
    if (!r.ok) throw new ErroApi(d.erro || `Erro ${r.status}`, r.status, d);
    return d;
  };
  Painel.post = (url, corpo = {}, metodo = "POST") => Painel.api(url, { method: metodo, body: JSON.stringify(corpo) });
  /** Envio de arquivo (multipart): o navegador define o Content-Type com o separador. */
  Painel.enviar = async function enviar(url, formData) {
    const r = await fetch(url, { method: "POST", credentials: "same-origin", body: formData });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new ErroApi(d.erro || `Erro ${r.status}`, r.status, d);
    return d;
  };
  /** Catálogo (tipos, órgãos, etapas, equipe…) carregado uma vez; `forcar` recarrega depois de editar. */
  let catalogoCache = null;
  Painel.catalogo = async (forcar = false) => (catalogoCache && !forcar ? catalogoCache : (catalogoCache = await Painel.api("/api/painel/catalogo")));
  Painel.dataHoje = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  Painel.dataCurta = (iso) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "—");

  Painel.toast = function toast(msg, tipo = "") {
    const t = document.createElement("div"); t.className = "toast " + (tipo ? "toast--" + tipo : ""); t.setAttribute("role", "status"); t.textContent = msg;
    document.body.appendChild(t); setTimeout(() => t.remove(), 3200);
  };

  Painel.pode = (modulo, acao = "ver") => !!Painel.eu?.permissoes?.[modulo]?.includes(acao);

  /** Caixa de diálogo acessível (<dialog>). Retorna a promessa do botão escolhido. */
  Painel.dialogo = function dialogo({ titulo, html, botoes = [{ valor: "ok", texto: "OK" }], aoAbrir }) {
    return new Promise((ok) => {
      const d = document.createElement("dialog");
      d.className = "dialogo";
      d.innerHTML = `<form method="dialog"><h2>${esc(titulo)}</h2><div class="dialogo__corpo">${html}</div>
        <div class="linha-botoes dialogo__botoes">${botoes.map((b) => `<button class="btn ${b.classe || ""}" value="${esc(b.valor)}" ${b.submit === false ? 'type="button"' : ""}>${esc(b.texto)}</button>`).join("")}</div></form>`;
      document.body.appendChild(d);
      d.addEventListener("close", () => { ok({ valor: d.returnValue, form: d.querySelector("form") }); d.remove(); });
      d.querySelectorAll('button[type="button"]:not([data-fica])').forEach((b) => b.addEventListener("click", () => d.close(b.value)));
      d.showModal();
      if (aoAbrir) aoAbrir(d);
    });
  };

  /* ------------------------------ Entrar ------------------------------ */
  function telaAcesso(html) {
    $("#app").hidden = true; $("#acesso").hidden = false;
    $("#acesso-corpo").innerHTML = html;
    const primeiro = $("#acesso-corpo input"); if (primeiro) primeiro.focus();
  }
  const erroForm = (form, msg) => { let e = form.querySelector(".form__erro"); if (!e) { e = document.createElement("p"); e.className = "form__erro"; e.setAttribute("role", "alert"); form.prepend(e); } e.textContent = msg; };

  function mostrarEntrar(aviso = "") {
    document.title = "Entrar | Painel do Gabinete";
    telaAcesso(`<h1>Entrar</h1>${aviso ? `<p class="aviso">${esc(aviso)}</p>` : ""}
      <form class="form" id="f-entrar" novalidate>
        <label>Usuário<input name="login" autocomplete="username" autocapitalize="none" spellcheck="false" required></label>
        <label>Senha<input name="senha" type="password" autocomplete="current-password" required></label>
        <button class="btn" type="submit">Entrar</button>
      </form>`);
    $("#f-entrar").addEventListener("submit", async (e) => {
      e.preventDefault();
      const b = e.target.querySelector("button"); b.disabled = true;
      try {
        const r = await Painel.post("/api/auth/entrar", Object.fromEntries(new FormData(e.target)));
        if (r.etapa === "2fa") return mostrarCodigo(r.desafio);
        iniciar();
      } catch (err) { erroForm(e.target, err.message); b.disabled = false; }
    });
  }

  function mostrarCodigo(desafio, recuperacao = false) {
    telaAcesso(`<h1>Verificação em 2 etapas</h1>
      <p>${recuperacao ? "Digite um dos códigos de recuperação que você guardou (cada um vale uma vez)." : "Abra o app autenticador no celular e digite o código de 6 dígitos."}</p>
      <form class="form" id="f-codigo" novalidate>
        <label>${recuperacao ? "Código de recuperação" : "Código"}<input name="codigo" ${recuperacao ? 'autocapitalize="characters" placeholder="XXXX-XXXX"' : 'inputmode="numeric" pattern="[0-9 ]*" maxlength="7" autocomplete="one-time-code" placeholder="000000"'} required></label>
        <button class="btn" type="submit">Confirmar</button>
        <button class="link" type="button" id="b-alternar">${recuperacao ? "Usar o app autenticador" : "Perdi o celular: usar código de recuperação"}</button>
      </form>`);
    $("#b-alternar").addEventListener("click", () => mostrarCodigo(desafio, !recuperacao));
    $("#f-codigo").addEventListener("submit", async (e) => {
      e.preventDefault();
      const b = e.target.querySelector("button[type=submit]"); b.disabled = true;
      try {
        const r = await Painel.post("/api/auth/2fa", { desafio, codigo: new FormData(e.target).get("codigo") });
        if (r.recuperacao_usada) sessionStorage.setItem("aviso-recuperacao", "1");
        iniciar();
      } catch (err) {
        if (err.status === 401 && /tempo/.test(err.message)) return mostrarEntrar(err.message);
        erroForm(e.target, err.message); b.disabled = false;
      }
    });
  }

  /** Troca de senha obrigatória e 2FA do Titular, antes de liberar o painel. */
  function mostrarPendencias(pendencias) {
    const conta = Painel.modulos.conta;
    if (pendencias.includes("trocar_senha")) {
      telaAcesso(`<h1>Crie sua senha</h1><p>No primeiro acesso (ou depois que a senha foi redefinida), escolha uma senha só sua.</p><div id="pend"></div>`);
      return conta.formSenha($("#pend"), { obrigatoria: true, aoConcluir: iniciar });
    }
    if (pendencias.includes("ativar_2fa")) {
      telaAcesso(`<h1>Ative a verificação em 2 etapas</h1><p>Para o perfil Titular ela é obrigatória: além da senha, o login pede um código do app autenticador do celular.</p><div id="pend"></div>`);
      return conta.fluxo2fa($("#pend"), { aoConcluir: iniciar });
    }
  }

  /* ------------------------------ App ------------------------------ */
  async function iniciar() {
    let eu;
    try { eu = await Painel.api("/api/auth/eu"); }
    catch (err) { return mostrarEntrar(err.status === 401 ? "" : err.message); }
    Painel.eu = eu;
    $("#acesso-gabinete").textContent = eu.gabinete.nome;
    if (eu.pendencias.length) return mostrarPendencias(eu.pendencias);
    montarApp();
  }
  Painel.recarregarEu = iniciar;

  function montarApp() {
    const eu = Painel.eu;
    $("#acesso").hidden = true; $("#app").hidden = false;
    $("#menu-gabinete").textContent = eu.gabinete.nome;
    $("#faixa-demo").hidden = !eu.demonstracao;
    $("#menu-eu").innerHTML = `<span class="avatar" aria-hidden="true">${esc(iniciais(eu.usuario.nome))}</span><span><strong>${esc(eu.usuario.nome)}</strong><small>${esc(eu.usuario.perfil_nome)}</small></span>`;
    $("#menu-suporte").hidden = !Painel.pode("suporte");
    $("#menu-suporte").onclick = () => sessionStorage.setItem("suporte.origem", location.hash.slice(0, 80));
    $("#menu-eu").setAttribute("aria-label", `Minha conta: ${eu.usuario.nome}, ${eu.usuario.perfil_nome}`);

    const grupos = {};
    for (const [id, m] of Object.entries(eu.modulos)) if (m.grupo && Painel.pode(id)) (grupos[m.grupo] ||= []).push([id, m]);
    $("#menu-itens").innerHTML = ["Atendimento", "Mandato", "Gestão"].filter((g) => grupos[g]).map((g) => `
      <div class="menu__grupo"><h2>${g}</h2><ul>${grupos[g].map(([id, m]) =>
        `<li><a href="#/${id}" data-modulo="${id}">${icone(id)}<span>${esc(m.nome)}</span>${Painel.modulos[id] ? "" : '<small class="menu__breve">em breve</small>'}</a></li>`).join("")}</ul></div>`).join("");

    if (sessionStorage.getItem("aviso-recuperacao")) {
      sessionStorage.removeItem("aviso-recuperacao");
      Painel.toast("Você entrou com um código de recuperação. Ele não vale mais. Se perdeu o celular, reconfigure o 2FA em Minha conta.");
    }
    $("#btn-avisos").hidden = false;
    atualizarAvisos();
    if (!montarApp.ligado) ligarEventos();
    montarApp.ligado = true;
    rotear();
  }

  function iniciais(nome) { return String(nome).replace(/[^\p{L}\s]/gu, " ").split(/\s+/).filter((p) => p.length > 2).slice(0, 2).map((p) => p[0]).join("").toUpperCase() || "?"; }

  function ligarEventos() {
    window.addEventListener("hashchange", rotear);
    $("#btn-sair").addEventListener("click", async () => { await Painel.post("/api/auth/sair").catch(() => {}); Painel.eu = null; location.hash = ""; mostrarEntrar("Você saiu do painel."); });
    $("#btn-menu").addEventListener("click", () => abrirMenu(!$("#menu").classList.contains("menu--aberto")));
    $("#veu-menu").addEventListener("click", () => abrirMenu(false));
    ligarBusca();
    $("#btn-avisos").addEventListener("click", (e) => { e.stopPropagation(); abrirAvisos(); });
    document.addEventListener("click", (e) => { if (!e.target.closest("#avisos-caixa, #btn-avisos")) $("#avisos-caixa").hidden = true; });
    setInterval(() => { if (Painel.eu && !$("#app").hidden) atualizarAvisos(); }, 60000);
  }

  /* ------------------------------ Avisos (sino) ------------------------------ */
  let avisosAba = "nao_lidos";
  async function atualizarAvisos() {
    try {
      const r = await Painel.api("/api/painel/avisos");
      const n = r.nao_lidos;
      $("#avisos-contador").textContent = n > 99 ? "99+" : n; $("#avisos-contador").hidden = !n;
      $("#btn-avisos").setAttribute("aria-label", n ? `Avisos: ${n} não lido(s)` : "Avisos: nenhum novo");
      return r;
    } catch { return null; }
  }
  async function abrirAvisos() {
    const caixa = $("#avisos-caixa");
    if (!caixa.hidden) { caixa.hidden = true; return; }
    const r = await atualizarAvisos(); if (!r) return;
    const lista = avisosAba === "nao_lidos" ? r.avisos.filter((a) => !a.lido_em) : r.avisos;
    caixa.innerHTML = `<div class="avisos__topo"><strong>Avisos</strong>
        <div class="avisos__abas"><button type="button" data-aba="nao_lidos" aria-pressed="${avisosAba === "nao_lidos"}">Não lidos (${r.nao_lidos})</button><button type="button" data-aba="todos" aria-pressed="${avisosAba === "todos"}">Todos</button></div></div>
      ${lista.length ? `<ul class="avisos__lista">${lista.map((a) => `<li class="${a.lido_em ? "" : "nao-lido"}"><a href="${esc(a.link || "#")}" data-id="${a.id}">
        <strong>${esc(a.titulo)}</strong>${a.texto ? `<small>${esc(a.texto)}</small>` : ""}<small class="dica">${dataBR(a.criado_em, true)}</small></a></li>`).join("")}</ul>`
        : '<p class="vazio">Nenhum aviso por aqui.</p>'}
      ${r.nao_lidos ? '<div class="linha-botoes"><button type="button" class="btn btn--sec" id="avisos-ler">Marcar todos como lidos</button></div>' : ""}`;
    caixa.hidden = false;
    caixa.querySelectorAll("[data-aba]").forEach((b) => b.addEventListener("click", () => { avisosAba = b.dataset.aba; caixa.hidden = true; abrirAvisos(); }));
    caixa.querySelectorAll("a[data-id]").forEach((a) => a.addEventListener("click", () => { Painel.post("/api/painel/avisos/lidos", { ids: [Number(a.dataset.id)] }).then(atualizarAvisos).catch(() => {}); caixa.hidden = true; }));
    $("#avisos-ler")?.addEventListener("click", async () => { await Painel.post("/api/painel/avisos/lidos", {}); caixa.hidden = true; atualizarAvisos(); });
  }
  Painel.atualizarAvisos = atualizarAvisos;
  function abrirMenu(abrir) {
    $("#menu").classList.toggle("menu--aberto", abrir); $("#veu-menu").hidden = !abrir;
    $("#btn-menu").setAttribute("aria-expanded", String(abrir));
    if (abrir) $("#menu a").focus();
  }

  /* ------------------------------ Rotas ------------------------------ */
  let limpezaAtual = null;
  function rotear() {
    if (!Painel.eu || $("#app").hidden) return;
    let h = decodeURIComponent(location.hash.slice(1));
    // links antigos: /painel/#LL-2026-000001 (WhatsApp/e-mail/planilha do gabinete)
    if (/^[A-Z]{1,4}-\d{4}-\d{6}$/.test(h)) { location.replace("#/demandas/" + h); return; }
    const partes = h.replace(/^\//, "").split("/").filter(Boolean);
    let modulo = partes[0];
    if (!modulo || !Painel.eu.modulos[modulo] && modulo !== "conta") {
      const inicial = Painel.pode("painel") ? "painel" : Object.keys(Painel.eu.permissoes).find((m) => Painel.modulos[m] && Painel.eu.modulos[m]?.grupo) || "conta";
      location.replace("#/" + inicial); return;
    }
    if (modulo !== "conta" && !Painel.pode(modulo)) { telaSemAcesso(); return; }

    if (typeof limpezaAtual === "function") limpezaAtual();
    limpezaAtual = null;
    abrirMenu(false);
    $("#topo-acoes").innerHTML = "";
    document.querySelectorAll("#menu-itens a").forEach((a) => { if (a.dataset.modulo === modulo) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });

    const def = Painel.modulos[modulo] || Painel.modulos["em-breve"];
    const nome = modulo === "conta" ? "Minha conta" : Painel.eu.modulos[modulo]?.nome || "";
    document.title = `${nome} | ${Painel.eu.gabinete.nome}`;
    const conteudo = $("#conteudo");
    conteudo.innerHTML = "";
    try {
      limpezaAtual = def.render(conteudo, { modulo, params: partes.slice(1), nome });
    } catch (err) { conteudo.innerHTML = `<p class="aviso">${esc(err.message)}</p>`; }
    if (!rotear.primeira) conteudo.focus({ preventScroll: true });
    rotear.primeira = false;
  }
  rotear.primeira = true;

  function telaSemAcesso() {
    $("#conteudo").innerHTML = `<section class="cartao vazio-grande"><h1>Sem acesso</h1><p>Seu perfil não tem permissão para esta área. Fale com o Titular ou com a chefia do gabinete.</p></section>`;
  }

  /* ------------------------------ Busca global ------------------------------ */
  function ligarBusca() {
    const input = $("#busca-global"), caixa = $("#busca-resultados");
    let itens = [], ativo = -1;
    const fechar = () => { caixa.hidden = true; input.setAttribute("aria-expanded", "false"); ativo = -1; };
    const marcar = (i) => { ativo = i; itens.forEach((a, j) => a.setAttribute("aria-selected", String(j === i))); itens[i]?.scrollIntoView({ block: "nearest" }); };
    const buscar = debounce(async () => {
      const q = input.value.trim();
      if (q.length < 2) return fechar();
      try {
        const r = await Painel.api("/api/painel/busca?q=" + encodeURIComponent(q));
        caixa.innerHTML = r.grupos.length ? r.grupos.map((g) => `<div class="busca__grupo"><h3>${esc(g.titulo)}</h3>${g.itens.map((i) =>
          `<a role="option" href="${esc(i.link)}"><strong>${esc(i.titulo)}</strong>${i.selo ? ` <span class="selo">${esc(i.selo)}</span>` : ""}<small>${esc(i.subtitulo)}</small></a>`).join("")}</div>`).join("")
          : `<p class="vazio">Nada encontrado para “${esc(q)}”.</p>`;
        itens = [...caixa.querySelectorAll("a")];
        itens.forEach((a) => a.addEventListener("click", () => { fechar(); input.value = ""; }));
        caixa.hidden = false; input.setAttribute("aria-expanded", "true"); ativo = -1;
      } catch { /* sessão/erro já tratados */ }
    }, 250);
    input.addEventListener("input", buscar);
    input.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown" && itens.length) { e.preventDefault(); marcar(Math.min(itens.length - 1, ativo + 1)); }
      else if (e.key === "ArrowUp" && itens.length) { e.preventDefault(); marcar(Math.max(0, ativo - 1)); }
      else if (e.key === "Enter" && itens[ativo]) { e.preventDefault(); location.hash = itens[ativo].getAttribute("href"); fechar(); input.value = ""; }
      else if (e.key === "Escape") { fechar(); }
    });
    document.addEventListener("click", (e) => { if (!e.target.closest(".busca")) fechar(); });
    document.addEventListener("keydown", (e) => {
      if (e.key === "/" && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) && !document.activeElement?.isContentEditable && !document.querySelector("dialog[open]")) { e.preventDefault(); input.focus(); }
    });
  }

  /* ------------------------------ Ícones do menu ------------------------------ */
  const ICONES = {
    painel: "M4 13h6V4H4zM14 20h6v-9h-6zM4 20h6v-4H4zM14 4v4h6V4z",
    assistente: "M12 3a7 7 0 0 0-7 7c0 2.4 1.2 4.5 3 5.7V20l3.2-2.1c.3 0 .5.1.8.1a7 7 0 0 0 0-14zM9 10h.01M12 10h.01M15 10h.01",
    demandas: "M9 4h6l1 2h3v14H5V6h3zM9 11h6M9 15h4",
    municipes: "M16 19v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1M9.5 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6M21 19v-1a4 4 0 0 0-3-3.9M16 4.1a3 3 0 0 1 0 5.8",
    mapa: "M9 4 3 6v14l6-2 6 2 6-2V4l-6 2zM9 4v14M15 6v14",
    agenda: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4",
    planner: "M5 4h14v16H5zM8 8h8M8 12h8M8 16h5",
    documentos: "M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6",
    camara: "M3 9.5 12 4l9 5.5M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20.5h18",
    eleicoes: "M5 11h14v9H5zM9 11V7l3-3 3 3v4M10 15h4",
    posts: "M4 4h16v16H4zM4 15l4.5-4.5 4 4L15 12l5 5M15.5 8.5h.01",
    suporte: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01",
    prestacao: "M4 20V10M10 20V4M16 20v-7M22 20H2",
    equipe: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1",
    mandato: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2V21a2 2 0 1 1-4 0v-.1A1.7 1.7 0 0 0 7 19.4a1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 1.2 14H1a2 2 0 1 1 0-4h.1A1.7 1.7 0 0 0 4.6 9a1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 9 4.6V4a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 2.9 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0 1.2 2.9H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1",
  };
  const icone = (id) => `<svg class="menu__icone" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONES[id] || ICONES.documentos}"/></svg>`;

  document.addEventListener("DOMContentLoaded", iniciar);
})();
