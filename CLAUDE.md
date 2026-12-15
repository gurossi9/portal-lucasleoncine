# Plataforma do Gabinete — Vereador Lucas Leoncine (Americana/SP)

Portal de Demandas (formulário do cidadão + acompanhamento + painel) sendo ampliado, por fases, para a gestão
completa do mandato de **um** gabinete. Spec do usuário: "prompt-plataforma-gabinete.md" (14/12/2026).
Situação detalhada e histórico: `docs/STATUS.md`. Tudo em **português do Brasil** (código, textos, commits).

## Regras do usuário (não negociáveis)
- **Não mudar a identidade visual**: paleta, fontes (Sora + Instrument Sans), nome, logo e estilo atuais
  (tokens no topo de `public/styles.css` e `painel/painel.css`). O redesign pendente de 11/12/2026 **não** faz parte.
- **Não quebrar o que funciona**: formulário, protocolo `LL-AAAA-NNNNNN`, links de acompanhamento já enviados,
  links antigos do painel `/painel/#LL-…`, geração da Indicação.
- **Banco só muda por migração** que preserva dados (`server/migracoes/NNN_nome.js`). Nunca editar migração publicada.
- **Stack fixa**: Node 22 (`node:sqlite`), SQLite, Python + LibreOffice para documentos, Docker. **Sem npm packages**;
  bibliotecas de front só "vendorizadas" em arquivo único (`painel/vendor/`, com licença em `LEIA-ME.md`).
- **Hospedagem**: Render gratuito por enquanto; não mudar sem aprovação.
- **Segredos só em variáveis de ambiente**, nunca no código nem no front-end.
- **Permissões checadas no servidor em toda rota**; auditoria de dados pessoais; LGPD.
- **Dados de demonstração nunca se misturam com reais** (coluna `demo`; `DADOS_DEMONSTRACAO` é ignorado se houver dado real).
- **Eleições desligado por padrão** (`MODULO_ELEICOES`). Posts só informativos, sem promoção pessoal.
- **Por fase**: rodar testes, relatar (feito / como testar / pendente), atualizar este arquivo e `docs/STATUS.md`.
- **Nada vai para o `main` sem autorização explícita.** Trabalho no branch `plataforma-gestao`.

## Fases
1. ✅ Base: migrações, login individual com perfis, 2FA do Titular, auditoria, menu lateral, busca global.
2. ✅ Demandas e munícipes (etapas: Recebido → Em análise → Encaminhado → Aguardando resposta → Resolvido / Não atendido;
   acompanhamento público mostra 4: Recebido / Em análise / Encaminhado ao órgão / Concluído).
   `etapa` é a fonte da verdade; `status` antigo fica sincronizado (ver `ETAPAS` em `catalogo.js`).
3. ✅ Público: assunto no formulário, acompanhamento com 4 etapas, `/agenda.html` (pedidos AG-AAAA-NNNNNN,
   `pedidos-agenda.js`, `rotas/agenda.js`), Dados do mandato com QR Codes e modelos de mensagem (`rotas/mandato.js`).
4. ✅ Documentos (`documentos/documentos.js`, `rotas/documentos.js`, migração 006): Indicação, Requerimento, Moção, PL, Ofício;
   rascunho → revisão → pronto (exige `revisado: true`) → protocolado (trava texto); numeração `doc_<tipo>` por ano dada
   ao ficar pronto, com ajuste manual; IA em `ia/provedor.js` (`IA_PROVEDOR` anthropic|openai|simulado|desligado, sem IA
   sai `rascunhoModelo`); Word/PDF via `preencher_indicacao.py` (`remover_vazios`) e `templates/documento.docx`;
   modelos/textos por tipo em Dados do mandato (`dados/modelos/<tipo>.docx`, config `documentos_textos`).
5. ✅ Agenda (`compromissos.js`, `integracoes/google-agenda.js`, `painel/modulos/agenda-calendario.js`, migração 007):
   calendário mês/semana/lista com prazos de demandas, arrastar, pedido → compromisso (`doPedido`); Google Agenda por
   pessoa (OAuth `calendar.events`, refresh cifrado com `cifrar`, janela −30/+183 dias, `google_sinc_em` NULL = mudança
   local pendente; URLs do Google configuráveis por env para teste com servidor falso em `testes/fase5.test.js`).
6. ✅ Painel/início (`inicio.js`, `rotas/inicio.js`, topo de `painel/modulos/painel.js`): saudação, resumo do dia (IA ou
   automático, cache diário em `configuracoes.resumo_dia`, Atualizar ≥ 60 s; para a IA só números/tipo/bairro/atraso,
   nunca título, nome ou endereço), indicadores, contadores com atalhos `#/demandas/<situacao>`, feed por permissão,
   card Na Câmara provisório (proposições do gabinete; situação real na fase 9).
