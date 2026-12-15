# Portal de Demandas — Status do projeto

Gabinete do Vereador **Lucas Leoncine** — Câmara Municipal de Americana/SP
Última atualização: 14/12/2026

## Andamento

| Etapa | Situação |
|---|---|
| 1. Identidade visual + formulário mobile-first | ✅ Concluída |
| 2. API + banco + webhook do gabinete + painel por bairro | ✅ Concluída |
| 3. Gerador do documento de Indicação (DOCX/PDF) | ✅ Concluída — **padrão oficial do gabinete** desde 15/11/2026 (ver abaixo) |
| 4. Protocolo + retorno WhatsApp/E-mail + acompanhamento | ✅ Concluída |
| 5. Lista de 219 bairros | ✅ Concluída (05/11/2026) — `public/config.js` |
| 6. Busca de bairro por texto **acima da lista** | ✅ Concluída (09/11/2026) — `public/bairro-busca.js` |
| 7. Demonstração interativa com a mesma busca | ✅ Atualizada (16/11/2026) — `demo-interativa.html` agora igual à versão publicada |
| 8. Ajustes para celular e tablet (320, 375, 425 e 768 px) | ✅ Concluída (09/11/2026) — `public/styles.css`, `painel/painel.css`, `painel/painel.js`, demonstração |
| 9. Busca por CEP no campo de bairro (ViaCEP) | ✅ Concluída (09/11/2026) — `public/bairro-busca.js`, CSP em `server/src/http.js` |
| 10. Paleta oficial do Instagram | ✅ Concluída (13/11/2026) — `public/styles.css`, `painel/painel.css`, demonstração publicada |
| 11. Indicação no padrão oficial + redação por IA (prompt do gabinete) + mapa e foto | ✅ Concluída (15/11/2026) |
| 12. Limão mais escuro + fundos com textura | ✅ Concluída (16/11/2026) — `public/styles.css`, `painel/painel.css`, demonstração publicada |
| Testes automáticos | ✅ `npm run teste` 32/32 · `npm run teste:ia` 7/7 |

## Plataforma do gabinete — Fase 13: Eleições (desligado), Suporte e canal de mensagem (14/12/2026, branch `plataforma-gestao`, ainda NÃO está no main)
- **Eleições**: só a estrutura. Com `MODULO_ELEICOES=0` (padrão) o módulo não aparece no menu e a rota responde 403 até para o Titular.
  Ligado, mostra "Módulo reservado", sem nenhuma função e sem usar dados do gabinete, até o escopo ser definido com o jurídico.
- **Suporte** (link "Ajuda e suporte" no rodapé do menu, `#/suporte`): qualquer perfil abre chamado (dúvida, problema, sugestão);
  a tela de origem vai junto (protocolo trocado por "…"). Titular e Chefe veem todos, respondem e mudam a situação
  (Aberto → Em andamento → Respondido → Fechado); cada pessoa vê só os seus. Aviso no sino para quem atende e para o autor quando
  há resposta; e-mail para `SUPORTE_EMAIL` se `EMAIL_PROVEDOR` estiver configurado. Limite de 5 chamados em 10 min por pessoa.
  Migração `014_suporte.js`.
- **WhatsApp oficial (preparação)**: todo link de WhatsApp do painel passa por `CanalMensagem` (`canal-mensagem.js`): avisos de
  demanda, pedidos de agenda, aniversário, resposta sugerida pelo Assistente e os botões "WhatsApp" de munícipe e liderança
  (`conversa_url`). O contrato do canal está documentado no arquivo; `CANAL_MENSAGEM=oficial` está reservado e, enquanto não for
  implementado, o painel continua no wa.me. Um teste garante que nenhum outro arquivo monta link `wa.me` por conta própria.
- Testes: `testes/fase13.test.js` (3). Unidade 108/108; `npm run teste` passou. Navegador: recepção abre chamado, Titular recebe aviso
  e responde, autor é avisado; Eleições fora do menu; celular sem rolagem lateral.

## Plataforma do gabinete — Fase 12: Posts e stories (14/12/2026, branch `plataforma-gestao`, ainda NÃO está no main)
- **Menu Mandato › Posts e stories** (`#/posts`): artes a partir de **8 modelos** (ação/entrega, agenda do dia, projeto, recado,
  número/indicador, evento, aniversário, antes e depois), nas cores e fontes do portal (marinho/azul/ciano/lima, Sora + Instrument Sans)
  e com a marca do gabinete (selo + "Gabinete do Vereador…" + @instagram de Dados do mandato ou o nome da Câmara).
- **Formatos**: feed 4:5 (PNG/JPG), **story 9:16 em vídeo animado** de 7 s (MP4 gravado no próprio navegador: Chrome, Edge e Safari;
  em navegador que só grava WebM, o servidor converte se tiver `ffmpeg`, senão baixa WebM) e **carrossel** com lâminas numeradas
  ("2/5"; capa com o modelo, demais lâminas com título/texto/foto), baixado em `.zip` com um PNG por lâmina.
- **Editor**: arrastar foto, texto e marca na prévia (mouse, dedo ou setas do teclado), tamanho de cada elemento, "Restaurar posições";
  campos por modelo; fotos enviadas (JPG/PNG/WEBP) ou da demanda de origem; gravação automática com controle de versão.
- **Legenda e hashtags** por IA (regras: informativo, impessoal, sem voto/partido/elogio, sem dado pessoal; campos mascarados) ou
  automáticas por modelo sem IA. **Alerta** quando o texto parece campanha ou promoção pessoal ("vote", "candidato", "eu fiz",
  "graças ao vereador"…); não bloqueia, avisa.
- **Aniversário em 1 clique**: lista de aniversariantes do dia (munícipes com nascimento; exige ver Munícipes) → arte com o primeiro
  nome (sem "Dona/Seu/Dr.") + botão "Mensagem no WhatsApp" (via `CanalMensagem`). A arte é para enviar à pessoa, não para publicar.
- **A partir de demanda resolvida**: botão "Criar arte" na ficha → antes e depois (fotos da demanda) ou ação/entrega; leva só assunto,
  rua e bairro (nunca nome, telefone ou número da casa).
- Migração `013_posts.js` (`posts`, `posts_imagens`); fotos em `dados/posts/<id>/`. Demonstração: 3 artes de exemplo e um aniversariante
  fictício no dia; `limpar-demonstracao` apaga artes `demo = 1` e as fotos delas.
- Testes: `testes/fase12.test.js` (7). Unidade 105/105. Navegador: lista, aniversário, nova arte, upload, arraste, legenda, alerta,
  PNG/JPG, vídeo MP4 (H.264 1080×1920, 7 s), carrossel .zip (4 PNGs 1080×1350), arte da demanda, celular sem rolagem lateral.
