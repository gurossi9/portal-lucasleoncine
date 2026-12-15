"use strict";
/**
 * Demandas FICTÍCIAS para apresentação (DADOS_DEMONSTRACAO=1).
 * Só age com o banco vazio: no plano gratuito do Render o disco é apagado a cada reinício,
 * então o painel volta a ter dados de exemplo sozinho. Nomes e telefones são inventados
 * (WhatsApp 19 9 0000-00NN, que não existem). Nenhum WhatsApp, e-mail ou webhook é disparado.
 */
const { db, transacao } = require("./db");
const config = require("./config");
const { modoDemonstracao } = require("./modo");
const { proximoNumero, anoBrasilia } = require("./numeracao");

// [dias atrás, nome, bairro, rua, categoria, descrição, situação, nº da Indicação]
const EXEMPLOS = [
  [118, "Ana Paula Ferreira", "Praia Azul", "Rua das Paineiras, 250", "iluminacao", "Poste apagado há duas semanas, a rua fica totalmente escura à noite e várias pessoas passam por ali voltando do trabalho.", "atendida", "1402"],
  [104, "Carlos Eduardo Lima", "Jardim São Paulo", "Rua Fernando de Camargo, próximo ao número 480", "tapa_buracos", "Buraco grande no meio da pista, já estourou pneu de dois carros nesta semana. Quando chove fica cheio de água e não dá para ver.", "atendida", "1455"],
  [96, "Juliana Ribeiro", "Centro", "Rua Doutor Cândido Cruz, em frente à praça", "calcada", "Calçada quebrada e com degrau alto, cadeirantes e idosos precisam descer para a rua para conseguir passar.", "em_execucao", "1510"],
  [88, "Marcos Antônio Souza", "Cidade Jardim", "Avenida Brasil, próximo ao número 1200", "poda_arvore", "Galhos da árvore encostando na fiação elétrica, com risco de cair em cima dos fios quando venta forte.", "atendida", "1533"],
  [75, "Fernanda Oliveira", "São Vito", "Rua Rio Grande do Sul, esquina com a Rua Paraná", "transito", "Cruzamento sem placa de pare e com pintura apagada, já aconteceram três batidas este ano no mesmo local.", "protocolada", "1601"],
  [66, "Roberto Carlos Pereira", "Antônio Zanaga", "Rua Luiz Spiandorin, ao lado da quadra", "limpeza", "Descarte irregular de entulho e móveis velhos no terreno ao lado da quadra, juntando ratos e mosquitos.", "atendida", "1650"],
  [58, "Patrícia Gomes", "Jardim Ipiranga", "Rua Arthur Ferreira da Costa, 75", "iluminacao", "Três postes seguidos com a lâmpada piscando a noite inteira, trecho perto do ponto de ônibus.", "em_execucao", "1688"],
  [51, "José Ricardo Martins", "Parque Gramado", "Rua das Orquídeas, próximo ao número 90", "tapa_buracos", "Asfalto cedendo perto da boca de lobo, o buraco aumenta a cada chuva.", "protocolada", "1712"],
  [44, "Luciana Alves", "Jardim da Paz", "Rua Joaquim Bonetti, 310", "saude", "A unidade de saúde do bairro está sem médico pediatra há mais de um mês e as mães precisam ir até o Centro.", "em_analise", null],
  [37, "Antônio Carlos Rocha", "Vila Santa Catarina", "Rua Pernambuco, 640", "seguranca", "Pedimos mais rondas da Guarda à noite, houve vários furtos de bicicletas e fios na rua nas últimas semanas.", "protocolada", "1760"],
  [30, "Mariana Costa", "Jardim Bela Vista", "Rua dos Ipês, entre a Rua Itália e a Rua Japão", "limpeza", "Mato alto na área verde, cobrindo a calçada e escondendo lixo acumulado.", "nao_atendida", "1778"],
  [23, "Paulo Henrique Dias", "Praia Azul", "Avenida da Represa, próximo ao número 2100", "transito", "Faixa de pedestre em frente à escola totalmente apagada, as crianças atravessam no meio dos carros.", "protocolada", "1802"],
  [17, "Sandra Regina Lopes", "Centro", "Rua Fernando Camargo, 98", "iluminacao", "Iluminação fraca na rua toda, as lâmpadas antigas dão pouca luz e a calçada fica escura.", "em_analise", null],
  [12, "Rafael Moreira", "Jardim São Paulo", "Rua Florianópolis, 55", "educacao", "A escola do bairro está com o telhado da quadra quebrado e chove dentro durante as aulas de educação física.", "em_analise", null],
  [8, "Cláudia Santos", "Cidade Jardim", "Rua Tamoios, próximo ao número 330", "calcada", "Raiz de árvore levantou a calçada inteira, uma senhora caiu e se machucou na semana passada.", "recebida", null],
  [5, "Eduardo Nunes", "São Vito", "Rua Sergipe, 410", "tapa_buracos", "Vários buracos em sequência no trecho final da rua, os ônibus desviam pela contramão.", "recebida", null],
  [3, "Beatriz Almeida", "Antônio Zanaga", "Rua João Bernestein, 120", "poda_arvore", "Árvore com galho seco e grande pendurado sobre a calçada, pode cair em quem passa.", "recebida", null],
  [1, "Gustavo Ferraz", "Parque Gramado", "Rua das Margaridas, 18", "outros", "Ponto de ônibus sem cobertura e sem banco, os moradores esperam no sol e na chuva.", "recebida", null],
];

