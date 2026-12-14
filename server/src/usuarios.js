"use strict";
/**
 * Equipe do gabinete: cadastro, edição, desativação e redefinição de senha/2FA.
 * Regras:
 *  - só o Titular cria, edita ou rebaixa um Titular (o Chefe faz todo o resto);
 *  - ninguém desativa a si mesmo, e o sistema nunca fica sem Titular ativo;
 *  - desativar, trocar perfil ou redefinir senha derruba as sessões daquela pessoa.
 */
const crypto = require("node:crypto");
const config = require("./config");
const { db, transacao } = require("./db");
const { PERFIS } = require("./permissoes-padrao");
const A = require("./auth");
const { modoDemonstracao } = require("./modo");

const erro = (status, msg) => Object.assign(new Error(msg), { status });
const limpar = (v, max) => String(v ?? "").replace(/[\u0000-\u001F\u007F]/g, "").trim().slice(0, max);

const CAMPOS_PUBLICOS = "id, nome, login, email, perfil, ativo, totp_ativo, deve_trocar_senha, ultimo_acesso, criado_em, demo";

function paraApi(u) {
  if (!u) return null;
  return { id: u.id, nome: u.nome, login: u.login, email: u.email, perfil: u.perfil, perfil_nome: PERFIS[u.perfil]?.nome,
           ativo: !!u.ativo, totp_ativo: !!u.totp_ativo, deve_trocar_senha: !!u.deve_trocar_senha,
           ultimo_acesso: u.ultimo_acesso, criado_em: u.criado_em, demo: !!u.demo };
}

const buscar = (id) => db.prepare(`SELECT ${CAMPOS_PUBLICOS} FROM usuarios WHERE id = ?`).get(Number(id));
const buscarPorLogin = (login) => db.prepare("SELECT * FROM usuarios WHERE login = ?").get(String(login || "").trim());
const listar = () => db.prepare(`SELECT ${CAMPOS_PUBLICOS} FROM usuarios ORDER BY ativo DESC, CASE perfil
  WHEN 'titular' THEN 0 WHEN 'chefe' THEN 1 WHEN 'assessor' THEN 2 ELSE 3 END, nome`).all().map(paraApi);

const titularesAtivos = () => db.prepare("SELECT COUNT(*) n FROM usuarios WHERE perfil = 'titular' AND ativo = 1").get().n;

/** Senha provisória legível (o usuário troca no primeiro acesso). */
function senhaProvisoria() {
  const alfabeto = "abcdefghjkmnpqrstuvwxyz23456789";
  const s = [...crypto.randomBytes(12)].map((b) => alfabeto[b % alfabeto.length]).join("");
  return `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8)}`;
}

function validar(dados, { novo }) {
  const d = {};
  if (novo || dados.nome !== undefined) {
    d.nome = limpar(dados.nome, 120).replace(/\s+/g, " ");
    if (d.nome.length < 3) throw erro(422, "Informe o nome.");
  }
  if (novo) {
    d.login = limpar(dados.login, 40).toLowerCase();
    if (!/^[a-z0-9][a-z0-9._-]{2,39}$/.test(d.login)) throw erro(422, "Usuário: de 3 a 40 letras minúsculas, números, ponto, hífen ou sublinhado.");
    if (buscarPorLogin(d.login)) throw erro(409, "Já existe alguém com esse nome de usuário.");
  }
  if (dados.email !== undefined) {
    d.email = limpar(dados.email, 120).toLowerCase() || null;
    if (d.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(d.email)) throw erro(422, "E-mail inválido.");
  }
  if (novo || dados.perfil !== undefined) {
    d.perfil = String(dados.perfil || "");
    if (!PERFIS[d.perfil]) throw erro(422, "Perfil inválido.");
  }
  return d;
}

/** O autor pode mexer nesse usuário? (Chefe não mexe em Titular.) */
function exigirPodeGerenciar(autor, alvo) {
  if (alvo.perfil === "titular" && autor.perfil !== "titular") throw erro(403, "Só o Titular pode alterar um usuário Titular.");
}

function criar(dados, autor) {
  const d = validar(dados, { novo: true });
  if (d.perfil === "titular" && autor.perfil !== "titular") throw erro(403, "Só o Titular pode cadastrar outro Titular.");
  const provisoria = senhaProvisoria();
  const id = Number(db.prepare(`INSERT INTO usuarios (nome, login, email, senha_hash, perfil, deve_trocar_senha, demo)
                                VALUES (?,?,?,?,?,1,?)`)
    .run(d.nome, d.login, d.email ?? null, A.hashSenha(provisoria), d.perfil, modoDemonstracao() ? 1 : 0).lastInsertRowid);
  return { usuario: paraApi(buscar(id)), senha_provisoria: provisoria };
}

