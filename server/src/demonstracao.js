"use strict";
/**
 * Demandas FICTÍCIAS para apresentação (DADOS_DEMONSTRACAO=1).
 * Só age com o banco vazio: no plano gratuito do Render o disco é apagado a cada reinício,
 * então o painel volta a ter dados de exemplo sozinho. Nomes e telefones são inventados
 * (WhatsApp 19 9 0000-00NN, que não existem). Nenhum WhatsApp, e-mail ou webhook é disparado.
 */
const { db, transacao } = require("./db");
const config = require("./config");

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

function popularSeVazio() {
  if (!config.dadosDemonstracao) return 0;
  if (db.prepare("SELECT COUNT(*) n FROM demandas").get().n > 0) return 0;
  const agora = Date.now(), DIA = 86400000;
  transacao(() => {
    EXEMPLOS.forEach(([dias, nome, bairro, rua, categoria, descricao, status, numero], i) => {
      const criado = agora - dias * DIA - (i % 5) * 3600000 - 9 * 3600000;
      const ano = Number(new Intl.DateTimeFormat("en", { year: "numeric", timeZone: "America/Sao_Paulo" }).format(new Date(criado)));
      const { ultimo } = db.prepare("INSERT INTO protocolo_seq(ano, ultimo) VALUES (?, 1) ON CONFLICT(ano) DO UPDATE SET ultimo = ultimo + 1 RETURNING ultimo").get(ano);
      const protocolo = `${config.vereador.prefixoProtocolo}-${ano}-${String(ultimo).padStart(6, "0")}`;
      const passos = CAMINHO[status].map(([s, d]) => [s, Math.min(criado + d * DIA, agora - 3600000)]);
      const atualizado = passos.length ? passos.at(-1)[1] : criado;
      const id = Number(db.prepare(`INSERT INTO demandas (protocolo, criado_em, atualizado_em, nome, whatsapp, bairro, logradouro, categoria,
                                    descricao, status, numero_indicacao, consentimento_em)
                                    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(protocolo, iso(criado), iso(atualizado), nome, "551990000" + String(10 + i).padStart(4, "0"), bairro, rua, categoria,
             descricao, status, numero ? `${numero}/${ano}` : null, iso(criado)).lastInsertRowid);
      const hist = db.prepare("INSERT INTO historico (demanda_id, criado_em, status, nota, usuario) VALUES (?,?,?,?,?)");
      hist.run(id, iso(criado), "recebida", "Registrada pelo portal", "portal");
      for (const [s, t] of passos) hist.run(id, iso(t), s, s === "protocolada" && numero ? `Nº da Indicação: ${numero}/${ano}` : null, "gabinete");
      db.prepare("INSERT INTO tarefas (demanda_id, tipo) VALUES (?, 'documento')").run(id); // gera a Indicação em segundo plano
    });
  });
  console.log(`[demonstração] ${EXEMPLOS.length} demandas fictícias criadas (DADOS_DEMONSTRACAO=1).`);
  return EXEMPLOS.length;
}

module.exports = { popularSeVazio, EXEMPLOS };