// caminho de situações até a final, com dias depois da criação
const CAMINHO = { recebida: [], em_analise: [["em_analise", 1]], protocolada: [["em_analise", 1], ["protocolada", 4]],
  em_execucao: [["em_analise", 1], ["protocolada", 4], ["em_execucao", 15]],
  atendida: [["em_analise", 1], ["protocolada", 4], ["em_execucao", 12], ["atendida", 25]],
  nao_atendida: [["em_analise", 1], ["protocolada", 4], ["nao_atendida", 20]] };

const iso = (ms) => new Date(ms).toISOString();
const ETAPA = { recebida: "recebido", em_analise: "em_analise", protocolada: "encaminhado", em_execucao: "aguardando", atendida: "resolvido", nao_atendida: "nao_atendido" };
// [prioridade, responsável (login), prazo em dias a partir de hoje (null = sem), origem]
const EXTRA = [
  ["media", "assessor", null, "formulario"], ["alta", "assessor", null, "formulario"], ["alta", "chefe", 6, "presencial"], ["media", "assessor", null, "formulario"],
  ["urgente", "chefe", -3, "telefone"], ["media", "assessor", null, "formulario"], ["media", "assessor", 2, "whatsapp"], ["alta", "assessor", -1, "formulario"],
  ["alta", "chefe", 0, "reuniao"], ["media", "assessor", 10, "formulario"], ["baixa", "assessor", null, "formulario"], ["urgente", "assessor", 1, "formulario"],
  ["media", null, 14, "formulario"], ["alta", "chefe", 5, "presencial"], ["urgente", null, 3, "formulario"], ["media", null, 20, "formulario"],
  ["alta", null, 7, "formulario"], ["baixa", null, null, "whatsapp"],
];
const PASSOS = { encaminhado: [["Ligar para a secretaria", 1], ["Protocolar ofício / Indicação", 1], ["Retornar ao cidadão", 0]],
  aguardando: [["Ligar para a secretaria", 1], ["Protocolar ofício / Indicação", 1], ["Cobrar resposta do órgão", 0], ["Retornar ao cidadão", 0]],
  resolvido: [["Ligar para a secretaria", 1], ["Protocolar ofício / Indicação", 1], ["Conferir o serviço no local", 1], ["Retornar ao cidadão", 1]],
  em_analise: [["Conferir o local", 0], ["Ligar para a secretaria", 0]] };
// munícipes sem demanda (lideranças de bairro, contatos de reuniões), com aniversários perto de hoje
const PESSOAS = [
  ["Dona Aparecida Bortolotto", "Praia Azul", 0, ["liderança", "idosos"]], ["Pastor Wellington Silva", "São Vito", 2, ["liderança", "igreja"]],
  ["Profª Helena Martins", "Centro", 5, ["educação"]], ["Seu Jair Pinheiro", "Antônio Zanaga", 12, ["associação de moradores"]],
  ["Camila Furlan", "Jardim São Paulo", 40, ["esporte"]], ["Diego Arruda", "Cidade Jardim", 90, []],
];

