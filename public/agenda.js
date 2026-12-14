/* Página pública "Pedir agenda": envia o pedido e mostra o número AG-AAAA-NNNNNN. Sem dependências. */
(function () {
  "use strict";
  const $ = (s) => document.querySelector(s);
  const form = $("#pedido");
  const hoje = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  $("#data_preferida").min = hoje;
  (window.PORTAL_CONFIG?.bairros || []).forEach((b) => { const o = document.createElement("option"); o.value = b; $("#lista-bairros").append(o); });

  // máscara simples de telefone
  $("#telefone").addEventListener("input", (e) => {
    const d = e.target.value.replace(/\D/g, "").slice(0, 11);
    e.target.value = d.length > 6 ? `(${d.slice(0, 2)}) ${d.slice(2, d.length - 4)}-${d.slice(-4)}` : d.length > 2 ? `(${d.slice(0, 2)}) ${d.slice(2)}` : d;
  });
  $("#tipo").addEventListener("change", () => { $("#bairro-opc").hidden = $("#tipo").value === "visita"; });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const erro = $("#erro"); erro.textContent = "";
    const f = Object.fromEntries(new FormData(form));
    const falta = (!f.nome.trim().includes(" ") && "Informe seu nome completo.") || (f.telefone.replace(/\D/g, "").length < 10 && "Informe o WhatsApp com DDD.")
      || (!f.tipo && "Escolha o tipo de pedido.") || (f.assunto.trim().length < 5 && "Conte em poucas palavras o assunto.")
      || (f.tipo === "visita" && !f.bairro.trim() && "Para visita, informe o bairro.") || (!$("#lgpd").checked && "É preciso aceitar o aviso de privacidade.");
    if (falta) { erro.textContent = falta; return; }
    const btn = form.querySelector(".btn-enviar"); btn.disabled = true; btn.classList.add("carregando");
    try {
      const r = await fetch("/api/pedidos-agenda", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...f, telefone: "55" + f.telefone.replace(/\D/g, ""), consentimento: true }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.erro || "Não foi possível enviar agora. Tente de novo em instantes.");
      $("#protocolo-numero").textContent = d.protocolo;
      $("#link-acompanhar").href = "acompanhar.html?p=" + encodeURIComponent(d.protocolo);
      form.hidden = true; $("#sucesso").hidden = false; $("#sucesso").focus();
    } catch (err) { erro.textContent = err.message; }
    finally { btn.disabled = false; btn.classList.remove("carregando"); }
  });
})();
