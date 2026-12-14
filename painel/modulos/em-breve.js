/* Tela provisória para módulos que chegam em fases seguintes. */
(function () {
  "use strict";
  const { esc } = Painel;
  Painel.modulos["em-breve"] = {
    render(container, ctx) {
      const m = Painel.eu.modulos[ctx.modulo] || {};
      container.innerHTML = `<h1 class="titulo-pagina">${esc(ctx.nome || m.nome || "")}</h1>
        <section class="cartao vazio-grande"><h2>Em construção</h2>
        <p>Esta área chega na fase ${esc(m.fase ?? "?")} do plano da plataforma. Por enquanto, use as áreas já disponíveis no menu.</p></section>`;
    },
  };
})();