- Pendente/decisão: `ffmpeg` **não** foi incluído no Dockerfile (pesa na imagem; os navegadores principais já gravam MP4). Se o gabinete
  usar Firefox, dá para incluir depois (`apt-get install ffmpeg`).

## Plataforma do gabinete — Fase 11: Assistente IA (14/12/2026, branch `plataforma-gestao`, ainda NÃO está no main)
- **Chat** (menu Assistente, `#/assistente`): responde com **números do banco**, por "chamadas de ferramenta" (contar/listar demandas
  por assunto, bairro, período e etapa; paradas há N dias; detalhe de uma demanda; munícipes; agenda; Na Câmara; emendas; prestação de
  contas). Cada ferramenta exige a permissão do usuário (checada de novo no servidor); a IA só recebe as que a pessoa pode usar.
  Para a IA não vão nome, telefone, e-mail, CPF nem endereço (texto mascarado: `[munícipe]`, `[telefone]`…). Abaixo de cada resposta:
  "Consultou: …".
- **Sem IA** (`IA_PROVEDOR=desligado` ou falha da IA): modo automático entende perguntas diretas por palavras-chave
  (`assistente/sem-ia.js`) e responde com as mesmas ferramentas.
- **PDF/planilha → demandas em lote**: 📎 aceita PDF com texto (abaixo-assinado), xlsx e csv. A leitura é **local, sem IA**
  (`pdftotext -layout` do poppler-utils, agora no Dockerfile; colunas pela posição, células quebradas juntadas, CPF/RG/assinatura
  ignorados). Mostra "Encontrei N pedidos", assunto e bairro sugeridos, **Ver lista** (marcar/desmarcar) e **Confirmar**.
  PDF digitalizado (só imagem) pede a planilha.
- **Ações com confirmar e desfazer** (`acoes_assistente`): lançar demandas em lote e mudar etapa só acontecem ao clicar Confirmar
  (clique duplo não duplica). **Desfazer**: etapa volta se ninguém mexeu depois; no lote apaga as demandas ainda intactas (e os
  munícipes criados só para elas) e lista as que foram mantidas. Tudo auditado.
- **Na ficha da demanda**: botões "Resumir" e "Sugerir resposta" (mensagem editável + Copiar + WhatsApp com o primeiro nome).
- Conversas são de cada pessoa (ninguém vê a de outro), apagadas depois de `ASSISTENTE_RETENCAO_DIAS` (90); limite
  `ASSISTENTE_LIMITE_HORA` (60 perguntas/hora). Migração `012_assistente.js`. IA: `ia/provedor.js` ganhou `conversar` com ferramentas
  (Anthropic e OpenAI; `simulado` para testes).
- Testes: `testes/fase11.test.js` (10 testes). Unidade 98/98; `npm run teste` passou; teste no navegador (perguntas, ficha, PDF,
  confirmar/desfazer, celular 390 px sem rolagem lateral).
- Pendente: testar com a chave de IA real no Render (com `IA_PROVEDOR=anthropic`); PDF digitalizado não tem OCR.

## Plataforma do gabinete — Fase 10: Emendas e Prestação de contas (14/12/2026, branch `plataforma-gestao`, ainda NÃO está no main)
- **Emendas** (menu Prestação de contas › aba Emendas): cadastro com número, ano, objeto, órgão, beneficiário, área, bairro/local,
  valores indicado/empenhado/pago e status (Indicada → Aprovada → Empenhada → Paga → Entregue), com histórico de cada mudança.
  Cards: total destinado, já pago (% do total), entregues e bairros atendidos. Filtros por ano, status, área, bairro e busca; CSV.
  Botão "Marcar como <próximo status>" na ficha. Migração `011_emendas.js`.
- **Mapa**: camada "Emendas" ligada (ícone R$ colorido pelo status); ao clicar num bairro aparecem as emendas e o valor, com link
  para a lista filtrada. Emenda com endereço entra na localização automática (como demandas e lideranças).
- **Prestação de contas** (`#/prestacao`): período (30 dias, 90 dias, este ano, mandato, datas livres); destaque de demandas resolvidas
  com %, registradas, munícipes atendidos, bairros alcançados, tempo médio, proposições (situação oficial da Câmara; sem importação,
  documentos protocolados), compromissos cumpridos, emendas e presença; gráfico mês a mês (registradas x resolvidas); mapa "onde o
  mandato atuou"; tabela por bairro e destaques. **Exportar PDF** (e Word).
- **Página pública** `/prestacao.html`: desligada até alguém com permissão clicar em "Publicar página". Só números agregados; nenhum
  nome, telefone, endereço, protocolo ou texto de demanda; bairro com 1–2 demandas aparece como "1 a 2"; moções/homenagens fora dos destaques.
- Variável nova: `MANDATO_INICIO` (padrão 2025-01-01).
- Testes: `testes/fase10.test.js` (9 testes; inclui varredura do JSON público contra dados pessoais). Unidade 88/88; `npm run teste` passou.

## Plataforma do gabinete — Fase 9: Na Câmara (14/12/2026, branch `plataforma-gestao`, ainda NÃO está no main)

**Investigação da fonte**: a Câmara de Americana **não usa o SAPL**; usa o **SISCAM** (SINO Informática), em
https://americana.siscam.com.br (o antigo consulta.siscam.com.br/camaraamericana redireciona para lá). Não há API, mas há:
exportação **CSV oficial** da pesquisa de documentos por autor (tipo, número, ano, data, ementa, autoria, situação, protocolo;
já separa autoria de "apoio"), página pública do vereador (partido, legislatura, votos, comissões, Mesa) e a página de cada
sessão com a chamada ("Presentes"/"Ausentes"). O vereador é o id 3691.

**Feito**
- Migração `010_na_camara.js`: `proposicoes_camara`, `proposicoes_camara_historico` (cada mudança de situação),
  `presencas_camara`, `camara_importacoes`. Nada existente muda.
- Adaptador `FonteDadosCamara` (`server/src/camara/fonte-siscam.js`: perfil, proposições, ids dos documentos, sessões, presença);
  trocar de sistema = outra fonte com a mesma interface. `CAMARA_FONTE=manual` desliga e deixa só o CSV.
- Importação (`server/src/camara/camara.js`): automática 1×/dia (e ao ligar o serviço, se a última tiver mais de 20 h — o Render
  gratuito dorme e apaga o disco) + botão **Atualizar agora** (roda em segundo plano; a tela acompanha). 1ª vez: desde
  `CAMARA_ANO_INICIAL` (2025); depois, ano atual e anterior. Pausa de 0,7 s entre páginas; chamada já lida não é baixada de novo.
  Teste real em 14/12/2026: 1.684 proposições de 2026, todas com link para a página na Câmara, 49 sessões com chamada (~2,5 min).
