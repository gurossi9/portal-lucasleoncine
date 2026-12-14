/* Equipe: membros do gabinete, matriz de permissões (só o Titular edita) e registro de auditoria. */
(function () {
  "use strict";
  const { $, esc } = Painel;
  const quando = (iso) => (iso ? new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }) : "—");

  function render(container, ctx) {
    const aba = ctx.params[0] || "membros";
    container.innerHTML = `<h1 class="titulo-pagina">Equipe</h1>
      <nav class="abas" aria-label="Seções da equipe">
        <a href="#/equipe" ${aba === "membros" ? 'aria-current="page"' : ""}>Membros</a>
        <a href="#/equipe/permissoes" ${aba === "permissoes" ? 'aria-current="page"' : ""}>Permissões</a>
        ${Painel.pode("auditoria") ? `<a href="#/equipe/auditoria" ${aba === "auditoria" ? 'aria-current="page"' : ""}>Auditoria</a>` : ""}
      </nav><div id="eq-corpo"><p class="dica">Carregando…</p></div>`;
    const corpo = $("#eq-corpo");
    ({ membros, permissoes, auditoria }[aba] || membros)(corpo).catch((e) => { corpo.innerHTML = `<p class="aviso">${esc(e.message)}</p>`; });
  }

  /* ---------------- Membros ---------------- */
  async function membros(el) {
    const r = await Painel.api("/api/painel/equipe");
    const eu = Painel.eu.usuario;
    const perfisSelect = (atual) => Object.entries(r.perfis)
      .filter(([p]) => p !== "titular" || eu.perfil === "titular" || atual === "titular")
      .map(([p, d]) => `<option value="${p}" ${p === atual ? "selected" : ""}>${esc(d.nome)}</option>`).join("");

    el.innerHTML = `<section class="cartao">
      <div class="cartao__topo"><h2>Membros (${r.usuarios.filter((u) => u.ativo).length} ativos)</h2>
        ${r.pode.criar ? '<button class="btn" type="button" id="b-novo">Adicionar membro</button>' : ""}</div>
      <div class="tabela-rolagem"><table class="tabela"><thead><tr><th>Nome</th><th>Usuário</th><th>Perfil</th><th>2 etapas</th><th>Último acesso</th><th></th></tr></thead>
      <tbody>${r.usuarios.map((u) => `<tr class="${u.ativo ? "" : "inativo"}">
        <td><strong>${esc(u.nome)}</strong>${u.id === r.eu ? ' <small class="dica">(você)</small>' : ""}${u.ativo ? "" : ' <span class="selo">desativado</span>'}${u.email ? `<br><small class="dica">${esc(u.email)}</small>` : ""}</td>
        <td>${esc(u.login)}</td><td>${esc(u.perfil_nome)}</td>
        <td>${u.totp_ativo ? '<span class="selo selo--atendida">ativa</span>' : '<span class="selo">não</span>'}</td>
        <td>${u.deve_trocar_senha ? '<small class="dica">ainda não entrou</small>' : quando(u.ultimo_acesso)}</td>
        <td>${r.pode.editar && (u.perfil !== "titular" || eu.perfil === "titular") ? `<button class="btn btn--sec" type="button" data-editar="${u.id}">Gerenciar</button>` : ""}</td>
      </tr>`).join("")}</tbody></table></div>
      <p class="dica">Perfis: Titular (vereador, tudo), Chefe de Gabinete (tudo menos alterar o Titular e as permissões), Assessor e Recepção. Ajuste o que cada perfil faz na aba Permissões.</p></section>`;

    $("#b-novo")?.addEventListener("click", async () => {
      const d = await Painel.dialogo({ titulo: "Adicionar membro",
        html: `<div class="form"><label>Nome completo<input name="nome" required maxlength="120"></label>
          <label>Usuário (para entrar)<input name="login" required maxlength="40" autocapitalize="none" spellcheck="false" placeholder="ex.: maria.silva"></label>
          <label>E-mail (opcional)<input name="email" type="email" maxlength="120"></label>
          <label>Perfil<select name="perfil">${perfisSelect("assessor")}</select></label></div>`,
        botoes: [{ valor: "nao", texto: "Cancelar", classe: "btn--sec", submit: false }, { valor: "sim", texto: "Adicionar" }] });
      if (d.valor !== "sim") return;
      try {
        const res = await Painel.post("/api/painel/equipe", Object.fromEntries(new FormData(d.form)));
        await mostrarSenha(res.usuario, res.senha_provisoria, "Membro adicionado");
        membros(el);
      } catch (e) { Painel.toast(e.message, "erro"); }
    });

    el.querySelectorAll("[data-editar]").forEach((b) => b.addEventListener("click", () => gerenciar(r.usuarios.find((u) => u.id === Number(b.dataset.editar)), r, perfisSelect, () => membros(el))));
  }

  function mostrarSenha(u, senha, titulo) {
    return Painel.dialogo({ titulo,
      html: `<p>Passe para <strong>${esc(u.nome)}</strong> os dados abaixo, pessoalmente ou por mensagem privada. A senha provisória aparece <strong>só agora</strong> e deve ser trocada no primeiro acesso.</p>
        <dl class="dados"><dt>Usuário</dt><dd><code>${esc(u.login)}</code></dd><dt>Senha provisória</dt><dd><code class="chave">${esc(senha)}</code></dd></dl>`,
      botoes: [{ valor: "ok", texto: "Já anotei" }] });
  }

  async function gerenciar(u, r, perfisSelect, recarregar) {
    const proprio = u.id === r.eu;
    const d = await Painel.dialogo({ titulo: `Gerenciar ${u.nome}`,
      html: `<div class="form"><label>Nome<input name="nome" value="${esc(u.nome)}" required maxlength="120"></label>
        <label>E-mail<input name="email" type="email" value="${esc(u.email || "")}" maxlength="120"></label>
        <label>Perfil<select name="perfil" ${proprio ? "disabled" : ""}>${perfisSelect(u.perfil)}</select></label>
        ${proprio ? '<p class="dica">Você não pode mudar o seu próprio perfil nem se desativar.</p>' : ""}</div>
        <div class="linha-botoes">
          ${proprio ? "" : '<button class="btn btn--sec" type="button" value="senha">Redefinir senha</button>'}
          ${!proprio && u.totp_ativo ? '<button class="btn btn--sec" type="button" value="2fa">Redefinir 2 etapas</button>' : ""}
          ${!proprio && r.pode.excluir ? `<button class="btn btn--sec" type="button" value="${u.ativo ? "desativar" : "reativar"}">${u.ativo ? "Desativar acesso" : "Reativar acesso"}</button>` : ""}
        </div>`,
      botoes: [{ valor: "nao", texto: "Cancelar", classe: "btn--sec", submit: false }, { valor: "salvar", texto: "Salvar" }] });

    try {
      if (d.valor === "salvar") {
        const dados = Object.fromEntries(new FormData(d.form));
        await Painel.post(`/api/painel/equipe/${u.id}`, dados, "PATCH");
        Painel.toast("Dados salvos"); if (proprio) await Painel.recarregarEu(); else recarregar();
      } else if (d.valor === "senha") {
        if (!await confirmar(`Gerar uma nova senha provisória para ${u.nome}? A pessoa sai de todos os aparelhos.`)) return;
        const res = await Painel.post(`/api/painel/equipe/${u.id}/senha`);
        await mostrarSenha(u, res.senha_provisoria, "Senha redefinida"); recarregar();
      } else if (d.valor === "2fa") {
        if (!await confirmar(`Desligar a verificação em 2 etapas de ${u.nome}? Use quando a pessoa perdeu o celular. Ela vai configurar de novo ao entrar.`)) return;
        await Painel.post(`/api/painel/equipe/${u.id}/2fa`); Painel.toast("Verificação em 2 etapas redefinida"); recarregar();
      } else if (d.valor === "desativar" || d.valor === "reativar") {
        const ativo = d.valor === "reativar";
        if (!ativo && !await confirmar(`Desativar o acesso de ${u.nome}? A pessoa sai na hora. O histórico do que ela fez continua guardado.`)) return;
        await Painel.post(`/api/painel/equipe/${u.id}`, { ativo }, "PATCH");
        Painel.toast(ativo ? "Acesso reativado" : "Acesso desativado"); recarregar();
      }
    } catch (e) { Painel.toast(e.message, "erro"); }
  }

  async function confirmar(texto) {
    const r = await Painel.dialogo({ titulo: "Confirmar", html: `<p>${esc(texto)}</p>`,
      botoes: [{ valor: "nao", texto: "Cancelar", classe: "btn--sec", submit: false }, { valor: "sim", texto: "Confirmar" }] });
    return r.valor === "sim";
  }

  /* ---------------- Permissões ---------------- */
  async function permissoes(el) {
    const r = await Painel.api("/api/painel/permissoes");
    const perfis = Object.keys(r.perfis).filter((p) => p !== "titular");
    let perfil = perfis[0];
    const desenhar = () => {
      const m = r.matriz[perfil] || {};
      const editavel = r.pode_editar;
      el.innerHTML = `<section class="cartao">
        <div class="cartao__topo"><h2>O que cada perfil pode fazer</h2>
          <label class="inline">Perfil <select id="p-perfil">${perfis.map((p) => `<option value="${p}" ${p === perfil ? "selected" : ""}>${esc(r.perfis[p].nome)}</option>`).join("")}</select></label></div>
        ${editavel ? "" : '<p class="dica">Só o Titular altera as permissões. Você está vendo em modo leitura.</p>'}
        <p class="dica">O Titular sempre pode tudo. As permissões valem no servidor: um botão escondido não é a única proteção.</p>
        <div class="tabela-rolagem"><table class="tabela tabela--matriz"><thead><tr><th>Área</th>${r.acoes.map((a) => `<th>${esc(r.acoes_nome[a])}</th>`).join("")}</tr></thead>
        <tbody>${Object.entries(r.modulos).map(([id, mod]) => `<tr><th scope="row">${esc(mod.nome)}${mod.fase > 1 ? ` <small class="dica">(fase ${mod.fase})</small>` : ""}</th>
          ${r.acoes.map((a) => `<td><input type="checkbox" aria-label="${esc(mod.nome)}: ${esc(r.acoes_nome[a])}" data-m="${id}" data-a="${a}" ${(m[id] || []).includes(a) ? "checked" : ""} ${editavel ? "" : "disabled"}></td>`).join("")}</tr>`).join("")}</tbody></table></div>
        ${editavel ? '<div class="linha-botoes"><button class="btn" type="button" id="p-salvar">Salvar permissões</button></div>' : ""}</section>`;
      $("#p-perfil").addEventListener("change", (e) => { perfil = e.target.value; desenhar(); });
      $("#p-salvar")?.addEventListener("click", async () => {
        const modulos = {};
        el.querySelectorAll("input[data-m]:checked").forEach((c) => (modulos[c.dataset.m] ||= []).push(c.dataset.a));
        try { const res = await Painel.post(`/api/painel/permissoes/${perfil}`, { modulos }, "PUT"); r.matriz = res.matriz; Painel.toast("Permissões salvas"); desenhar(); }
        catch (e) { Painel.toast(e.message, "erro"); }
      });
    };
    desenhar();
  }

  /* ---------------- Auditoria ---------------- */
  const ACOES_AUDIT = { login: "Entradas no painel", logout: "Saídas", conta: "Senha e 2 etapas (própria)", usuario: "Equipe", permissoes: "Permissões", demanda: "Demandas e exportações", indicacao: "Indicações" };
  async function auditoria(el, filtros = { pagina: 1 }) {
    const q = new URLSearchParams(Object.entries(filtros).filter(([, v]) => v)).toString();
    const r = await Painel.api("/api/painel/auditoria?" + q);
    const paginas = Math.max(1, Math.ceil(r.total / r.limite));
    el.innerHTML = `<section class="cartao">
      <form class="filtros filtros--compacto" id="a-filtros">
        <label>Pessoa<select name="usuario"><option value="">Todas</option>${r.usuarios.map((u) => `<option ${u === filtros.usuario ? "selected" : ""}>${esc(u)}</option>`).join("")}</select></label>
        <label>Tipo<select name="acao"><option value="">Todos</option>${Object.entries(ACOES_AUDIT).map(([k, v]) => `<option value="${k}" ${k === filtros.acao ? "selected" : ""}>${v}</option>`).join("")}</select></label>
        <label>De<input type="date" name="de" value="${esc(filtros.de || "")}"></label>
        <label>Até<input type="date" name="ate" value="${esc(filtros.ate || "")}"></label>
        <label>Registro<input name="registro" value="${esc(filtros.registro || "")}" placeholder="protocolo ou id"></label>
      </form>
      <p class="dica">${r.total} registro(s). O histórico não pode ser apagado pelo painel.</p>
      <div class="tabela-rolagem"><table class="tabela"><thead><tr><th>Quando</th><th>Quem</th><th>O quê</th><th>Registro</th><th>Detalhes</th></tr></thead>
      <tbody>${r.linhas.map((l) => `<tr><td>${quando(l.criado_em)}</td><td>${esc(l.usuario_login || "—")}</td><td>${esc(NOMES_ACAO[l.acao] || l.acao)}</td>
        <td>${esc(l.registro_id || "")}</td><td>${resumo(l)}</td></tr>`).join("") || '<tr><td colspan="5" class="vazio">Nada encontrado.</td></tr>'}</tbody></table></div>
      <div class="paginacao"><button class="btn btn--sec" type="button" id="a-ant" ${r.pagina <= 1 ? "disabled" : ""}>Anterior</button>
        <span>Página ${r.pagina} de ${paginas}</span>
        <button class="btn btn--sec" type="button" id="a-prox" ${r.pagina >= paginas ? "disabled" : ""}>Próxima</button></div></section>`;
    const form = $("#a-filtros");
    const aplicar = () => auditoria(el, { ...Object.fromEntries(new FormData(form)), pagina: 1 });
    form.addEventListener("change", aplicar);
    form.addEventListener("submit", (e) => { e.preventDefault(); aplicar(); });
    $("#a-ant").addEventListener("click", () => auditoria(el, { ...filtros, pagina: r.pagina - 1 }));
    $("#a-prox").addEventListener("click", () => auditoria(el, { ...filtros, pagina: r.pagina + 1 }));
  }

  const NOMES_ACAO = {
    "login": "Entrou no painel", "login.falhou": "Senha errada ao entrar", "login.2fa_falhou": "Código de 2 etapas errado", "logout": "Saiu do painel",
    "conta.senha_trocada": "Trocou a própria senha", "conta.2fa_ativado": "Ativou a verificação em 2 etapas", "conta.2fa_desativado": "Desativou a verificação em 2 etapas",
    "usuario.criar": "Cadastrou membro", "usuario.editar": "Editou membro", "usuario.desativar": "Desativou membro", "usuario.reativar": "Reativou membro",
    "usuario.senha_redefinida": "Redefiniu a senha de membro", "usuario.2fa_redefinido": "Redefiniu o 2 etapas de membro",
    "permissoes.alterar": "Alterou permissões", "demanda.situacao": "Mudou a situação da demanda", "demandas.exportar": "Exportou relatório",
    "indicacao.texto": "Editou o texto da Indicação", "indicacao.ia": "Pediu redação por IA", "sistema.limpar_demonstracao": "Apagou os dados de demonstração",
    "demanda.criar": "Registrou demanda", "demanda.editar": "Editou demanda", "demanda.foto_removida": "Removeu foto de demanda", "demanda.mensagem": "Avisou munícipe pelo WhatsApp",
    "municipe.criar": "Cadastrou munícipe", "municipe.editar": "Editou munícipe", "municipe.anonimizar": "Apagou dados pessoais (LGPD)",
    "municipes.exportar": "Exportou munícipes", "municipes.importar": "Importou planilha de munícipes",
    "cadastro.tipo_criar": "Criou tipo de demanda", "cadastro.tipo_editar": "Editou tipo de demanda", "cadastro.orgao_criar": "Criou órgão", "cadastro.orgao_editar": "Editou órgão",
    "pedido_agenda.editar": "Atualizou pedido de agenda", "pedido_agenda.mensagem": "Respondeu pedido de agenda pelo WhatsApp",
    "mandato.gabinete": "Editou dados do gabinete", "mandato.modelos": "Editou modelos de mensagem",
    "documento.criar": "Criou documento", "documento.editar": "Editou documento", "documento.rascunho": "Pediu novo rascunho de documento",
    "documento.gerar": "Gerou Word/PDF de documento", "documento.excluir": "Excluiu documento",
    "mandato.documentos": "Editou textos de modelo de documento", "mandato.modelo_documento": "Trocou modelo Word de documento",
    "compromisso.criar": "Marcou compromisso", "compromisso.editar": "Alterou compromisso", "compromisso.cancelar": "Cancelou compromisso",
    "compromisso.do_pedido": "Transformou pedido de agenda em compromisso", "google.conectar": "Conectou o Google Agenda", "google.desconectar": "Desconectou o Google Agenda",
  };

  function resumo(l) {
    const partes = [];
    if (l.detalhe) partes.push(esc(l.detalhe));
    if (l.antes && l.depois && typeof l.antes === "object") {
      for (const k of Object.keys(l.depois)) {
        const a = JSON.stringify(l.antes[k]), d = JSON.stringify(l.depois[k]);
        if (a !== d && !["atualizado_em", "ultimo_acesso"].includes(k)) partes.push(`${esc(k)}: ${esc(a ?? "—")} → ${esc(d ?? "—")}`);
      }
    }
    if (!l.antes && l.depois?.nome) partes.push(`${esc(l.depois.nome)}${l.depois.perfil_nome ? " · " + esc(l.depois.perfil_nome) : ""}`);
    return partes.length ? `<small>${partes.slice(0, 4).join("<br>")}</small>` : "";
  }

  Painel.modulos.equipe = { render };
})();
