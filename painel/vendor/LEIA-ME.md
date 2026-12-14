# Bibliotecas de terceiros (copiadas, sem npm)

| Arquivo | Origem | Versão | Licença | Para quê |
|---|---|---|---|---|
| `qrcode.js` | [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (`dist/qrcode.js`) | 2.0.4 | MIT | QR Code para ativar o 2FA (e, na fase 3, o QR do formulário) |

Para atualizar: `npm pack qrcode-generator@<versão>`, extrair e copiar `package/dist/qrcode.js` para cá.
| `leaflet.js`, `leaflet.css` | [Leaflet](https://leafletjs.com) (`dist/`) | 1.9.4 | BSD-2-Clause | Mapa do mandato (fase 7). Carregado só ao abrir o Mapa. As imagens de marcador/camadas do pacote não são usadas (pontos são círculos). |
| `leaflet-heat.js` | [Leaflet.heat](https://github.com/Leaflet/Leaflet.heat) (`dist/`) | 0.2.0 | BSD-2-Clause | Camada "mapa de calor" das demandas (fase 7) |

Para atualizar o Leaflet: `npm pack leaflet@<versão>`, extrair e copiar `package/dist/leaflet.js` e `leaflet.css` (sem o `.map`).
Para o Leaflet.heat: `npm pack leaflet.heat@<versão>` e copiar `package/dist/leaflet-heat.js`.

Dados de mapa (não são bibliotecas): contorno do município em `server/dados-base/americana-ibge.geojson`
(IBGE — Malha Municipal, dado público, obtido via github.com/tbrugz/geodata-br); mapa de fundo: OpenStreetMap
(© colaboradores do OpenStreetMap, ODbL), carregado pelo navegador; troque com `MAPA_PAINEL_TILES_URL`.
