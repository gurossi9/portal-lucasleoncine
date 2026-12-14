/* Minha conta: trocar senha e verificação em 2 etapas (app autenticador + códigos de recuperação).
   formSenha e fluxo2fa também são usados nas telas obrigatórias do primeiro acesso. */
(function () {
  "use strict";
  const { $, esc } = Painel;

  const erroForm = (form, msg) => {
    let e = form.querySelector(".form__erro");
    if (!e) { e = document.createElement("p"); e.className = "form__erro"; e.setAttribute("role", "alert"); form.prepend(e); }
    e.textContent = msg;
  };

  /** Formulário de troca de senha. */
  function formSenha(alvo, { obrigatoria = false, aoConcluir } = {}) {
    alvo.innerHTML = `<form class="form" novalidate>
      <label>Senha atual${obrigatoria ? " (a provisória que você recebeu)" : ""}<input name="atual" type="password" autocomplete="current-password" required></label>
      <label>Nova senha<input name="nova" type="password" autocomplete="new-password" minlength="10" required aria-describedby="dica-senha"></label>
      <small class="dica" id="dica-senha">Pelo menos 10 caracteres. Uma frase curta que só você conhece funciona bem (ex.: "cafe-forte-de-manha").</small>
      <label>Repita a nova senha<input name="repete" type="password" autocomplete="new-password" required></label>
      <div class="linha-botoes"><button class="btn" type="submit">Salvar senha</button></div>
    </form>`;
    const f = alvo.querySelector("form");
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const d = Object.fromEntries(new FormData(f));
      if (d.nova !== d.repete) return erroForm(f, "As duas senhas novas não são iguais.");
      if (d.nova.length < 10) return erroForm(f, "A senha precisa ter pelo menos 10 caracteres.");
      const b = f.querySelector("button"); b.disabled = true;
      try { await Painel.post("/api/auth/senha", { atual: d.atual, nova: d.nova }); Painel.toast("Senha alterada"); aoConcluir?.(); }
      catch (err) { erroForm(f, err.message); b.disabled = false; }
    });
  }

  function qrSvg(texto) {
    const q = qrcode(0, "M"); q.addData(texto); q.make();
    return q.createSvgTag({ cellSize: 5, margin: 2, scalable: true, alt: "QR Code para o app autenticador" });
  }

  /** Configura o 2FA: QR Code → código de confirmação → códigos de recuperação. */
  async function fluxo2fa(alvo, { aoConcluir } = {}) {
    alvo.innerHTML = '<p class="dica">Preparando…</p>';
    let dados;
    try { dados = await Painel.post("/api/auth/2fa/iniciar"); }
    catch (err) { alvo.innerHTML = `<p class="aviso">${esc(err.message)}</p>`; return; }
    const segredoFormatado = dados.segredo.match(/.{1,4}/g).join(" ");
    alvo.innerHTML = `
      <ol class="passos-2fa">
        <li>Instale um app autenticador no celular (Google Authenticator, Microsoft Authenticator ou outro).</li>
        <li>No app, toque em <strong>adicionar</strong> e aponte a câmera para o QR Code:
          <div class="qr">${qrSvg(dados.uri)}</div>
          <details><summary>Não consegue ler o QR Code?</summary><p>Digite esta chave no app: <code class="chave">${esc(segredoFormatado)}</code></p></details></li>
        <li>Digite o código de 6 dígitos que o app mostra:</li>
      </ol>
      <form class="form" novalidate>
        <label>Código do app<input name="codigo" inputmode="numeric" pattern="[0-9 ]*" maxlength="7" autocomplete="one-time-code" placeholder="000000" required></label>
        <div class="linha-botoes"><button class="btn" type="submit">Ativar</button></div>
      </form>`;
    const f = alvo.querySelector("form");
    f.querySelector("input").focus();
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const b = f.querySelector("button"); b.disabled = true;
      try {
        const r = await Painel.post("/api/auth/2fa/ativar", { codigo: new FormData(f).get("codigo") });
        mostrarCodigos(alvo, r.codigos_recuperacao, aoConcluir);
      } catch (err) { erroForm(f, err.message); b.disabled = false; }
    });
  }

  function mostrarCodigos(alvo, codigos, aoConcluir) {
    alvo.innerHTML = `<div class="aviso aviso--ok" role="status">Verificação em 2 etapas ativada.</div>
      <h2 class="subtitulo">Guarde seus códigos de recuperação</h2>
      <p>Se perder o celular, cada código abaixo permite entrar <strong>uma vez</strong>. Imprima ou anote e guarde em lugar seguro. Eles não aparecem de novo.</p>
      <ul class="codigos">${codigos.map((c) => `<li><code>${esc(c)}</code></li>`).join("")}</ul>
      <div class="linha-botoes"><button class="btn btn--sec" type="button" id="b-copiar">Copiar</button><button class="btn btn--sec" type="button" id="b-imprimir-cod">Imprimir</button></div>
      <label class="confirma"><input type="checkbox" id="c-guardei"> Guardei os códigos em lugar seguro</label>
      <div class="linha-botoes"><button class="btn" type="button" id="b-continuar" disabled>Continuar</button></div>`;
    $("#b-copiar").addEventListener("click", () => navigator.clipboard?.writeText(codigos.join("\n")).then(() => Painel.toast("Códigos copiados")));
    $("#b-imprimir-cod").addEventListener("click", () => window.print());
    $("#c-guardei").addEventListener("change", (e) => { $("#b-continuar").disabled = !e.target.checked; });
    $("#b-continuar").addEventListener("click", () => aoConcluir?.());
  }

  /** Tela "Minha conta". */
  function render(container) {
    const u = Painel.eu.usuario;
    container.innerHTML = `<h1 class="titulo-pagina">Minha conta</h1>
      <div class="grade">
        <section class="cartao"><h2>Seus dados</h2>
          <dl class="dados"><dt>Nome</dt><dd>${esc(u.nome)}</dd><dt>Usuário</dt><dd>${esc(u.login)}</dd><dt>Perfil</dt><dd>${esc(u.perfil_nome)}</dd>${u.email ? `<dt>E-mail</dt><dd>${esc(u.email)}</dd>` : ""}</dl>
          <p class="dica">Para mudar nome, e-mail ou perfil, fale com o Titular ou com a chefia (Equipe).</p></section>
        <section class="cartao"><h2>Trocar senha</h2><div id="c-senha"></div></section>
        <section class="cartao cartao--largo"><h2>Verificação em 2 etapas</h2><div id="c-2fa"></div></section>
      </div>`;
    formSenha($("#c-senha"), { aoConcluir: () => formSenha($("#c-senha")) });
    estado2fa();
  }

  function estado2fa() {
    const u = Painel.eu.usuario, alvo = $("#c-2fa");
    if (!alvo) return;
    const obrigatorio = u.perfil === "titular" && !Painel.eu.demonstracao;
    alvo.innerHTML = u.totp_ativo
      ? `<p><span class="selo selo--atendida">Ativada</span> Ao entrar, além da senha, você digita o código do app autenticador.</p>
         <div class="linha-botoes"><button class="btn btn--sec" type="button" id="b-refazer">Trocar de celular / gerar novos códigos</button>
         ${obrigatorio ? "" : '<button class="btn btn--sec" type="button" id="b-desligar">Desativar</button>'}</div>
         ${obrigatorio ? '<p class="dica">Para o perfil Titular a verificação em 2 etapas é obrigatória.</p>' : ""}`
      : `<p><span class="selo">Desativada</span> Recomendado para todos: protege a conta mesmo se a senha vazar.</p>
         <div class="linha-botoes"><button class="btn" type="button" id="b-ativar">Ativar</button></div>`;
    const reconfigurar = () => fluxo2fa(alvo, { aoConcluir: async () => { await Painel.recarregarEu(); location.hash = "#/conta"; } });
    $("#b-ativar")?.addEventListener("click", reconfigurar);
    $("#b-refazer")?.addEventListener("click", reconfigurar);
    $("#b-desligar")?.addEventListener("click", async () => {
      const r = await Painel.dialogo({ titulo: "Desativar verificação em 2 etapas", html: '<label class="form">Confirme sua senha<input name="senha" type="password" autocomplete="current-password" required></label>',
        botoes: [{ valor: "nao", texto: "Cancelar", classe: "btn--sec", submit: false }, { valor: "sim", texto: "Desativar" }] });
      if (r.valor !== "sim") return;
      try { await Painel.post("/api/auth/2fa/desativar", { senha: new FormData(r.form).get("senha") }); Painel.toast("Verificação em 2 etapas desativada"); await Painel.recarregarEu(); }
      catch (err) { Painel.toast(err.message, "erro"); }
    });
  }

  Painel.modulos.conta = { render, formSenha, fluxo2fa };
})();
