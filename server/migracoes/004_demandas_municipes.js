"use strict";
/**
 * Fase 2: munícipes, tipos de demanda, órgãos, etapas, prioridade, responsável, prazo,
 * fotos, encaminhamentos, mensagens ao cidadão, avisos internos e configurações.
 *
 * Nada é apagado:
 *  - a coluna `status` continua existindo e passa a ser derivada da `etapa` (Indicação,
 *    webhook e links de acompanhamento continuam funcionando);
 *  - o histórico antigo fica como está (os códigos antigos continuam sendo exibidos);
 *  - cada WhatsApp distinto das demandas vira UM munícipe (sem duplicar).
 * Os valores abaixo são uma fotografia de 14/12/2026 (migração não depende do código vivo).
 */

const TIPOS = [ // [nome, categoria antiga, órgão padrão]
  ["Iluminação", "iluminacao", "SOSU"], ["Tapa-buracos", "tapa_buracos", "SOSU"], ["Saúde", "saude", "Saúde"],
  ["Limpeza urbana", "limpeza", "SOSU"], ["Poda de árvore", "poda_arvore", "Meio Ambiente"],
  ["Trânsito e sinalização", "transito", "Trânsito"], ["Calçadas e acessibilidade", "calcada", "SOSU"],
  ["Segurança", "seguranca", "GAMA"], ["Educação", "educacao", "Educação"], ["Outros", "outros", null],
];
const ORGAOS = [ // [nome, sigla]
  ["Secretaria de Obras e Serviços Urbanos", "SOSU"], ["Secretaria de Meio Ambiente", "Meio Ambiente"],
  ["DAE – Departamento de Água e Esgoto", "DAE"], ["Setor de Trânsito / Mobilidade Urbana", "Trânsito"],
  ["Secretaria de Segurança Pública e GAMA", "GAMA"], ["Secretaria de Saúde", "Saúde"], ["Secretaria de Educação", "Educação"],
  ["Secretaria de Assistência Social", "Assistência Social"], ["Secretaria de Transportes", "Transportes"],
];
const ETAPA_DO_STATUS = { recebida: "recebido", em_analise: "em_analise", protocolada: "encaminhado", em_execucao: "aguardando",
  atendida: "resolvido", nao_atendida: "nao_atendido", arquivada: "nao_atendido" };