function editar(id, dados, autor) {
  const alvo = buscar(id);
  if (!alvo) throw erro(404, "Usuário não encontrado.");
  exigirPodeGerenciar(autor, alvo);
  const d = validar(dados, { novo: false });
  if (d.perfil && d.perfil !== alvo.perfil) {
    if (d.perfil === "titular" && autor.perfil !== "titular") throw erro(403, "Só o Titular pode promover alguém a Titular.");
    if (alvo.id === autor.id) throw erro(422, "Você não pode mudar o seu próprio perfil.");
    if (alvo.perfil === "titular" && alvo.ativo && titularesAtivos() <= 1) throw erro(422, "O sistema precisa de pelo menos um Titular ativo.");
  }
  const ativo = dados.ativo === undefined ? !!alvo.ativo : !!dados.ativo;
  if (!ativo && alvo.ativo) {
    if (alvo.id === autor.id) throw erro(422, "Você não pode desativar a si mesmo.");
    if (alvo.perfil === "titular" && titularesAtivos() <= 1) throw erro(422, "O sistema precisa de pelo menos um Titular ativo.");
  }
  const novo = { nome: d.nome ?? alvo.nome, email: d.email !== undefined ? d.email : alvo.email, perfil: d.perfil ?? alvo.perfil, ativo: ativo ? 1 : 0 };
  transacao(() => {
    db.prepare(`UPDATE usuarios SET nome = ?, email = ?, perfil = ?, ativo = ?, atualizado_em = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`)
      .run(novo.nome, novo.email, novo.perfil, novo.ativo, alvo.id);
    if (!ativo || novo.perfil !== alvo.perfil) A.encerrarSessoesDoUsuario(alvo.id);
  });
  return { antes: paraApi(alvo), depois: paraApi(buscar(alvo.id)) };
}

/** Gera senha provisória (troca obrigatória no próximo acesso) e derruba as sessões. */
function redefinirSenha(id, autor) {
  const alvo = buscar(id);
  if (!alvo) throw erro(404, "Usuário não encontrado.");
  exigirPodeGerenciar(autor, alvo);
  const provisoria = senhaProvisoria();
  db.prepare("UPDATE usuarios SET senha_hash = ?, deve_trocar_senha = 1 WHERE id = ?").run(A.hashSenha(provisoria), alvo.id);
  A.encerrarSessoesDoUsuario(alvo.id);
  return provisoria;
}

/** Apaga o 2FA (celular perdido). A pessoa configura de novo no próximo acesso. */
function redefinir2fa(id, autor) {
  const alvo = buscar(id);
  if (!alvo) throw erro(404, "Usuário não encontrado.");
  exigirPodeGerenciar(autor, alvo);
  if (alvo.id === autor.id) throw erro(422, "Para mudar o seu próprio 2FA, use Minha conta.");
  db.prepare("UPDATE usuarios SET totp_segredo = NULL, totp_pendente = NULL, totp_ativo = 0, totp_ultimo_passo = NULL, codigos_recuperacao = NULL WHERE id = ?").run(alvo.id);
  A.encerrarSessoesDoUsuario(alvo.id);
}

/* ----------------------------- Minha conta ----------------------------- */
function trocarSenha(usuarioId, atual, nova) {
  const u = db.prepare("SELECT * FROM usuarios WHERE id = ?").get(usuarioId);
  if (!A.conferirSenha(atual, u.senha_hash)) throw erro(422, "Senha atual incorreta.");
  const p = A.problemaSenha(nova, u.login);
  if (p) throw erro(422, p);
  if (A.conferirSenha(nova, u.senha_hash)) throw erro(422, "A senha nova precisa ser diferente da atual.");
  db.prepare("UPDATE usuarios SET senha_hash = ?, deve_trocar_senha = 0, atualizado_em = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?")
    .run(A.hashSenha(nova), usuarioId);
}

function iniciar2fa(usuarioId) {
  const u = db.prepare("SELECT login FROM usuarios WHERE id = ?").get(usuarioId);
  const segredo = A.novoSegredoTotp();
  db.prepare("UPDATE usuarios SET totp_pendente = ? WHERE id = ?").run(A.cifrar(segredo), usuarioId);
  return { segredo, uri: A.uriTotp(segredo, u.login) };
}