- Situação oficial → categoria (protocolado, em tramitação, em pauta, aprovado, encaminhado ao Executivo, rejeitado, arquivado,
  retirado), sempre com o texto oficial junto. Mudança vira histórico, aviso no sino (quem vê o módulo) e item no feed do Painel.
- **Importação por CSV** (o próprio CSV exportado do site da Câmara, ou Data;Sessão;Presente para presenças).
- Tela **Na Câmara** (`painel/modulos/camara.js`): indicadores do ano (proposições, aprovadas, % de presença, em tramitação),
  perfil oficial (partido, legislatura, Mesa, comissões vigentes), lista filtrável (busca por número ou ementa, tipo, situação,
  autoria/coautoria) com "Ver na Câmara", aba de presença, exportar CSV (auditado).
- Painel: card "Na Câmara" com a situação oficial (primeiro o que mudou, depois projetos/moções/requerimentos); saudação usa
  partido e legislatura oficiais se o gabinete não preencheu. Proposição ligada ao documento do gabinete pelo "Número na Câmara".
- Testes: `testes/fase9.test.js` (5 testes, SISCAM falso com o mesmo HTML/CSV). Unidade 79/79; `npm run teste` ok.

**Pendente / observações**
- "Em pauta" só aparece se o texto da situação disser; a pauta das sessões futuras não é cruzada.
- Se o SISCAM mudar o layout, a importação avisa na tela e o CSV continua funcionando.
- Votações nominais (como o vereador votou) estão nas páginas de sessão, mas não foram importadas.

## Plataforma do gabinete — Fase 8: Planner (14/12/2026, branch `plataforma-gestao`, ainda NÃO está no main)

**Feito**
- Migração `009_planner.js`: `planner_paginas` (blocos em JSON, modelo, versão, arquivada), `planner_vinculos` (munícipe/demanda/documento
  citados) e `planner_datas` (datas escritas no texto). Nada existente muda.
- **Editor em blocos** (`painel/modulos/planner.js`): texto, título, subtítulo, lista, lista numerada, checklist, citação, tabela simples
  e divisor. Menu `/`, atalhos de início de linha (`# `, `## `, `- `, `1. `, `[] `, `> `, `---`), Enter/Backspace/setas entre blocos,
  Alt+↑/↓ para mover, menu ⋮⋮ do bloco (trocar tipo, mover, duplicar, excluir), colar só texto. Salva sozinho (1,2 s).
  Duas pessoas na mesma página: quem salvar por último recebe aviso (409) em vez de apagar o trabalho do outro.
- **Modelos prontos**: ata de reunião, pauta, plano de visita, lista de pedidos (`server/src/planner/modelos.js`).
- **Citações**: `@` cita munícipe e `#` cita demanda ou documento; tudo vira vínculo (painel "Ligações"), a ficha do munícipe
  mostra "Citado no Planner" e a demanda citada ganha nota no histórico.
- **Checklist → demanda**: "virar demanda" abre a Nova demanda já preenchida (origem Planner, munícipe citado no item);
  o protocolo aparece no item e a demanda registra "Criada a partir do Planner".
- **Datas → agenda**: "15/12/2026 às 14h" escrito na página aparece na Agenda (só para quem vê o Planner; clicar abre a página).
- **PDF/Word** de qualquer página (`server/scripts/planner_docx.py` sobre `templates/documento.docx`, PDF pelo LibreOffice), exportação auditada.
- Arquivar (só leitura, sai da agenda e das fichas), excluir, busca no título e no texto (também na busca global).
- LGPD: apagar dados de um munícipe troca a citação dele nas páginas por "[munícipe anonimizado]".
- Demonstração: 2 páginas de exemplo; `limpar-demonstracao` remove. A tecla `/` da busca global não age mais dentro de texto editável.
- Testes: `testes/fase8.test.js` (7 testes). Unidade 74/74; `npm run teste` ok.

**Pendente**
- Sem edição simultânea em tempo real (é por versão, com aviso). Sem imagens/anexos dentro da página.
- Datas na agenda não sincronizam com o Google Agenda (são só leitura no calendário do painel).

## Plataforma do gabinete — Fase 7: Mapa do mandato e Lideranças (14/12/2026, branch `plataforma-gestao`, ainda NÃO está no main)

**Feito**
- Migração `008_mapa_liderancas.js`: tabelas `liderancas`, `bairros` (nome + polígono GeoJSON + centro), `geocodificacao` (cache)
  e coluna `geo_origem` em demandas/munícipes (formulario | manual | geocodificado | demonstracao). Nada existente muda.
- **Mapa** (`painel/modulos/mapa.js`, `server/src/mapa/mapa.js`, `rotas/mapa.js`) com Leaflet 1.9.4 + Leaflet.heat 0.2.0
  vendorizados (BSD-2, `painel/vendor/`, carregados só ao abrir o Mapa); fundo OpenStreetMap (origem liberada no CSP só para imagens).
  - Contorno de Americana (IBGE, `server/dados-base/americana-ibge.geojson`).
  - Camadas: demandas (cor por etapa, borda vermelha = urgente, tracejado = ponto aproximado), mapa de calor, munícipes,
    lideranças; "Emendas" aparece desligada até a fase 10. Cada camada só chega a quem tem permissão no módulo.
  - **Bairros sem demanda recente** (padrão 90 dias, configurável e salvável como padrão), em lista e destacados no mapa.
  - Filtros por período, tipo e etapa. Clicar no bairro mostra total, resolvidas, última demanda, lideranças (emendas na fase 10).
  - Os 219 bairros do formulário são pré-carregados; sem polígono oficial, cada bairro fica no centro dos pontos ou é localizado pelo nome.
  - **Importar contorno dos bairros** (GeoJSON WGS84): casa os nomes sem acento/maiúscula, cria os que faltam, recusa arquivo projetado (UTM) com instrução.
- **Geocodificação** (`server/src/mapa/geocodificador.js`): Nominatim por padrão, só o endereço (nunca nome/telefone/relato),
  cache por consulta, 1 pedido/s, lotes de 20 a cada 10 min + botão "Localizar agora"; nunca sobrescreve ponto marcado;
  descarta resultado fora de Americana; endereço alterado com ponto aproximado → ponto sai para localizar de novo.