exports.up = (db) => {
  db.exec(`
CREATE TABLE municipes (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  nome            TEXT NOT NULL,
  telefone        TEXT,                    -- só dígitos: 55 + DDD + número
  email           TEXT,
  endereco        TEXT,
  bairro          TEXT,
  latitude        REAL,
  longitude       REAL,
  nascimento      TEXT,                    -- AAAA-MM-DD
  etiquetas       TEXT NOT NULL DEFAULT '[]',
  observacoes     TEXT,
  origem          TEXT NOT NULL DEFAULT 'formulario',
  privacidade_em  TEXT,                    -- aceite do aviso de privacidade
  indicado_por_lideranca_id INTEGER,
  anonimizado_em  TEXT,
  demo            INTEGER NOT NULL DEFAULT 0,
  criado_por      INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  criado_em       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  atualizado_em   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX ix_mun_telefone ON municipes(telefone);
CREATE INDEX ix_mun_nome ON municipes(nome COLLATE NOCASE);
CREATE INDEX ix_mun_aniversario ON municipes(substr(nascimento, 6));

CREATE TABLE orgaos (
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  nome   TEXT NOT NULL UNIQUE COLLATE NOCASE,
  sigla  TEXT,
  ativo  INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE tipos_demanda (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  nome       TEXT NOT NULL UNIQUE COLLATE NOCASE,
  categoria  TEXT NOT NULL DEFAULT 'outros',   -- categoria usada pela Indicação e pelo formulário público
  orgao_id   INTEGER REFERENCES orgaos(id) ON DELETE SET NULL,
  ativo      INTEGER NOT NULL DEFAULT 1,
  ordem      INTEGER NOT NULL DEFAULT 0
);

ALTER TABLE demandas ADD COLUMN titulo TEXT;
ALTER TABLE demandas ADD COLUMN municipe_id INTEGER REFERENCES municipes(id) ON DELETE SET NULL;
ALTER TABLE demandas ADD COLUMN tipo_id INTEGER REFERENCES tipos_demanda(id) ON DELETE SET NULL;
ALTER TABLE demandas ADD COLUMN orgao_id INTEGER REFERENCES orgaos(id) ON DELETE SET NULL;
ALTER TABLE demandas ADD COLUMN origem TEXT NOT NULL DEFAULT 'formulario';
ALTER TABLE demandas ADD COLUMN prioridade TEXT NOT NULL DEFAULT 'media';
ALTER TABLE demandas ADD COLUMN etapa TEXT NOT NULL DEFAULT 'recebido';
ALTER TABLE demandas ADD COLUMN responsavel_id INTEGER REFERENCES usuarios(id) ON DELETE SET NULL;
ALTER TABLE demandas ADD COLUMN prazo TEXT;           -- AAAA-MM-DD
ALTER TABLE demandas ADD COLUMN resolvido_em TEXT;
ALTER TABLE demandas ADD COLUMN criado_por INTEGER REFERENCES usuarios(id) ON DELETE SET NULL;
CREATE INDEX ix_dem_etapa ON demandas(etapa);
CREATE INDEX ix_dem_municipe ON demandas(municipe_id);
CREATE INDEX ix_dem_responsavel ON demandas(responsavel_id);

ALTER TABLE historico ADD COLUMN tipo TEXT NOT NULL DEFAULT 'etapa';
ALTER TABLE historico ADD COLUMN usuario_id INTEGER;

CREATE TABLE demanda_fotos (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  demanda_id  INTEGER NOT NULL REFERENCES demandas(id) ON DELETE CASCADE,
  arquivo     TEXT NOT NULL,
  momento     TEXT NOT NULL DEFAULT 'antes' CHECK (momento IN ('antes','depois')),
  legenda     TEXT,
  criado_por  INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  criado_em   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX ix_foto_dem ON demanda_fotos(demanda_id);

CREATE TABLE demanda_encaminhamentos (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  demanda_id  INTEGER NOT NULL REFERENCES demandas(id) ON DELETE CASCADE,
  texto       TEXT NOT NULL,
  feito       INTEGER NOT NULL DEFAULT 0,
  feito_em    TEXT,
  feito_por   INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  ordem       INTEGER NOT NULL DEFAULT 0,
  criado_em   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX ix_enc_dem ON demanda_encaminhamentos(demanda_id);

CREATE TABLE demanda_mensagens (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  demanda_id  INTEGER NOT NULL REFERENCES demandas(id) ON DELETE CASCADE,
  canal       TEXT NOT NULL,             -- wa.me (manual) | whatsapp_api | email
  modelo      TEXT,
  texto       TEXT NOT NULL,
  enviado_por INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  criado_em   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX ix_msg_dem ON demanda_mensagens(demanda_id);

CREATE TABLE avisos (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id  INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  tipo        TEXT NOT NULL,             -- atribuicao | etapa | prazo | formulario | agenda | sistema
  titulo      TEXT NOT NULL,
  texto       TEXT,
  link        TEXT,
  chave       TEXT NOT NULL,             -- evita aviso repetido (ex.: prazo:123:2026-12-14)
  lido_em     TEXT,
  criado_em   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (usuario_id, chave)
);
CREATE INDEX ix_avisos_usuario ON avisos(usuario_id, lido_em);

CREATE TABLE configuracoes (
  chave          TEXT PRIMARY KEY,
  valor          TEXT NOT NULL,          -- JSON
  atualizado_em  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  atualizado_por INTEGER REFERENCES usuarios(id) ON DELETE SET NULL
);
`);

  const insOrgao = db.prepare("INSERT INTO orgaos (nome, sigla) VALUES (?, ?)");
  const orgaoPorSigla = {};
  for (const [nome, sigla] of ORGAOS) orgaoPorSigla[sigla] = Number(insOrgao.run(nome, sigla).lastInsertRowid);
  const insTipo = db.prepare("INSERT INTO tipos_demanda (nome, categoria, orgao_id, ordem) VALUES (?, ?, ?, ?)");
  TIPOS.forEach(([nome, cat, sigla], i) => insTipo.run(nome, cat, sigla ? orgaoPorSigla[sigla] : null, i));

  // Demandas existentes: tipo, órgão, etapa, título e data de conclusão
  db.exec(`UPDATE demandas SET tipo_id = (SELECT id FROM tipos_demanda t WHERE t.categoria = demandas.categoria)`);
  db.exec(`UPDATE demandas SET tipo_id = (SELECT id FROM tipos_demanda WHERE categoria = 'outros') WHERE tipo_id IS NULL`);
  db.exec(`UPDATE demandas SET orgao_id = (SELECT orgao_id FROM tipos_demanda t WHERE t.id = demandas.tipo_id)`);
  const etapa = db.prepare("UPDATE demandas SET etapa = ? WHERE status = ?");
  for (const [s, e] of Object.entries(ETAPA_DO_STATUS)) etapa.run(e, s);
  db.exec(`UPDATE demandas SET titulo = substr((SELECT nome FROM tipos_demanda t WHERE t.id = demandas.tipo_id) || ' — ' || logradouro, 1, 140)`);
  db.exec(`UPDATE demandas SET resolvido_em = COALESCE(
             (SELECT MAX(h.criado_em) FROM historico h WHERE h.demanda_id = demandas.id AND h.status = demandas.status), atualizado_em)
           WHERE etapa IN ('resolvido','nao_atendido')`);

  // Um munícipe por WhatsApp, com os dados da demanda mais recente
  const pessoas = db.prepare(`SELECT whatsapp, MIN(criado_em) primeiro, MIN(consentimento_em) aceite, MIN(demo) demo, MAX(id) ultima
                              FROM demandas WHERE whatsapp <> '' GROUP BY whatsapp ORDER BY MIN(id)`).all();
  const insMun = db.prepare(`INSERT INTO municipes (nome, telefone, email, endereco, bairro, latitude, longitude, origem, privacidade_em, demo, criado_em)
                             VALUES (?,?,?,?,?,?,?, 'formulario', ?, ?, ?)`);
  const ligar = db.prepare("UPDATE demandas SET municipe_id = ? WHERE whatsapp = ?");
  for (const p of pessoas) {
    const d = db.prepare("SELECT * FROM demandas WHERE id = ?").get(p.ultima);
    const email = db.prepare("SELECT email FROM demandas WHERE whatsapp = ? AND email IS NOT NULL ORDER BY id DESC LIMIT 1").get(p.whatsapp)?.email ?? null;
    const id = Number(insMun.run(d.nome, p.whatsapp, email, d.logradouro, d.bairro, d.latitude, d.longitude, p.aceite, p.demo, p.primeiro).lastInsertRowid);
    ligar.run(id, p.whatsapp);
  }
};