// [munícipe (posição), tipo, assunto, detalhes, bairro, local, data preferida (dias), período, situação, agendado (dias), resposta, recebido há (dias)]
const PEDIDOS = [
  [0, "visita", "Visita à praça do bairro", "Os moradores querem mostrar a situação dos brinquedos e da iluminação.", "Cidade Jardim", "Praça Comendador Müller", 6, "tarde", "novo", null, null, 1],
  [2, "reuniao", "Reunião sobre a creche do bairro", "Somos 5 mães da associação; gostaríamos de conversar sobre vagas.", "Jardim São Paulo", null, 4, "manha", "em_analise", null, null, 3],
  [4, "evento", "Convite: festa junina da escola", "Festa beneficente da EMEF, gostaríamos da presença do vereador.", "São Vito", "EMEF do bairro", 12, "noite", "agendado", 12, "Confirmado: o vereador passa às 19h.", 6],
  [6, "reuniao", "Conversar sobre trânsito na avenida", null, "Praia Azul", null, null, "qualquer", "recusado", null, "Nesta semana a agenda está cheia; a assessora Ana vai ligar para atender.", 9],
];

// [tipo, pedido, status, índices das demandas de exemplo, dias atrás, destinatário]
const DOCUMENTOS = [
  ["indicacao", "Troca das lâmpadas queimadas e poda das árvores que encobrem os postes", "rascunho", [0, 1], 2],
  ["requerimento", "Cronograma de recapeamento das ruas do bairro e critérios de prioridade", "revisao", [2], 6],
  ["oficio", "Vistoria e limpeza da boca de lobo entupida", "pronto", [3], 9, "Ao Senhor Secretário de Obras e Serviços Urbanos\nPrefeitura Municipal de Americana"],
  ["mocao", "Aplauso aos voluntários do mutirão de limpeza da praça do bairro", "protocolado", [], 15],
];

// [título, local, dias a partir de hoje, hora início, hora fim, tipo, pessoa da equipe, índice da demanda]
const COMPROMISSOS = [
  ["Sessão ordinária da Câmara", "Plenário Dr. Antônio A. Lobo", 1, "18:00", "21:00", "vereador", 0],
  ["Reunião com a Secretaria de Obras", "Paço Municipal", 2, "10:00", "11:00", "vereador", 0],
  ["Visita: poste apagado", "Rua das Paineiras, 250 — Praia Azul", 3, "09:30", "10:30", "equipe", 0, 0],
  ["Atendimento no gabinete", "Gabinete — Câmara Municipal", 0, "14:00", "17:00", "equipe", 1],
  ["Reunião de equipe (planejamento da semana)", "Gabinete", -3, "08:30", "09:30", "equipe", 0],
  ["Audiência pública: plano de mobilidade", "Câmara Municipal", 8, "19:00", "21:00", "vereador", 0],
  ["Feira de saúde no Jardim São Paulo", "Praça do bairro", 12, null, null, "vereador", 0],
  ["Retorno às secretarias (cobranças)", "Gabinete", 5, "15:00", "16:00", "equipe", 2],
];

