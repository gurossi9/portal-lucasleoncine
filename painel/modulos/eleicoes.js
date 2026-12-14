/* Módulo "Eleições" (fase 13): só a estrutura. Fica desligado por padrão (MODULO_ELEICOES=0) e, mesmo ligado,
   não tem funções até o escopo ser definido com a assessoria jurídica. */
(function () {
  "use strict";
  const { esc, api } = Painel;
  function render(container, ctx) {
    container.innerHTML = `<h1 class="titulo-pagina">${esc(ctx.nome)}</h1><div class="cartao vazio-grande"><p class="dica">Carregando…</p></div>`;
    api("/api/painel/eleicoes").then((r) => {
      container.querySelector(".vazio-grande").innerHTML = `<h2>Módulo reservado</h2><p>${esc(r.aviso)}</p>
        <p class="dica">Nenhuma função está ativa. Dados de munícipes, demandas e posts do gabinete não são usados aqui.</p>`;
    }).catch((e) => { container.querySelector(".vazio-grande").innerHTML = `<p class="aviso">${esc(e.message)}</p>`; });
  }
  Painel.modulos.eleicoes = { render };
})();