7. ✅ Mapa/Lideranças (migração 008; `mapa/mapa.js`, `mapa/geocodificador.js`, `liderancas.js`, `rotas/mapa.js`; front
   `modulos/mapa.js` + `modulos/liderancas.js` em `#/mapa/liderancas`): Leaflet + Leaflet.heat vendorizados e carregados sob demanda;
   contorno IBGE em `server/dados-base/`; bairros pré-carregados de `public/config.js` (`garantirBairros`), polígonos por importação
   de GeoJSON WGS84; geocodificação só do endereço, com cache e 1 pedido/s (`MAPA_GEOCODER_INTERVALO_MS` só para teste); nunca
   sobrescreve ponto com `geo_origem` formulario/manual. Quem a liderança trouxe = `municipes.indicado_por_lideranca_id`.
8. ✅ Planner (migração 009; `planner/planner.js`, `planner/modelos.js`, `rotas/planner.js`, `scripts/planner_docx.py`; front
   `modulos/planner.js`): blocos JSON `{id,tipo,texto|linhas,feito,demanda}`; citação no texto `@[rótulo](municipe|demanda|documento:id)`;
   `sincronizar` recalcula `planner_vinculos`/`planner_datas` a cada gravação; datas entram em `compromissos.eventos` (categoria planner);
   edição com `versao` (409); checklist → demanda via `Painel.novaDemanda({aoCriar})` + `POST …/blocos/:bloco/demanda`;
   `anonimizarMunicipe` chamado por `municipes.anonimizar`.
9. ✅ Na Câmara (migração 010; `camara/camara.js`, `camara/fonte-siscam.js`, `rotas/camara.js`; front `modulos/camara.js`):
   fonte = SISCAM da Câmara de Americana (americana.siscam.com.br, vereador 3691; sem API: CSV oficial de "pesquisa por autor"
   `Documentos/Exportar?tipo=2&id=74…` + HTML do perfil e das sessões). Interface FonteDadosCamara; `CAMARA_FONTE=manual` = só CSV.
   Importação diária (`iniciarAgendador`) + `POST /api/painel/camara/atualizar` (202, segundo plano); `categoria(texto)` mapeia a
   situação; mudanças → `proposicoes_camara_historico` + avisos + feed. Testes com SISCAM falso (`CAMARA_SISCAM_URL`);
   o `npm run teste` usa `CAMARA_FONTE=manual` (não acessa a internet).
10. ✅ Emendas e Prestação de contas (migração 011; `emendas.js`, `prestacao.js`, `rotas/emendas.js`; front `modulos/prestacao.js`
   com abas `#/prestacao` e `#/prestacao/emendas[/id]`; público `public/prestacao.html` + `prestacao.js`): valores em centavos
   (indicado ≥ empenhado ≥ pago), `emendas_historico` a cada status, `entregue_em` só quando entregue; emendas no mapa (camada e por
   bairro, permissão `emendas`) e no geocodificador. Prestação: períodos 30d/90d/ano/mandato (`MANDATO_INICIO`)/livre em datas de SP;
   `demo = 1` só conta no modo demonstração. Página pública só com `prestacao_publica.ativa` (PUT `/api/painel/prestacao/publicacao`),
   cache 10 min, bairro com < 3 demandas vira "1 a 2", homenagens (moção/título…) fora dos destaques; PDF/Word pelo `planner_docx.py`
   com a mesma regra pública. `/api/municipio.geojson` é público (IBGE). `Painel.brl` formata reais.
11. ✅ Assistente (migração 012; `assistente/{assistente,ferramentas,acoes,arquivos,sem-ia}.js`, `rotas/assistente.js`; front
   `modulos/assistente.js`): IA com ferramentas (`ia/provedor.js` `conversar`, formato interno usuario/assistente{chamadas}/ferramenta);
   cada ferramenta tem `perm` e é rechecada; para a IA só dados mascarados (`mascarar`). Sem IA → `sem-ia.js` (palavras-chave).
   Arquivo lido localmente (`pdftotext`, poppler-utils no Dockerfile; planilha por `planilha.js`), nunca vai para a IA. Ações
   (`acoes_assistente`: proposta → executada → desfeita/descartada) só com Confirmar; desfazer só o que ninguém mexeu.
   Conversa é do dono (404 para outros); `ASSISTENTE_RETENCAO_DIAS`, `ASSISTENTE_LIMITE_HORA`. `Painel.perguntarAssistente(texto)`.
12. ✅ Posts e stories (migração 013; `posts.js`, `rotas/posts.js`; front `modulos/posts-modelos.js` = desenho em canvas dos 8 modelos,
   vídeo por MediaRecorder e zip próprio; `modulos/posts.js` = lista/editor): projeto da arte em `posts.dados` JSON
   `{campos, imagens:{slot:{src}}, elementos:{nome:{dx,dy,s}}, slides:[…]}`; `sanitizar` só aceita `src` do painel (`SRC_OK`);
   `alertas()` avisa promoção pessoal/campanha; legenda IA mascarada (aniversário nunca vai à IA); `doAniversario` (primeiro nome sem
   tratamento, WhatsApp via `CanalMensagem`); `daDemanda` só resolvida, sem dado pessoal; WebM→MP4 opcional por `ffmpeg` (não está no Docker).
   Stories no padrão do gabinete: `indicacao_atendida` e `solicitacao_atendida` (campos rua/bairro/serviço, carimbo, marca com seta,
   selo "Vereador presente" opcional com `/assets/vereador.jpg`); "Criar arte" da demanda escolhe sozinho (Indicação ligada → indicação).
   Feed no padrão do Instagram do gabinete: `emenda_entregue`, `data_comemorativa`, `projeto_foto`, `noticia` (texto aceita **negrito** e
   *destaque*, desenhado por `textoRico`; slots extras `icone`, `destaque`, `vereador`).
