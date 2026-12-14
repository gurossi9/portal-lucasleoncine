"use strict";
/**
 * TOTP (RFC 6238, HMAC-SHA1, 6 dígitos, 30 s), como o Google/Microsoft Authenticator.
 * Sem banco nem configuração: usado pelo login e pelos testes.
 */
const crypto = require("node:crypto");
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function base32(buf) {
  let bits = 0, valor = 0, out = "";
  for (const byte of buf) {
    valor = (valor << 8) | byte; bits += 8;
    while (bits >= 5) { out += B32[(valor >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(valor << (5 - bits)) & 31];
  return out;
}
function deBase32(txt) {
  let bits = 0, valor = 0; const out = [];
  for (const ch of String(txt).toUpperCase().replace(/[^A-Z2-7]/g, "")) {
    valor = (valor << 5) | B32.indexOf(ch); bits += 5;
    if (bits >= 8) { out.push((valor >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

const PASSO_SEG = 30;
const passoAtual = (agoraMs = Date.now()) => Math.floor(agoraMs / 1000 / PASSO_SEG);

/** Código de 6 dígitos para um passo de tempo (RFC 6238 com HMAC-SHA1, como os apps autenticadores). */
function codigoTotp(segredoB32, passo) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(passo));
  const h = crypto.createHmac("sha1", deBase32(segredoB32)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  const n = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1e6).padStart(6, "0");
}

/** Confere o código aceitando 1 passo de diferença no relógio. Retorna o passo aceito ou null. */
function conferirTotp(segredoB32, codigo, ultimoPassoUsado = null, agoraMs = Date.now()) {
  const c = String(codigo || "").replace(/\D/g, "");
  if (c.length !== 6) return null;
  const atual = passoAtual(agoraMs);
  for (const passo of [atual - 1, atual, atual + 1]) {
    if (ultimoPassoUsado !== null && passo <= ultimoPassoUsado) continue; // mesmo código não vale duas vezes
    const esperado = codigoTotp(segredoB32, passo);
    if (crypto.timingSafeEqual(Buffer.from(esperado), Buffer.from(c))) return passo;
  }
  return null;
}

function novoSegredoTotp() { return base32(crypto.randomBytes(20)); }

module.exports = { base32, deBase32, PASSO_SEG, passoAtual, codigoTotp, conferirTotp, novoSegredoTotp };