function popularSeVazio() {
  if (!modoDemonstracao()) return 0;
  if (db.prepare("SELECT COUNT(*) n FROM demandas").get().n > 0) return 0;
  const agora = Date.now(), DIA = 86400000;
  const login = (l) => l && db.prepare("SELECT id FROM usuarios WHERE login = ?").get(l)?.id || null;
  const hoje = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
  const dataMais = (dias) => { const d = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() + dias); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  transacao(() => {
    const insMun = db.prepare(`INSERT INTO municipes (nome, telefone, endereco, bairro, nascimento, etiquetas, origem, privacidade_em, demo, criado_em)
                               VALUES (?,?,?,?,?,?,?,?,1,?)`);
    EXEMPLOS.forEach(([dias, nome, bairro, rua, categoria, descricao, status, numero], i) => {
      const criado = agora - dias * DIA - (i % 5) * 3600000 - 9 * 3600000;
      const ano = anoBrasilia(new Date(criado));
      const ultimo = proximoNumero("protocolo", ano);
      const protocolo = `${config.vereador.prefixoProtocolo}-${ano}-${String(ultimo).padStart(6, "0")}`;
      const passos = CAMINHO[status].map(([s, d]) => [s, Math.min(criado + d * DIA, agora - 3600000)]);
      const atualizado = passos.length ? passos.at(-1)[1] : criado;
      const [prioridade, resp, prazoDias, origem] = EXTRA[i];
      const etapa = ETAPA[status];
      const tipo = db.prepare("SELECT * FROM tipos_demanda WHERE categoria = ?").get(categoria);
      const whatsapp = "551990000" + String(10 + i).padStart(4, "0");
      const nasc = `${1950 + ((i * 7) % 50)}-${String((i % 12) + 1).padStart(2, "0")}-${String((i % 27) + 1).padStart(2, "0")}`;
      const municipeId = Number(insMun.run(nome, whatsapp, rua, bairro, nasc, JSON.stringify(i % 4 === 0 ? ["morador antigo"] : []),
        origem === "formulario" ? "formulario" : origem, iso(criado), iso(criado)).lastInsertRowid);
      const fechada = etapa === "resolvido" || etapa === "nao_atendido";
      const id = Number(db.prepare(`INSERT INTO demandas (protocolo, criado_em, atualizado_em, nome, whatsapp, bairro, logradouro, categoria,
                                    descricao, status, numero_indicacao, consentimento_em, demo,
                                    titulo, municipe_id, tipo_id, orgao_id, origem, prioridade, etapa, responsavel_id, prazo, resolvido_em)
                                    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,1, ?,?,?,?,?,?,?,?,?,?)`)
        .run(protocolo, iso(criado), iso(atualizado), nome, whatsapp, bairro, rua, categoria,
             descricao, status, numero ? `${numero}/${ano}` : null, iso(criado),
             `${tipo.nome} — ${rua}`.slice(0, 140), municipeId, tipo.id, tipo.orgao_id, origem, prioridade, etapa,
             login(resp), fechada || prazoDias === null ? null : dataMais(prazoDias), fechada ? iso(atualizado) : null).lastInsertRowid);
      const hist = db.prepare("INSERT INTO historico (demanda_id, criado_em, status, nota, usuario, tipo) VALUES (?,?,?,?,?, 'etapa')");
      hist.run(id, iso(criado), "recebido", origem === "formulario" ? "Registrada pelo portal" : "Registrada no painel", origem === "formulario" ? "portal" : "recepcao");
      for (const [s, t] of passos) hist.run(id, iso(t), ETAPA[s], s === "protocolada" && numero ? `Nº da Indicação: ${numero}/${ano}` : null, resp || "gabinete");
      for (const [texto, feito] of PASSOS[etapa] || [])
        db.prepare("INSERT INTO demanda_encaminhamentos (demanda_id, texto, feito, feito_em) VALUES (?,?,?,?)").run(id, texto, feito, feito ? iso(atualizado) : null);
      db.prepare("INSERT INTO tarefas (demanda_id, tipo) VALUES (?, 'documento')").run(id); // gera a Indicação em segundo plano
    });
    PESSOAS.forEach(([nome, bairro, diasAniv, etiquetas], i) => {
      const aniv = dataMais(diasAniv).slice(5);
      insMun.run(nome, "551990001" + String(10 + i).padStart(4, "0"), null, bairro, `${aniv === "02-29" ? 1960 : 1955 + i * 6}-${aniv}`, JSON.stringify(etiquetas), "reuniao", null, iso(agora - (60 - i) * DIA));
    });
  });
  // Pedidos de agenda de exemplo (página pública "Pedir agenda")
  const insPed = db.prepare(`INSERT INTO pedidos_agenda (protocolo, nome, telefone, municipe_id, tipo, assunto, descricao, bairro, endereco, data_preferida,
                               periodo, situacao, data_agendada, resposta, consentimento_em, demo, criado_em, atualizado_em, tratado_em)
                             VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,?,?,?)`);
  PEDIDOS.forEach(([pessoa, tipo, assunto, descricao, bairro, endereco, diasPref, periodo, situacao, diasAgenda, resposta, diasAtras], i) => {
    const m = db.prepare("SELECT id, nome, telefone FROM municipes WHERE demo = 1 ORDER BY id LIMIT 1 OFFSET ?").get(pessoa);
    const criado = iso(agora - diasAtras * DIA);
    insPed.run(`AG-${anoBrasilia()}-${String(proximoNumero("pedido_agenda", anoBrasilia())).padStart(6, "0")}`, m.nome, m.telefone, m.id, tipo, assunto, descricao, bairro, endereco,
      diasPref === null ? null : dataMais(diasPref), periodo, situacao, diasAgenda === null ? null : `${dataMais(diasAgenda)}T${i % 2 ? "15" : "10"}:00`,
      resposta, criado, criado, criado, situacao === "novo" ? null : iso(agora - (diasAtras - 1) * DIA));
  });
  // Documentos de exemplo (um em cada etapa), vinculados às demandas fictícias
  const dem = db.prepare("SELECT id, protocolo, logradouro, bairro, categoria FROM demandas WHERE demo = 1 ORDER BY id").all();
  const Doc = require("./documentos/documentos");
  const insDoc = db.prepare(`INSERT INTO documentos (tipo, numero, ano, assunto, pedido, destinatario, ementa, vocativo, considerandos, dispositivo,
      justificativa, fecho, local_data, status, origem, revisado_em, protocolado_em, demo, criado_em, atualizado_em)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,?,?)`);
  const ano = anoBrasilia();
  DOCUMENTOS.forEach(([tipo, pedido, status, idxDem, diasAtras, destinatario]) => {
    const ligadas = idxDem.map((i) => dem[i]).filter(Boolean);
    const t = Doc.rascunhoModelo(tipo, pedido, Doc.contextoDemandas(ligadas.map((d) => d.id)), destinatario || "");
    const p = Doc.textosPadrao()[tipo];
    const criado = iso(agora - diasAtras * DIA);
    const numero = ["pronto", "protocolado"].includes(status) ? proximoNumero(`doc_${tipo}`, ano) : null;
    const r = insDoc.run(tipo, numero, ano, t.assunto, pedido, t.destinatario || null, t.ementa, p.vocativo, t.considerandos || null, t.dispositivo,
      t.justificativa || null, p.fecho, Doc.localData(tipo, new Date(criado)), status, "modelo",
      numero ? iso(agora - (diasAtras - 1) * DIA) : null, status === "protocolado" ? iso(agora - (diasAtras - 2) * DIA).slice(0, 10) : null, criado, criado);
    for (const d of ligadas) db.prepare("INSERT INTO documento_demandas (documento_id, demanda_id) VALUES (?, ?)").run(r.lastInsertRowid, d.id);
  });
  // Compromissos de exemplo (agenda do vereador e da equipe), perto de hoje
  const titular = db.prepare("SELECT id FROM usuarios WHERE perfil = 'titular' ORDER BY id LIMIT 1").get()?.id ?? null;
  const equipe = db.prepare("SELECT id FROM usuarios WHERE perfil <> 'titular' AND ativo = 1 ORDER BY id").all().map((u) => u.id);
  const insComp = db.prepare(`INSERT INTO compromissos (titulo, local, inicio, fim, dia_inteiro, tipo, responsavel_id, demanda_id, origem, demo, criado_em)
    VALUES (?,?,?,?,?,?,?,?,?,1,?)`);
  COMPROMISSOS.forEach(([titulo, local, dias, hIni, hFim, tipo, quem, idxDem]) => {
    const dia = dataMais(dias);
    const resp = tipo === "vereador" ? titular : equipe[quem % Math.max(1, equipe.length)] ?? titular;
    insComp.run(titulo, local, hIni ? `${dia}T${hIni}` : dia, hFim ? `${dia}T${hFim}` : null, hIni ? 0 : 1, tipo, resp,
      idxDem == null ? null : dem[idxDem]?.id ?? null, idxDem == null ? "painel" : "demanda", iso(agora - 2 * DIA));
  });
  for (const p of db.prepare("SELECT * FROM pedidos_agenda WHERE demo = 1 AND situacao = 'agendado' AND data_agendada IS NOT NULL").all()) {
    const r = insComp.run(`${{ reuniao: "Reunião", visita: "Visita", evento: "Evento" }[p.tipo] || "Compromisso"}: ${p.assunto}`.slice(0, 160),
      [p.endereco, p.bairro].filter(Boolean).join(" — ") || "Gabinete", p.data_agendada, null, 0, "vereador", titular, null, "pedido", iso(agora - DIA));
    db.prepare("UPDATE compromissos SET pedido_agenda_id = ?, municipe_id = ? WHERE id = ?").run(p.id, p.municipe_id, r.lastInsertRowid);
    db.prepare("UPDATE pedidos_agenda SET compromisso_id = ? WHERE id = ?").run(r.lastInsertRowid, p.id);
  }
  popularMapaDemo();
  popularPlannerDemo();
  popularPostsDemo();
  console.log(`[demonstração] ${EXEMPLOS.length} demandas e ${EXEMPLOS.length + PESSOAS.length} munícipes fictícios criados (DADOS_DEMONSTRACAO=1).`);
  return EXEMPLOS.length;
}

