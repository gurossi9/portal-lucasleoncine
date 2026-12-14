"use strict";
/** Telefones de munícipes: guardados só com dígitos, 55 + DDD + número (fixo ou celular). */
const DDD_PADRAO = "19"; // Americana/SP

/** Normaliza qualquer formato ("(19) 99888-7766", "019 3461-0000", "+55 19 ...") ou retorna null. */
function normalizarTelefone(v) {
  let d = String(v ?? "").replace(/\D/g, "");
  if (!d) return null;
  if (d.startsWith("0")) d = d.replace(/^0+/, "");          // 019... / 0xx19...
  if (d.length === 12 || d.length === 13) { if (!d.startsWith("55")) return null; d = d.slice(2); }
  if (d.length === 8 || d.length === 9) d = DDD_PADRAO + d;   // sem DDD: assume Americana
  if (d.length === 10 && /^[6-9]/.test(d[2])) d = d.slice(0, 2) + "9" + d.slice(2); // celular antigo sem o 9
  if (d.length !== 10 && d.length !== 11) return null;
  if (/^(\d)\1+$/.test(d.slice(2))) return null;
  return "55" + d;
}

const ehCelular = (t) => /^55\d{2}9\d{8}$/.test(String(t || ""));

function formatarTelefone(t) {
  const m = String(t || "").match(/^55(\d{2})(\d{4,5})(\d{4})$/);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : String(t || "");
}

module.exports = { normalizarTelefone, ehCelular, formatarTelefone };