- **Lideranças** (`server/src/liderancas.js`, `painel/modulos/liderancas.js`, aba do Mapa): cadastro (do zero ou a partir de um
  munícipe), regiões de atuação, quem cada uma trouxe (vincular/desvincular munícipes; "Trazido(a) por" na ficha do munícipe),
  demandas dessas pessoas, CSV (exportação auditada), busca global. LGPD: anonimizar o munícipe também limpa a liderança ligada.
- Demonstração: pontos fictícios (dentro do contorno, por bairro) e 3 lideranças de exemplo; `limpar-demonstracao` remove.
- Testes: `testes/fase7.test.js` (7 testes, serviço de mapas falso). Unidade 67/67; `npm run teste` ok.

**Pendente / depende do gabinete**
- **Polígonos oficiais dos bairros**: não há arquivo público; pedir à Prefeitura (Planejamento/Cadastro) o mapa de bairros em
  GeoJSON ou shapefile (converter no QGIS para GeoJSON EPSG:4326) e importar em Mapa → "Importar contorno dos bairros".
- Camada de emendas (fase 10). Mover pino manualmente no mapa ainda não existe (o ponto se edita pela latitude/longitude).
- Em produção o fundo vem do servidor público do OpenStreetMap (uso leve permitido, com crédito). Se o uso crescer, trocar por um provedor
  com `MAPA_PAINEL_TILES_URL`.

## Plataforma do gabinete — Fase 6: Painel com indicadores e resumo do dia (14/12/2026, branch `plataforma-gestao`, ainda NÃO está no main)

**Feito**
- Topo da tela **Painel** virou "Início": saudação ("Bom dia, Lucas") com cargo, nome do vereador, partido e legislatura
  (de Dados do mandato; se vazios, aparece o atalho para preencher) e a Câmara.
- **Resumo do dia** (`server/src/inicio.js`, `rotas/inicio.js`): frase-título, parágrafo e lista "Comece por aqui"
  (atrasadas — mais antigas primeiro, com dias de atraso —, vencem hoje, urgentes, esperando resposta há mais de 15 dias).
  Com IA ligada (`IA_PROVEDOR`) o texto é da IA; sem IA (ou se ela falhar) sai o **resumo automático** com os números.
  Guardado por dia em `configuracoes.resumo_dia`; botão **Atualizar** gera de novo (intervalo mínimo de 60 s).
  Para a IA vão só números, protocolo, **tipo** da demanda (não o título, que pode ter endereço), bairro, etapa, prioridade,
  dias de atraso e só os **horários** da agenda. Protocolo inventado pela IA é descartado.
- Contadores no rodapé do resumo (atrasadas, esperando resposta, vencem hoje, compromissos do dia) levam à lista já filtrada
  (`#/demandas/atrasadas`, `/aguardando`, `/vencem_hoje`).
- Indicadores: demandas abertas (+ novas na semana), resolvidas no mês (% no prazo), munícipes (sem anonimizados),
  compromissos de hoje (próximo horário). Cada um aparece só para quem tem permissão no módulo.
- **Atividades recentes**: novas demandas, mudanças de etapa, documentos (elaboração/pronto/protocolado), pedidos de agenda,
  compromissos — filtradas pelas permissões de quem vê; sem nome/telefone do cidadão.
- Card **Na Câmara**: por enquanto as últimas proposições prontas/protocoladas do próprio gabinete; a situação na Câmara
  (tramitação, votação) chega na fase 9.
- Os gráficos, filtros e relatório antigos continuam abaixo ("Números das demandas").
- **Bug antigo corrigido** (desde a fase 2): os cartões "Em aberto / Urgentes / Atrasadas" da tela de Demandas davam erro
  (`ABERTAS is not defined` em `estatisticas.js`). Novos filtros `situacao=vencem_hoje` e `aguardando`.
- Testes: `testes/fase6.test.js` (6 testes). Unidade 60/60; `npm run teste` ok.

**Pendente**: card "Na Câmara" com a situação real (fase 9); o feed ainda não tem "proposição aprovada" (depende da fase 9).