/**
 * Fase 7: pontos FICTÍCIOS no mapa (dentro do contorno de Americana, agrupados por bairro, sempre iguais)
 * e lideranças de exemplo. geo_origem = 'demonstracao' (nunca confunde com ponto real).
 */
const LIDERANCAS = [ // [nome, bairro, regiões, índices dos munícipes (demo) que trouxe]
  ["Dona Cida (associação de moradores)", "São Vito", ["São Vito", "Jardim São Paulo"], [0, 3, 6]],
  ["Pastor Elias", "Jardim da Paz", ["Jardim da Paz", "Cidade Jardim"], [1, 4]],
  ["Seu Tonho da feira", "Praia Azul", ["Praia Azul"], [2]],
];
function popularMapaDemo() {
  const M = require("./mapa/mapa");
  const anel = M.municipioGeojson().geometry.coordinates[0];
  const dentro = (x, y) => { let d = false; for (let i = 0, j = anel.length - 1; i < anel.length; j = i++) {
    const [xi, yi] = anel[i], [xj, yj] = anel[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) d = !d; } return d; };
  let semente = 7;
  const aleatorio = () => ((semente = (semente * 16807) % 2147483647) / 2147483647);
  const hash = (s) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 17);
  const centros = new Map();
  const centroDe = (bairro) => {
    if (!centros.has(bairro)) {
      semente = hash(bairro) % 2147483646 + 1;
      let p; do p = [-47.36 + aleatorio() * 0.13, -22.78 + aleatorio() * 0.10]; while (!dentro(p[0], p[1]));
      centros.set(bairro, p);
    }
    return centros.get(bairro);
  };
  const perto = (bairro) => { const [x, y] = centroDe(bairro); let p; do p = [x + (aleatorio() - 0.5) * 0.008, y + (aleatorio() - 0.5) * 0.008]; while (!dentro(p[0], p[1])); return p; };
  for (const t of ["demandas", "municipes"]) for (const r of db.prepare(`SELECT id, bairro FROM ${t} WHERE demo = 1 AND latitude IS NULL AND bairro IS NOT NULL`).all()) {
    const [lng, lat] = perto(r.bairro);
    db.prepare(`UPDATE ${t} SET latitude = ?, longitude = ?, geo_origem = 'demonstracao' WHERE id = ?`).run(lat, lng, r.id);
  }
  const muns = db.prepare("SELECT id FROM municipes WHERE demo = 1 ORDER BY id").all();
  for (const [nome, bairro, regioes, trouxe] of LIDERANCAS) {
    const [lng, lat] = perto(bairro);
    const id = db.prepare(`INSERT INTO liderancas (nome, telefone, bairro, regioes, latitude, longitude, geo_origem, observacoes, demo)
      VALUES (?,?,?,?,?,?, 'demonstracao', 'Exemplo fictício.', 1)`).run(nome, "551990002" + String(10 + trouxe[0]).padStart(4, "0"), bairro, JSON.stringify(regioes), lat, lng).lastInsertRowid;
    for (const i of trouxe) if (muns[i]) db.prepare("UPDATE municipes SET indicado_por_lideranca_id = ? WHERE id = ?").run(id, muns[i].id);
  }
  // Fase 10: emendas de exemplo (valores em centavos), com ponto perto do bairro
  const ano = Number(new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }).slice(0, 4));
  const insE = db.prepare(`INSERT INTO emendas (numero, ano, objeto, beneficiario, area, bairro, latitude, longitude, geo_origem, valor_indicado, valor_empenhado,
    valor_pago, status, status_em, entregue_em, observacoes, demo) VALUES (?,?,?,?,?,?,?,?, 'demonstracao', ?,?,?,?,?,?, 'Exemplo fictício.', 1)`);
  const insH = db.prepare("INSERT INTO emendas_historico (emenda_id, status, nota, em) VALUES (?,?,?,?)");
  for (const [num, a, objeto, benef, area, bairro, ind, emp, pago, status, dias] of EMENDAS) {
    const [lng, lat] = perto(bairro);
    const quando = iso(Date.now() - dias * 864e5);
    const id = insE.run(num, ano + a, objeto, benef, area, bairro, lat, lng, ind * 100, emp * 100, pago * 100, status, quando,
      status === "entregue" ? quando.slice(0, 10) : null).lastInsertRowid;
    insH.run(id, "indicada", "Cadastrada", iso(Date.now() - (dias + 90) * 864e5));
    if (status !== "indicada") insH.run(id, status, null, quando);
  }
}
// [número, ano relativo, objeto, beneficiário, área, bairro, indicado, empenhado, pago (R$), status, dias desde a última mudança]
const EMENDAS = [
  ["3", -1, "Reforma da cobertura da quadra da escola estadual do bairro", "E.E. do Jardim São Paulo (exemplo)", "educacao", "Jardim São Paulo", 180000, 180000, 180000, "entregue", 120],
  ["7", -1, "Equipamentos para a unidade de saúde", "UBS Jardim da Paz (exemplo)", "saude", "Jardim da Paz", 120000, 120000, 120000, "entregue", 60],
  ["2", 0, "Iluminação em LED da praça e da pista de caminhada", "Secretaria de Obras", "infraestrutura", "São Vito", 250000, 250000, 90000, "paga", 20],
  ["5", 0, "Aparelhos de academia ao ar livre", "Secretaria de Esportes", "esporte", "Jardim São Paulo", 60000, 60000, 0, "empenhada", 35],
  ["9", 0, "Castração e atendimento de animais de rua", "Entidade de proteção animal (exemplo)", "meio_ambiente", "Centro", 80000, 0, 0, "aprovada", 15],
  ["11", 0, "Oficinas culturais para jovens", "Associação cultural (exemplo)", "cultura", "São Vito", 45000, 0, 0, "indicada", 5],
];