function ativar2fa(usuarioId, codigo) {
  const u = db.prepare("SELECT totp_pendente FROM usuarios WHERE id = ?").get(usuarioId);
  if (!u?.totp_pendente) throw erro(422, "Comece a configuração de novo.");
  const segredo = A.decifrar(u.totp_pendente);
  const passo = A.conferirTotp(segredo, codigo);
  if (passo === null) throw erro(422, "Código incorreto. Confira o relógio do celular e digite o código que aparece agora.");
  const codigos = A.novosCodigosRecuperacao();
  db.prepare(`UPDATE usuarios SET totp_segredo = ?, totp_pendente = NULL, totp_ativo = 1, totp_ultimo_passo = ?,
              codigos_recuperacao = ? WHERE id = ?`).run(A.cifrar(segredo), passo, JSON.stringify(codigos.map(A.hashCodigo)), usuarioId);
  return codigos;
}

function desativar2fa(usuarioId, senha) {
  const u = db.prepare("SELECT * FROM usuarios WHERE id = ?").get(usuarioId);
  if (u.perfil === "titular" && !modoDemonstracao()) throw erro(403, "Para o Titular, a verificação em 2 etapas é obrigatória.");
  if (!A.conferirSenha(senha, u.senha_hash)) throw erro(422, "Senha incorreta.");
  db.prepare("UPDATE usuarios SET totp_segredo = NULL, totp_pendente = NULL, totp_ativo = 0, totp_ultimo_passo = NULL, codigos_recuperacao = NULL WHERE id = ?").run(usuarioId);
}

/** Confere o código do 2º passo (app autenticador ou código de recuperação). */
function conferirSegundoPasso(usuarioId, codigo) {
  const u = db.prepare("SELECT totp_segredo, totp_ultimo_passo FROM usuarios WHERE id = ?").get(usuarioId);
  if (!u?.totp_segredo) return null;
  const limpo = String(codigo || "").trim();
  if (/^\d{3}\s?\d{3}$/.test(limpo)) {
    const passo = A.conferirTotp(A.decifrar(u.totp_segredo), limpo, u.totp_ultimo_passo);
    if (passo === null) return null;
    db.prepare("UPDATE usuarios SET totp_ultimo_passo = ? WHERE id = ?").run(passo, usuarioId);
    return "app";
  }
  return A.usarCodigoRecuperacao(usuarioId, limpo) ? "recuperacao" : null;
}

/* ----------------------------- Primeiro acesso ----------------------------- */
/**
 * Banco sem usuários: o acesso antigo (PAINEL_USUARIO/PAINEL_SENHA) vira o primeiro Titular,
 * que troca a senha e ativa o 2FA no primeiro acesso. No modo demonstração, cria também um
 * usuário de cada perfil (mesma senha) para mostrar as permissões, e não exige troca de senha nem 2FA.
 */
function garantirUsuariosIniciais() {
  if (db.prepare("SELECT COUNT(*) n FROM usuarios").get().n > 0) return [];
  if (!config.painel.senha) {
    console.warn("ATENÇÃO: nenhum usuário cadastrado. Defina PAINEL_SENHA no .env para criar o primeiro Titular.");
    return [];
  }
  const demo = modoDemonstracao();
  const hash = A.hashSenha(config.painel.senha);
  const ins = db.prepare("INSERT INTO usuarios (nome, login, senha_hash, perfil, deve_trocar_senha, demo) VALUES (?,?,?,?,?,?)");
  const criados = [];
  transacao(() => {
    // demonstração: a equipe de exemplo usa os nomes do gabinete (o login continua sendo o do perfil)
    ins.run(demo ? "Lucas" : `${config.vereador.cargo} ${config.vereador.nome}`, config.painel.usuario.toLowerCase(), hash, "titular", demo ? 0 : 1, demo ? 1 : 0);
    criados.push(config.painel.usuario);
    if (demo) for (const [login, nome, perfil] of [["chefe", "Gabriel", "chefe"],
      ["assessor", "Bruno", "assessor"], ["assessor2", "Junior", "assessor"], ["recepcao", "Helo (estagiária)", "recepcao"]]) {
      if (login === config.painel.usuario.toLowerCase()) continue;
      ins.run(nome, login, hash, perfil, 0, 1); criados.push(login);
    }
  });
  console.log(`[equipe] usuário(s) inicial(is) criado(s): ${criados.join(", ")}${demo ? " (demonstração: mesma senha do PAINEL_SENHA)" : " — troca de senha e 2FA no primeiro acesso"}`);
  return criados;
}

module.exports = {
  paraApi, buscar, buscarPorLogin, listar, criar, editar, redefinirSenha, redefinir2fa,
  trocarSenha, iniciar2fa, ativar2fa, desativar2fa, conferirSegundoPasso, garantirUsuariosIniciais,
};