## Plataforma do gabinete — Fase 5: agenda com Google Agenda (14/12/2026, branch `plataforma-gestao`, ainda NÃO está no main)
- **Calendário** (`#/agenda`): agenda do vereador e da equipe juntas, visões **mês, semana e lista** (no celular abre em
  lista), legenda Vereador / Equipe / Prazo / Planner (o Planner entra na fase 8). Filtros por pessoa ("Agenda do
  vereador" ou alguém da equipe) e com/sem prazos. Os **prazos das demandas em aberto** aparecem no dia do prazo.
- **Arrastar para mudar a data** (mês e semana): compromisso mantém o horário; arrastar um prazo muda o prazo da demanda.
  Clicar num dia cria compromisso; clicar num compromisso abre para editar ou cancelar. Migração 007.
- **Compromisso**: título, agenda de (vereador/equipe), responsável (recebe aviso no sino), dia inteiro ou horário,
  local, demanda ligada (fica no histórico da demanda) e anotações. Cancelar não apaga a linha (para sair do Google).
- **Pedidos de agenda** viraram a aba "Pedidos" (`#/agenda/pedidos`), com o botão **Criar compromisso** (o pedido passa a
  Agendado e fica ligado ao compromisso). Na ficha da demanda, **Agendar visita** funciona.
- **Google Agenda** (cada pessoa conecta a sua): OAuth com escopo **só de eventos**, refresh token **cifrado** no banco,
  janela de **30 dias para trás até 6 meses à frente**, sincronização nos dois sentidos (ao mexer no portal, a cada 15 min
  e no botão "Sincronizar agora"), **Desconectar** revoga o acesso e mantém os compromissos. Sem as variáveis
  `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`, o cartão explica que falta configurar e o resto funciona normalmente.
- **Busca global** encontra compromissos. Tudo auditado.
- Testes: `npm run teste` todos ✅ e `npm run teste:unidade` 54/54 (+ 9 da agenda, com um Google falso: estado do OAuth,
  escopo, token cifrado, envio/recebimento/edição/cancelamento, troca de responsável, desconectar, janela).
- Pendente: criar o cliente OAuth no Google Cloud (gratuito) e cadastrar `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` no
  Render, com a URI de retorno `<URL_PUBLICA>/api/painel/agenda/google/retorno`. Enquanto o app estiver "em teste" no
  Google, só os e-mails cadastrados como testadores conseguem conectar.

## Plataforma do gabinete — Fase 4: documentos com IA (14/12/2026, branch `plataforma-gestao`, ainda NÃO está no main)
- **Documentos** (`#/documentos`): Indicação, Requerimento, Moção, Projeto de Lei e Ofício. Lista com contadores por
  status, filtros (tipo, status, ano, busca) e editor por seções da estrutura regimental (ementa, vocativo,
  considerandos, parte dispositiva, justificativa, fecho, local e data; destinatário no ofício). Migração 006.
- **Fluxo**: "Novo documento" → o usuário descreve o pedido em uma frase (e, se quiser, os protocolos das demandas) →
  **rascunho**. Com IA ligada (`IA_PROVEDOR` + `IA_CHAVE`), a IA redige; desligada ou com falha, sai o **rascunho
  automático** do gabinete (estrutura regimental + dados das demandas, com [COMPLETAR: …] grifado em amarelo no Word).
  Dados reais entram agregados ("registrou 2 demandas de Iluminação nos últimos 60 dias…"); nome, telefone e e-mail de
  munícipe nunca vão para a IA, e texto da IA que cite algum deles é descartado.
- **Status**: rascunho → revisão → pronto para assinar → protocolado. Só fica **pronto** depois da revisão com a caixa
  "Li e revisei" (registra quem e quando); mexer no texto de um documento pronto o devolve para revisão; protocolado
  trava o texto e não pode ser excluído (dá para desfazer o protocolo).
- **Numeração** automática por tipo e ano ao ficar pronto, com ajuste manual (não repete número no mesmo tipo/ano e a
  sequência automática pula números usados à mão). Campo extra para o nº/protocolo dado pela Câmara.
- **Word e PDF** pelo mesmo pipeline Python + LibreOffice: a Indicação usa o modelo oficial atual (`indicacao.docx`,
  com a foto da demanda vinculada); os demais usam `templates/documento.docx` (mesmo cabeçalho, brasão, marca-d'água e
  rodapé; gerado por `scripts/gerar_modelo_documento.py`). Antes de pronto, o arquivo sai com "RASCUNHO EM REVISÃO".
- **Ficha da demanda**: "Documentos vinculados" mostra os documentos e tem os botões **Ofício ao órgão** e
  **Requerimento** (já com a demanda, o órgão e o texto do pedido). **Busca global** encontra documentos.
- **Dados do mandato → Modelos de documentos**: vocativo, fecho e local/data editáveis por tipo; baixar e **enviar um
  modelo Word próprio** por tipo (para trocar brasão, cabeçalho ou assinatura) e voltar ao padrão.
- **Camada de IA** (`server/src/ia/provedor.js`): provedor abstraído — anthropic, openai (compatível) ou simulado
  (testes). Chave e modelo só em variável de ambiente. A Indicação automática da demanda continua como antes.
- Testes: `npm run teste` todos ✅ e `npm run teste:unidade` 45/45 (+ numeração por tipo/ano e ajuste manual, revisão
  obrigatória, protocolo trava, IA sem dados pessoais e com volta ao rascunho automático, Word gerado, busca).
- Pendente: escolher o provedor de IA e cadastrar `IA_PROVEDOR`/`IA_CHAVE` no Render (custo por uso; sem isso o
  rascunho automático funciona). Vínculo com o Planner chega na fase 8.

## Plataforma do gabinete — Fase 3: público (14/12/2026, branch `plataforma-gestao`, ainda NÃO está no main)
- **Formulário do cidadão**: quando a categoria tem mais de um assunto cadastrado (Tipos de demanda), aparece o campo
  opcional "Assunto". Já tinha foto, bairro, aceite de privacidade e proteção contra spam (limite por IP + campo isca).
  A demanda entra como origem "Formulário online", etapa Recebido, ligada ao munícipe.
- **Acompanhamento**: barra com as 4 etapas públicas (Recebido / Em análise / Encaminhado ao órgão / Concluído) e o
  resultado ("Pedido atendido" ou "encerrado sem atendimento"). Nada interno aparece (responsável, órgão, notas).
  Links antigos continuam valendo.
- **Pedir agenda** (`/agenda.html`, página pública nova): reunião no gabinete, visita ao bairro, convite para evento.
  Número próprio **AG-AAAA-NNNNNN** (não consome número de demanda), consultável na mesma página de acompanhamento.
  Liga ao munícipe pelo telefone, avisa no sino quem edita a Agenda, limite de 5 pedidos/hora por IP. Migração 005.
- **Agenda → Pedidos** (`#/agenda`): lista com contadores, ficha do pedido com situação (Novo, Em análise, Agendado,
  Não foi possível agendar, Cancelado), data/hora combinada, responsável, resposta e observação interna; "Responder
  pelo WhatsApp" com texto pronto. O calendário com Google Agenda é a fase 5.
- **Dados do mandato** (`#/mandato`): partido, legislatura, contatos e horário do gabinete; etapas; atalho para tipos
  e órgãos; **QR Codes** do formulário, da agenda e do acompanhamento (copiar link, baixar SVG, imprimir cartaz A4);
  **modelos de mensagem do WhatsApp editáveis** (voltar ao padrão a qualquer momento). Tudo auditado.
- Testes: `npm run teste` todos ✅ e `npm run teste:unidade` 37/37 (+ pedidos AG, sem duplicar, validações, consulta
  pública sem dados internos, assunto do formulário).
- Pendente: no Render, conferir `URL_PUBLICA` (o QR Code usa esse endereço). Foto/brasão e modelos de documento: fase 4.

## Plataforma do gabinete — Fase 2: demandas e munícipes (14/12/2026, branch `plataforma-gestao`, ainda NÃO está no main)
- **Migração 004** (preserva tudo): cria munícipes (um por telefone das demandas antigas, sem duplicar), tipos de demanda
  (10, um por categoria) e órgãos (9 da Prefeitura de Americana); cada demanda antiga ganha etapa (pelo status), título,
  tipo e órgão. Tabelas novas: fotos antes/depois, encaminhamentos, mensagens, avisos, configurações.
- **Etapas internas**: Recebido → Em análise → Encaminhado → Aguardando resposta → Resolvido / Não atendido. O `status`
  antigo continua sincronizado, então o acompanhamento público, os relatórios, o webhook e os avisos automáticos seguem
  iguais. Público vê 4: Recebido / Em análise / Encaminhado ao órgão / Concluído.
- **Demandas** (`#/demandas`): contadores clicáveis (em aberto, urgentes, atrasadas, resolvidas no mês), filtros,
  **quadro** com arrastar e soltar entre etapas (urgentes no topo) ou **lista** ordenável — a escolha fica salva.
  **Nova demanda** com busca de munícipe ou cadastro na hora. **Ficha** `#/demandas/LL-…`: barra de etapas clicável,
  detalhes editáveis (tipo, órgão, prioridade, responsável, prazo, nº da Indicação…), fotos antes/depois (câmera no
  celular), encaminhamentos em checklist, Indicação (Word/PDF/IA, como antes), histórico com anotações, automações,
  munícipe e outras demandas dele, "Avisar pelo WhatsApp" (modelo → prévia editável → wa.me, fica no histórico),
  Exportar PDF (impressão). Agendar visita fica para a fase 5.
- **Tipos e órgãos** (`#/demandas/config`): cadastro editável por quem edita os Dados do mandato.
- **Munícipes** (`#/municipes`): busca, bairro, etiquetas, aniversariantes (hoje / 7 dias / mês), ficha com demandas,
  nova demanda a partir da ficha, aviso de duplicado (mesmo telefone ou nome + nascimento), exportação CSV (auditada) e
  **apagar dados pessoais a pedido (LGPD)** — as demandas ficam sem identificação para a estatística.
- **Importar planilha** (`#/municipes/importar`, .xlsx ou .csv, leitor próprio sem bibliotecas): escolher colunas →
  prévia (novos / já cadastrados / repetidos / com erro) → completar ou ignorar quem já existe → relatório.
- **Avisos** (sino no topo): demanda nova do formulário, atribuição, mudança de etapa, prazo vencendo/vencido.
- Formulário do cidadão agora liga a demanda ao munícipe (cria ou encontra pelo WhatsApp).
- Testes: `npm run teste` todos ✅ e `npm run teste:unidade` 31/31 (+ migração 004 em banco antigo, etapa↔status,
  importação 2× sem duplicar, munícipe duplicado, anonimização, telefone).
- Pendente desta fase: modelos de mensagem editáveis pela tela (hoje: padrões no código, sobrescrevíveis na tabela de
  configurações); mapa de calor e bairros vão na fase 7.

## Plataforma do gabinete — Fase 1: base (14/12/2026, branch `plataforma-gestao`, ainda NÃO está no main)
Pedido do usuário: ampliar o portal para a gestão completa do mandato, por fases (spec "prompt-plataforma-gabinete.md").
Regras e mapa do código: `CLAUDE.md`.
- **Migrações do banco** (`server/migracoes/`): o esquema antigo virou base congelada; cada mudança é um arquivo
  numerado que roda uma vez. 001 numeração genérica (protocolos continuam de onde pararam), 002 marca `demo`,
  003 usuários, sessões, permissões e auditoria. Testado sobre um banco no formato do atual.
- **Login individual**: cada pessoa tem usuário e senha (scrypt). Senha provisória obrigatoriamente trocada no
  primeiro acesso. Sessão por cookie seguro (12 h parado / 7 dias no máximo). Bloqueio após 10 erros.
- **Verificação em 2 etapas** (app autenticador, QR Code) obrigatória para o Titular, opcional para os demais;
  8 códigos de recuperação de uso único. Dispensada só no modo demonstração.
- **Perfis e permissões**: Titular, Chefe de Gabinete, Assessor, Recepção × ver/criar/editar/excluir/exportar por área.
  O Titular edita a matriz em Equipe → Permissões. Conferido no servidor em todas as rotas.
- **Auditoria**: entradas (e erros), mudanças de situação, edição de Indicação, exportação de relatório, equipe e
  permissões, com antes/depois. Equipe → Auditoria (filtros por pessoa, tipo, data e registro).
- **Novo layout do painel**: menu lateral por grupos (Atendimento, Mandato, Gestão), "em breve" nas áreas das
  próximas fases, busca global (tecla `/`) por protocolo, nome, telefone, rua, bairro e nº da Indicação,
  Minha conta (senha e 2FA). Mesmas cores e fontes. No celular o menu vira gaveta.
- **Demonstração separada do real**: tudo que é fictício tem `demo = 1`; se houver demanda real, `DADOS_DEMONSTRACAO`
  é ignorado. Para o uso real: desligar a variável e rodar `npm run limpar-demonstracao -- --confirmar`.
- Links antigos `/painel/#LL-2026-000123` continuam abrindo a ficha da demanda.
- Testes: `npm run teste` 39/39 (agora com login, troca de senha, 2FA, CSRF e bloqueio) e `npm run teste:unidade` 21/21
  (numeração com 2 processos simultâneos, migração de banco antigo, permissões de todas as rotas, TOTP RFC 6238, senhas).
- Pendente desta fase: nada bloqueante. Ao publicar no Render, conferir o login com 2FA num celular de verdade.

## Preparação para a apresentação (01/12/2026)
- **Dados de exemplo no painel:** com `DADOS_DEMONSTRACAO=1` (já no `render.yaml`), o portal cria 18 demandas **fictícias** ao iniciar, se o banco estiver vazio (`server/src/demonstracao.js`). Bairros, categorias e situações variados, de 4 meses atrás até hoje, com histórico e número de Indicação. Como o disco do plano gratuito é apagado ao reiniciar, os exemplos voltam sozinhos. Nomes inventados; WhatsApp `19 9 0000-00NN` (não existem). Nenhuma mensagem é disparada. **Desligar (0) em uso real.**
  - Para mostrar o "Acompanhar protocolo": `LL-2026-000005` com os 4 dígitos `0014` (Indicação protocolada) ou `LL-2026-000001` com `0010` (Atendida).
- **Login do painel:** depois de 10 senhas erradas em 15 min, o IP fica bloqueado por 15 min (`server/src/http.js`). Antes, uma senha de 4 números podia ser descoberta testando todas.
- **Tela de sucesso no celular:** depois de enviar, a página rola até o cartão do protocolo (antes voltava ao topo e o protocolo ficava fora da tela).
- Teste automático: 32/32.

## Limão mais escuro e fundos novos (16/11/2026)
- Pedido do usuário: "escureça mais um pouco esse verde limão e dá uma repaginada no fundo da página, pois estão muito simples".
- **Limão:** `#C0F809` → `#A2CF0A` (um tom mais fechado). Vale para o destaque "Conte pra gente.", os números dos passos, o protocolo e o degradê do anel da foto/selo. Continua só sobre fundo azul-marinho (contraste alto).
- **Fundo da página** (antes um cinza-azulado liso `#F3F6FB`): agora `#EDF2F9` com três brilhos suaves nas cores da marca (ciano à esquerda, azul à direita, limão embaixo) e uma malha de pontos fina, fixa ao rolar. No modo escuro da demonstração os brilhos ficam mais discretos.
- **Topo (hero):** além do degradê azul, ganhou brilho limão no canto inferior, uma faixa diagonal de luz e uma **silhueta de cidade** no pé (desenho próprio, genérico, em SVG embutido).
- **Cartões:** borda de 1 px quase invisível para destacar do novo fundo.
- **Painel:** mesmo fundo; barra do topo com degradê e um filete limão embaixo.
- Conferido em 320, 390 e 1280 px (claro e escuro): sem rolagem lateral.
- Para voltar ao fundo liso, basta trocar o `background-image` do `body` (ou zerar as variáveis `--brilho-*` e `--pontos`).

## Indicação no padrão oficial (15/11/2026)
- Base: 6 Indicações protocoladas pelo gabinete em 2026 (.doc) e o prompt de redação enviado pelo usuário (`server/templates/prompt-indicacao.md`).
- **Layout** igual ao oficial: A4, Times New Roman 12, margens 5 cm em cima e 2,5 cm nos lados; cabeçalho com brasão e "Câmara Municipal de Americana / Estado de São Paulo"; brasão grande em marca-d'água; rodapé com endereço e site da Câmara. Brasão e marca-d'água foram extraídos dos próprios .doc oficiais (`server/templates/*.png`).
- **Texto**: "Autor: LUCAS LEONCINE" e a ementa "Indica …" recuados; "Senhor Presidente, / Senhores Vereadores,"; "Moradores entraram em contato com este gabinete para relatar sobre a necessidade de … Indicam-se, portanto, providências: seja a execução do serviço, notificação ou outra medida cabível."; mapa + foto lado a lado; fecho padrão "Assim, sendo procedente o pedido… É a Indicação."; "Plenário Dr. Antônio A. Lobo, em DD de mês de AAAA."; "VEREADOR / Lucas Leoncine" com espaço para assinatura à mão.
- **Nome do arquivo** igual ao do gabinete: `AAMMDD_Indica_<serviço>_<local>_no_bairro_<bairro>.docx`. Cada demanda fica em `dados/documentos/<ano>/<protocolo>/` (corrigido em 15/11: duas demandas no mesmo local e dia se sobrescreviam).
- **De onde vem o texto**: ajuste no painel > IA > texto automático.
  - Texto automático: serviço pela categoria + palavras do relato (`catalogo.js`; ex.: "vazamento" → DAE, "sarjetão", "boca de lobo"), local "na Rua X, próximo ao número N", "em cruzamento da…", "entre a… e a…". Conferido contra as 6 Indicações oficiais.
  - IA (opcional, `IA_PROVEDOR=anthropic` + `ANTHROPIC_API_KEY`): manda o prompt do gabinete + a foto; aproveita a ementa e o parágrafo do BLOCO 2 e, do BLOCO 1, setor competente e leitura da foto (mostrados no painel). Nome/WhatsApp/e-mail do munícipe não são enviados. Resposta fora do padrão ou que cite o munícipe é descartada. Falha da API não trava nada.
  - Sem número da casa: **[COMPLETAR LOCALIZAÇÃO EXATA]** grifado em amarelo no Word e aviso no painel.
- **Mapa**: OpenStreetMap com marcador (GPS do celular ou endereço via Nominatim). Sem internet, sai só a foto. Não foi possível testar com tiles reais neste ambiente (sem internet): testar quando o portal estiver no ar.
- **Painel**: bloco "Indicação — triagem" (assunto, nome do arquivo, setor sugerido, leitura da foto, origem do texto), edição de ementa + texto, botão "Redigir de novo com IA".
- **Arquivos binários** (`indicacao.docx`, `brasao-camara.png`, `marca-dagua-camara.png`) não ficam no Projeto: foram entregues no zip `templates-indicacao.zip` (pasta `server/templates/`).
- Pendências desta parte: a chave da API (se o gabinete quiser a IA); decidir se usa a assinatura digitalizada (`--assinatura`, só com autorização do vereador); conferir a lista de secretarias sugeridas em `catalogo.js`.

**Todas as etapas de desenvolvimento estão concluídas.** O que resta depende de informações ou decisões do gabinete (lista abaixo).

## Paleta oficial (13/11/2026, limão ajustado em 16/11/2026)
- Cores medidas nos posts do Instagram @lucasleoncine (artes "Descarte Irregular", "Emancipação de Americana", "Dom Carlos José") e no logo "Vereador Lucas Leoncine":
  - azul-marinho profundo `#012355` (fundo do topo) e azul institucional `#023475`;
  - azul de ação `#0F5398` (botões, links, foco);
  - ciano do logo `#23B7F2`;
  - verde-limão de realce `#A2CF0A` (era `#C0F809` até 16/11) — destaque do título, números dos passos, protocolo.
- O âmbar `#F5B700` saiu; a variável `--ambar` continua existindo e aponta para o limão, para não quebrar nada.
- O anel da foto e o selo do painel usam o degradê limão → ciano, igual à seta do logo.
- O limão só aparece sobre fundo azul-marinho (contraste alto). Sobre fundo branco os textos continuam em azul, para manter a leitura.
- Pequeno ajuste pendente: trocar `<meta name="theme-color" content="#0B1F3A">` por `#012355` em `public/index.html`, `public/acompanhar.html` e `painel/index.html` (cor da barra do navegador no celular).

## Busca de bairro (09/11/2026 — substitui a versão de 05/11)
- Pedido do usuário: **manter a lista "Selecione o bairro" como está** e ter também a opção de buscar digitando.
- O campo "Buscar bairro..." (lupa + botão de limpar) fica **acima** da lista; a lista continua visível e funcionando sozinha.
- Ao digitar (sem diferenciar maiúscula nem acento):
  - aparecem os resultados logo abaixo do campo, com o trecho destacado; toque, clique ou Enter escolhe;
  - a lista de baixo também passa a mostrar só os encontrados ("Selecione (4 encontrados)"), agrupados pela letra inicial; as letras sem resultado somem;
  - sem resultado: "Nenhum bairro encontrado para o termo pesquisado." e a opção "Usar 'texto' como outro bairro".
- Ao escolher ou limpar a busca, a lista volta completa. O bairro já escolhido nunca some da lista.
- O `<select id="bairro">` continua sendo o valor enviado: validação, envio e painel não mudaram. Se o script falhar, a lista normal continua funcionando.
- A lista agora vem agrupada por letra (A, B, C…) também sem busca.
- O pedido original falava em "acordeão": o portal não tem acordeão; o equivalente aqui são os grupos por letra da lista.
- Lista de bairros: 219 nomes da listagem por CEP do RuaCEP. **Não é lista oficial**: o gabinete deve conferir.

## Busca por CEP (09/11/2026)
- O campo agora se chama "Buscar por bairro ou CEP". Letras → busca de bairro como antes; números → modo CEP com máscara 00000-000.
- Com 8 dígitos consulta o ViaCEP (`https://viacep.com.br/ws/<cep>/json/`, sem chave, limite de 8 s). Código-base enviado pelo usuário, adaptado para o formulário.
- Trava de Americana-SP em dois pontos: faixa 13465-000 a 13479-999 (recusa sem consultar) e `localidade`/`uf` da resposta.
- Achando: escolhe o bairro na lista (nome igual sem acento, depois um contido no outro); se não houver, usa "Outro" com o nome vindo do CEP. Preenche a rua só se o campo estiver vazio ou ainda com o texto automático, e pede o número da casa. Mostra cartão com rua, bairro, cidade, DDD e mapa (Google Maps embutido + link).
- Mensagens: "Buscando endereço...", "CEP não encontrado.", "Este buscador atende apenas endereços da cidade de Americana-SP.", "Erro ao consultar o CEP. Verifique sua conexão." (todas oferecem buscar pelo nome do bairro).
- O servidor libera na política de segurança (CSP) `connect-src https://viacep.com.br` e `frame-src https://maps.google.com https://www.google.com`.
- **Demonstração publicada:** a página não pode acessar outros sites, então ao digitar um CEP ela explica que a consulta só funciona no portal publicado (`window.__CEP_DEMO`).
- Testado com respostas simuladas do ViaCEP (o serviço não era acessível do ambiente de desenvolvimento). Fazer um teste real com um CEP de Americana assim que o portal estiver no ar.
- O CEP não é gravado na demanda (só bairro e rua). Se o gabinete quiser o CEP no painel e na Indicação, é preciso acrescentar o campo no envio e no banco.

## Ajustes para celular (09/11/2026)
- Auditoria automática em 320, 375, 425 e 768 px: rolagem lateral, alvos de toque abaixo de 44 px e fontes abaixo de 12 px.
- **Painel:** a página toda rolava para o lado em todas as larguras porque o filtro "Bairro" (um `<select>`) crescia até o nome mais longo. Corrigido com `min-width: 0; max-width: 100%` nos filtros e colunas `minmax(min(150px, 100%), 1fr)`. Abaixo de 600 px o relatório vira cartões (rótulos vêm de `data-label` em `painel.js`) e os números ficam 2 por linha.
- **Formulário:** até 425 px os botões de categoria mostram ícone em cima e texto embaixo (antes cortavam "acessibilidade" e "sinalização"); botão "Usar minha localização" com 44 px.
- **Demonstração:** abas com rótulo curto no celular ("Painel"), folha A4 da Indicação reduzida para caber na tela (botão "Ver em tamanho real"), alvos de toque de 44 px.
- Rede de segurança em todas as páginas: `overflow-x: clip` em `html, body` e mídia com `max-width: 100%; height: auto`.

## Decisões técnicas
- **Servidor sem dependências npm:** Node ≥ 22.5 nativo (`node:sqlite`, `FormData` nativo para upload). O npm estava bloqueado no ambiente de desenvolvimento, e isso também simplifica a instalação na Câmara.
- **Documento:** python-docx preenche marcadores `{chave}` em qualquer `.docx`, preservando a formatação; o PDF sai pelo LibreOffice.
- **Protocolo:** `LL-AAAA-NNNNNN`, sequencial por ano, gerado em transação junto com a gravação, sem buracos.
- **Automações:** fila em banco com reenvio (1 min a 24 h, 8 tentativas). Tipos: documento, gabinete, whatsapp, email, email_gabinete.
- **Painel:** login individual com perfis e 2FA (desde a fase 1 da plataforma, 14/12/2026; antes era HTTP Basic), gráficos em HTML/CSS puro (sem CDN).
- **Identidade visual:**
  - cores (do Instagram): marinho `#012355`/`#023475`, azul `#0F5398`, ciano `#23B7F2`, limão `#A2CF0A`;
  - fundo da página com brilhos da marca + malha de pontos; silhueta de cidade no topo (16/11/2026);
  - fontes: Sora e Instrument Sans.
- **Identificação:** topo "Gabinete Lucas Leoncine", foto do vereador (`public/assets/vereador.jpg`) e bandeira de Americana no rodapé (`public/assets/bandeira-americana.png`). As imagens ficam no zip do projeto (o Projeto não guarda imagens).

## Pendências com o usuário (bloqueiam a publicação)
- [x] **Modelo oficial de Indicação**: aplicado a partir das Indicações protocoladas (15/11/2026).
- [ ] **IA da Indicação** (opcional): chave `ANTHROPIC_API_KEY` no `.env` e `IA_PROVEDOR=anthropic`.
- [x] **Foto do vereador** recebida e aplicada (04/11/2026).
- [x] **Bandeira de Americana** no rodapé (04/11/2026).
- [~] **Lista de bairros**: 219 nomes (RuaCEP) com busca; conferir com a lista oficial da Prefeitura.
- [ ] **Sistema do gabinete**: se for planilha, instalar `scripts/apps-script-gabinete.gs`.
- [ ] **Provedor de WhatsApp**: meta, zapi ou evolution; preencher o `.env`.
- [ ] **Domínio e servidor** para publicar (Docker + Caddy prontos).
- [x] **Paleta**: aplicada a partir do Instagram (13/11/2026); limão escurecido a pedido (16/11/2026).

## Possíveis próximos passos (se o gabinete quiser)
- Mapa de calor das demandas por coordenada no painel.
- Envio da Indicação direto para o sistema legislativo da Câmara, se houver API.


### 15/12/2026 — Stories "Indicação atendida" e "Solicitação atendida"
Dois modelos novos em Posts (story 9:16, também em feed) a partir das artes enviadas pelo gabinete: foto cheia (ou duas fotos na solicitação),
carimbo verde/marinho, rua/bairro/serviço em caixas brancas, marca "Vereador Lucas Leoncine" com seta e, na solicitação, o selo "Vereador presente"
(foto do site por padrão; pode trocar ou tirar). Tudo arrastável. "Criar arte" na demanda resolvida pergunta o modelo; no automático usa
Indicação atendida quando a demanda está ligada a uma Indicação. Pendente conhecido: teste da fase 6 ("esperando resposta há 20 dias") falha
por depender da data, já falhava antes desta mudança.

### 15/12/2026 — Modelos de feed do Instagram do gabinete
"Emenda entregue" (foto + faixas azul/amarela + "Siga nas redes @perfil"), "Data comemorativa" (fundo, faixa verde da data, título com
palavra em amarelo, imagem em destaque opcional, faixa marinho com a marca), "Projeto de lei (com foto)" (título grande, número, texto com
destaques sublinhados, coautor opcional) e "Notícia" (foto, manchete em caixa azul, rodapé vermelho). Lista vazia com filtro agora avisa
"Nenhuma arte com esses filtros" e a demonstração tem exemplos dos modelos novos.