/** Fase 8: páginas de exemplo no Planner (citam munícipes e demandas fictícios; uma data futura vai para a agenda). */
function popularPlannerDemo() {
  const P = require("./planner/planner");
  const mun = db.prepare("SELECT id, nome FROM municipes WHERE demo = 1 ORDER BY id LIMIT 2").all();
  const dem = db.prepare("SELECT id, protocolo FROM demandas WHERE demo = 1 ORDER BY id LIMIT 2").all();
  if (mun.length < 2 || dem.length < 2) return;
  const em = (dias) => { const d = new Date(Date.now() + dias * 864e5); return d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }); };
  const cit = (tipo, x) => `@[${tipo === "demanda" ? x.protocolo : x.nome}](${tipo}:${x.id})`;
  const paginas = [
    { titulo: "Reunião com moradores do São Vito", modelo: "ata", blocos: [
      { tipo: "titulo2", texto: "Participantes" },
      { tipo: "lista", texto: `${cit("municipe", mun[0])} (associação de moradores)` },
      { tipo: "lista", texto: `${cit("municipe", mun[1])}` },
      { tipo: "titulo2", texto: "Assuntos" },
      { tipo: "paragrafo", texto: `Moradores relataram de novo o problema da demanda ${cit("demanda", dem[0])}. Ficou combinada uma visita ao local em ${em(5)} às 9h.` },
      { tipo: "tabela", linhas: [["Assunto", "Responsável", "Prazo"], ["Iluminação da praça", "Assessor", em(10)], ["Poda de árvores", "Chefe de gabinete", em(15)]] },
      { tipo: "titulo2", texto: "Encaminhamentos" },
      { tipo: "checklist", texto: "Pedir à Prefeitura a troca das lâmpadas da praça", feito: false },
      { tipo: "checklist", texto: "Enviar ata para os participantes", feito: true },
    ] },
    { titulo: "Pauta da semana", modelo: "pauta", blocos: [
      { tipo: "numerada", texto: `Acompanhar ${cit("demanda", dem[1])}` },
      { tipo: "numerada", texto: "Revisar indicações prontas para protocolo" },
      { tipo: "numerada", texto: `Retorno para ${cit("municipe", mun[1])}` },
      { tipo: "citacao", texto: "Exemplo fictício para conhecer o Planner." },
    ] },
  ];
  for (const pg of paginas) {
    const r = P.criar(pg, null);
    db.prepare("UPDATE planner_paginas SET demo = 1 WHERE id = ?").run(r.id);
  }
}

