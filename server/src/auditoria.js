"use strict";
/**
 * Registro de auditoria: quem fez o quê, quando, e o antes/depois.
 * Obrigatório para criação, alteração, exclusão e exportação de dados pessoais, logins e equipe.
 */
const { db } = require("./db");

const json = (v) => (v === undefined || v === null ? null : JSON.stringify(v));

function auditar({ usuario = null, login = null, acao, tabela = null, registro = null, antes = null, depois = null, detalhe = null, ipHash = null }) {
  db.prepare(`INSERT INTO auditoria (usuario_id, usuario_login, acao, tabela, registro_id, antes, depois, detalhe, ip_hash)
              VALUES (?,?,?,?,?,?,?,?,?)`)
    .run(usuario?.id ?? null, usuario?.login ?? login, acao, tabela, registro === null ? null : String(registro),
         json(antes), json(depois), detalhe, ipHash);
}

/** Lista paginada com filtros (usuario, acao, de, ate). */
function listar(q = {}) {
  const where = [], args = [];
  if (q.usuario) { where.push("usuario_login = ?"); args.push(String(q.usuario)); }
  if (q.acao) { where.push("acao LIKE ?"); args.push(String(q.acao) + "%"); }
  if (/^\d{4}-\d{2}-\d{2}$/.test(q.de || "")) { where.push("criado_em >= ?"); args.push(new Date(q.de + "T00:00:00-03:00").toISOString()); }
  if (/^\d{4}-\d{2}-\d{2}$/.test(q.ate || "")) { where.push("criado_em < ?"); args.push(new Date(Date.parse(q.ate + "T00:00:00-03:00") + 864e5).toISOString()); }
  if (q.registro) { where.push("registro_id = ?"); args.push(String(q.registro)); }
  const w = where.length ? "WHERE " + where.join(" AND ") : "";
  const limite = Math.min(100, Math.max(1, Number(q.limite) || 50));
  const pagina = Math.max(1, Number(q.pagina) || 1);
  const total = db.prepare(`SELECT COUNT(*) n FROM auditoria ${w}`).get(...args).n;
  const linhas = db.prepare(`SELECT id, criado_em, usuario_login, acao, tabela, registro_id, antes, depois, detalhe FROM auditoria ${w}
                             ORDER BY id DESC LIMIT ? OFFSET ?`).all(...args, limite, (pagina - 1) * limite)
    .map((l) => ({ ...l, antes: l.antes ? JSON.parse(l.antes) : null, depois: l.depois ? JSON.parse(l.depois) : null }));
  const usuarios = db.prepare("SELECT DISTINCT usuario_login u FROM auditoria WHERE usuario_login IS NOT NULL ORDER BY 1").all().map((x) => x.u);
  return { total, pagina, limite, linhas, usuarios };
}

module.exports = { auditar, listar };