13. ✅ Eleições/suporte/canal (migração 014; `suporte.js`, `rotas/suporte.js` (também `/api/painel/eleicoes`); front `modulos/suporte.js`,
   `modulos/eleicoes.js`, link `#menu-suporte` no rodapé): Eleições só estrutura, `pode` nega tudo com `MODULO_ELEICOES` desligado;
   chamados de suporte (dono vê os seus, `suporte editar` vê todos e responde; avisos; e-mail opcional `SUPORTE_EMAIL`);
   **todo link de WhatsApp sai de `CanalMensagem`** (`preparar`, `conversa`; `CANAL_MENSAGEM=oficial` reservado) — testado em `fase13.test.js`.
Todas as 13 fases estão no `main` (publicado no Render em 14/12/2026, com autorização do usuário).

## Arquitetura (servidor `server/src/`)
- `db.js` abre o banco → `esquema-base.js` (esquema original congelado) → `migracoes.js` (aplica `server/migracoes/`).
- `rotas/registro.js`: `publica(...)` e `painel(metodo, caminho, ["modulo","acao"] | "logado", fn)`.
  Rota do painel sem permissão declarada **derruba o servidor na partida**. `ROTAS_PAINEL` é testado em
  `testes/permissoes.test.js` (todo perfil sem permissão leva 403; sem sessão, 401).
- `index.js`: CSRF por Origin em `/api/*`; `/api/painel/*` exige sessão (cookie `sessao`, HttpOnly, SameSite=Lax)
  e conta sem pendências (troca de senha / 2FA do Titular).
- `auth.js` (scrypt, sessões com hash, 2FA cifrado AES-GCM com `SEGREDO_APP`), `totp.js` (RFC 6238, sem dependências),
  `usuarios.js` (regras: só Titular mexe em Titular; ninguém se desativa; sempre 1 Titular ativo),
  `permissoes-padrao.js` (MODULOS, PERFIS, matriz padrão), `permissoes.js`, `auditoria.js`, `numeracao.js`
  (`proximoNumero(tipo, ano)` atômico; protocolo usa tipo `protocolo`), `modo.js` (modo demonstração seguro), `busca.js`.
- Fase 2: `municipes.js`, `importacao.js` + `planilha.js` (xlsx/csv próprios), `telefone.js`, `avisos.js`,
  `canal-mensagem.js` (interface CanalMensagem; hoje só wa.me), `modelos-mensagem.js`, `configuracoes.js`;
  rotas em `rotas/municipes.js` e `rotas/cadastros.js` (tipos, órgãos, avisos). Erro 409 de munícipe leva `existente`.
- Perfis: `titular` (tudo, sempre), `chefe`, `assessor`, `recepcao`. Ações: ver, criar, editar, excluir, exportar.

## Front do painel (`painel/`)
- `index.html` só tem a casca; **CSP `script-src 'self'`: nada de script inline.**
- `nucleo.js` → `window.Painel` (api, post, toast, dialogo, pode, rotas `#/modulo/params`, menu, busca global).
- Cada módulo em `painel/modulos/<id>.js` registra `Painel.modulos[id] = { render(container, ctx) → limpeza? }`.
  Módulo sem arquivo aparece com "em breve" (`em-breve.js`). Mostrar/ocultar botões com `Painel.pode(modulo, acao)`,
  mas a proteção real é no servidor.
- Núcleo também tem `Painel.enviar` (multipart), `Painel.catalogo(forcar)`, `Painel.novaDemanda(opcoes)`, avisos (sino).
  No `Painel.dialogo`, botão `type="button"` fecha o diálogo, exceto com `data-fica`.

## Comandos (em `server/`)
- `npm start` · `npm run teste` (ponta a ponta, precisa python3 + python-docx; LibreOffice opcional)
- `npm run teste:unidade` (node:test em `testes/*.test.js`) · `npm run teste:ia`
- `npm run limpar-demonstracao -- --confirmar` (apaga só dados `demo = 1`; exige `DADOS_DEMONSTRACAO` desligado)

## Render (produção de demonstração)
Serviço `portal-lucasleoncine` (srv-dbtfu7gae00c73damvr0), plano gratuito, disco apagado a cada reinício.
`DADOS_DEMONSTRACAO=1` → Titular com login do `PAINEL_USUARIO` (no Render: `vereador`, nome "Lucas") / senha do `PAINEL_SENHA`;
equipe de exemplo com a mesma senha: `chefe` (Gabriel), `assessor` (Bruno), `assessor2` (Junior), `recepcao` (Helo, estagiária,
perfil Recepção); 2FA do Titular dispensado só nesse modo.