/** Fase 12: artes de exemplo e um aniversariante fictício hoje (para mostrar a arte de aniversário em 1 clique). */
function popularPostsDemo() {
  const hoje = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const m = db.prepare("SELECT id, nascimento FROM municipes WHERE demo = 1 AND nascimento IS NOT NULL ORDER BY id LIMIT 1 OFFSET 3").get();
  if (m) db.prepare("UPDATE municipes SET nascimento = ? WHERE id = ?").run(m.nascimento.slice(0, 5) + hoje.slice(5), m.id);
  const ins = db.prepare("INSERT INTO posts (titulo, modelo, formato, dados, legenda, hashtags, status, demo) VALUES (?,?,?,?,?,?,?,1)");
  const exemplos = [
    ["Agenda de segunda", "agenda", "story", { campos: { data: "Segunda, 15/12", titulo: "Compromissos do gabinete", itens: "9h — Visita à UBS do Jardim da Paz\n11h — Reunião com moradores do São Vito\n14h — Sessão ordinária na Câmara\n17h — Atendimento no gabinete" } }, "rascunho"],
    ["Pedidos atendidos no ano", "numero", "feed", { campos: { numero: "128", titulo: "pedidos de moradores resolvidos em 2026", texto: "Iluminação, tapa-buracos, poda e calçadas: cada pedido acompanhado do protocolo à solução." } }, "pronto"],
    ["Como pedir pelo formulário", "carrossel", null, null, null],
    ["Indicação atendida — Jd. Colina", "indicacao_atendida", "story", { campos: { rua: "Rua Paraná", bairro: "Jd. Colina", servico: "Manutenção em vazamento" } }, "rascunho"],
    ["Solicitação atendida — Vila Jones", "solicitacao_atendida", "story", { campos: { rua: "Av. Rafael Vitta", bairro: "Vila Jones", servico: "Roçagem" },
      imagens: { vereador: { src: "/assets/vereador.jpg" } } }, "rascunho"],
    ["Emenda entregue — ginástica rítmica", "emenda_entregue", "feed", { campos: { titulo: "Emenda impositiva", destaque: "Entregue!", texto: "Novos materiais esportivos para a",
      local: "Ginástica Rítmica da associação do bairro" }, imagens: { vereador: { src: "/assets/vereador.jpg" } } }, "rascunho"],
    ["15 de novembro", "data_comemorativa", "feed", { campos: { data: "15 de novembro", titulo: "Proclamação da *República*",
      texto: "Em **15 de novembro de 1889**, o Brasil proclamava a República, pondo fim ao período imperial." } }, "rascunho"],
  ];
  for (const [titulo, modelo, formato, dados, status] of exemplos) {
    if (modelo === "carrossel") {
      ins.run(titulo, "recado", "carrossel", JSON.stringify({ campos: { titulo: "Como fazer um pedido ao gabinete", texto: "Em 3 passos, pelo celular, e com acompanhamento pelo protocolo." },
        slides: [{ titulo: "1. Abra o formulário", texto: "O link está na bio do Instagram e no QR Code dos cartazes." },
          { titulo: "2. Conte o que precisa", texto: "Escolha o assunto, o bairro e, se quiser, envie uma foto." },
          { titulo: "3. Acompanhe", texto: "Você recebe um protocolo LL e vê cada etapa até a solução." }] }),
        null, null, "rascunho");
      continue;
    }
    ins.run(titulo, modelo, formato, JSON.stringify(dados), null, null, status);
  }
}

module.exports = { popularSeVazio, EXEMPLOS };
