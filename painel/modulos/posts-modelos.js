/* Fase 12: desenho das artes (canvas), sem bibliotecas.
 * window.PostsArte.desenhar(ctx, opcoes) desenha um dos 8 modelos no formato pedido e devolve as "caixas" dos elementos
 * que podem ser arrastados (foto, antes, depois, texto, logo). t (0 → 1) é o andamento da animação do story; 1 = arte parada.
 * Também: gravar(canvas, quadro, ms) → vídeo (MP4 quando o navegador grava; senão WebM) e zip(arquivos) → carrossel em .zip.
 * Cores e fontes são as do painel (tokens de painel.css): marinho, azul, ciano, lima; Sora e Instrument Sans. */
(function () {
  "use strict";
  const COR = { amarelo: "#FFD21F", azulVivo: "#1F5FD6", verde: "#3FBE3B", verde2: "#2E9E2C", marinho: "#012355", marinho2: "#023475", azul: "#0F5398", ciano: "#23B7F2", lima: "#A2CF0A", branco: "#FFFFFF", suave: "rgba(255,255,255,.80)", fraco: "rgba(255,255,255,.55)" };
  const FT = '"Sora", system-ui, sans-serif';
  const FX = '"Instrument Sans", system-ui, sans-serif';
  const TAMANHOS = { feed: [1080, 1350], story: [1080, 1920], carrossel: [1080, 1350] };
  const SELO = new Path2D("M3 9.5 12 4l9 5.5M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20.5h18");
  const ROTULO = { acao: "Ação do gabinete", agenda: "Agenda do dia", projeto: "Projeto", recado: "Recado", numero: "Em números",
    evento: "Evento", aniversario: "", antes_depois: "Antes e depois", indicacao_atendida: "Indicação atendida", solicitacao_atendida: "Solicitação atendida",
    emenda_entregue: "Emenda entregue", data_comemorativa: "Data comemorativa", projeto_foto: "Projeto de lei", noticia: "Notícia" };

  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const ease = (x) => 1 - Math.pow(1 - clamp(x, 0, 1), 3);
  const fase = (t, ini, dur) => ease((t - ini) / dur);

  async function carregarFontes() {
    if (!document.fonts?.load) return;
    await Promise.all(["800 80px Sora", "700 80px Sora", "600 40px Sora", 'italic 400 40px "Instrument Sans"', 'italic 700 40px "Instrument Sans"', '400 40px "Instrument Sans"', '600 40px "Instrument Sans"']
      .map((f) => document.fonts.load(f).catch(() => null)));
  }

  /* ------------------------------ primitivas ------------------------------ */
  function fundo(ctx, W, H, variante) {
    const g = ctx.createLinearGradient(0, 0, W * 0.35, H);
    g.addColorStop(0, COR.marinho); g.addColorStop(1, variante === "festa" ? COR.azul : COR.marinho2);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    const brilho = (x, y, r, cor) => { const b = ctx.createRadialGradient(x, y, 0, x, y, r); b.addColorStop(0, cor); b.addColorStop(1, "rgba(0,0,0,0)"); ctx.fillStyle = b; ctx.fillRect(0, 0, W, H); };
    brilho(W * 1.05, H * 0.02, W * 0.85, "rgba(35,183,242,.32)");
    brilho(-W * 0.1, H * 1.02, W * 0.9, "rgba(162,207,10,.20)");
    ctx.fillStyle = "rgba(255,255,255,.055)";
    for (let y = 18; y < H; y += 36) for (let x = 18; x < W; x += 36) { ctx.beginPath(); ctx.arc(x, y, 1.6, 0, Math.PI * 2); ctx.fill(); }
    ctx.fillStyle = COR.lima; ctx.fillRect(0, 0, W, 10);
  }

  function fonte(ctx, peso, tam, fam) { ctx.font = `${peso} ${Math.round(tam)}px ${fam}`; }

  /** Quebra o texto em linhas que cabem em maxW (respeita \n). */
  function quebrar(ctx, texto, maxW) {
    const linhas = [];
    for (const par of String(texto || "").split(/\n/)) {
      const palavras = par.split(/\s+/).filter(Boolean);
      if (!palavras.length) { linhas.push(""); continue; }
      let atual = "";
      for (const p of palavras) {
        const t = atual ? atual + " " + p : p;
        if (ctx.measureText(t).width <= maxW || !atual) atual = t; else { linhas.push(atual); atual = p; }
      }
      linhas.push(atual);
    }
    return linhas;
  }
  /** Escreve um parágrafo; corta com "…" depois de maxLinhas. Devolve a altura usada. */
  function paragrafo(ctx, texto, x, y, maxW, { tam = 36, peso = 400, fam = FX, cor = COR.suave, lh = 1.32, maxLinhas = 6 } = {}) {
    if (!texto) return 0;
    fonte(ctx, peso, tam, fam); ctx.fillStyle = cor; ctx.textBaseline = "top";
    let linhas = quebrar(ctx, texto, maxW);
    if (linhas.length > maxLinhas) { linhas = linhas.slice(0, maxLinhas); linhas[maxLinhas - 1] = linhas[maxLinhas - 1].replace(/\s*\S*$/, "") + "…"; }
    linhas.forEach((l, i) => ctx.fillText(l, x, y + i * tam * lh));
    return linhas.length * tam * lh;
  }
  /** Título que diminui até caber em maxLinhas. */
  function titulo(ctx, texto, x, y, maxW, { max = 72, min = 40, maxLinhas = 3, cor = COR.branco, peso = 700, fam = FT } = {}) {
    if (!texto) return 0;
    let tam = max;
    for (; tam > min; tam -= 2) { fonte(ctx, peso, tam, fam); if (quebrar(ctx, texto, maxW).length <= maxLinhas) break; }
    return paragrafo(ctx, texto, x, y, maxW, { tam, peso, fam, cor, lh: 1.12, maxLinhas });
  }
  function etiqueta(ctx, texto, x, y, { fundo: f = COR.lima, cor = COR.marinho, tam = 28 } = {}) {
    if (!texto) return 0;
    fonte(ctx, 700, tam, FT);
    if ("letterSpacing" in ctx) ctx.letterSpacing = "2px";
    const t = texto.toUpperCase(); const w = ctx.measureText(t).width + tam * 1.6; const h = tam * 1.9;
    ctx.fillStyle = f; ctx.beginPath(); ctx.roundRect(x, y, w, h, h / 2); ctx.fill();
    ctx.fillStyle = cor; ctx.textBaseline = "middle"; ctx.fillText(t, x + tam * 0.8, y + h / 2 + 1);
    if ("letterSpacing" in ctx) ctx.letterSpacing = "0px";
    return h;
  }
  function selo(ctx, cx, cy, r) {
    const g = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r); g.addColorStop(0, COR.lima); g.addColorStop(1, COR.ciano);
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
    ctx.save(); const k = (r * 2 * 0.58) / 24; ctx.translate(cx - 12 * k, cy - 12 * k); ctx.scale(k, k);
    ctx.strokeStyle = "#fff"; ctx.lineWidth = 1.9; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.stroke(SELO); ctx.restore();
  }
  /** Foto recortada (cobre a área), com cantos arredondados; zoom > 1 = aproximação (animação). */
  function foto(ctx, img, x, y, w, h, { raio = 28, zoom = 1, circulo = false, editor = false, rotulo = "Foto" } = {}) {
    ctx.save(); ctx.beginPath();
    if (circulo) ctx.arc(x + w / 2, y + h / 2, Math.min(w, h) / 2, 0, Math.PI * 2); else ctx.roundRect(x, y, w, h, raio);
    ctx.clip();
    if (img && img.naturalWidth) {
      const k = Math.max(w / img.naturalWidth, h / img.naturalHeight) * zoom;
      const iw = img.naturalWidth * k, ih = img.naturalHeight * k;
      ctx.drawImage(img, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih);
    } else {
      const g = ctx.createLinearGradient(x, y, x + w, y + h); g.addColorStop(0, "rgba(255,255,255,.10)"); g.addColorStop(1, "rgba(35,183,242,.12)");
      ctx.fillStyle = g; ctx.fillRect(x, y, w, h);
      ctx.globalAlpha = 0.35; selo(ctx, x + w / 2, y + h / 2 - (editor ? 24 : 0), Math.min(w, h) * 0.12); ctx.globalAlpha = 1;
      if (editor) { fonte(ctx, 600, 30, FX); ctx.fillStyle = COR.suave; ctx.textAlign = "center"; ctx.textBaseline = "top"; ctx.fillText(`${rotulo}: escolha ao lado`, x + w / 2, y + h / 2 + Math.min(w, h) * 0.12); ctx.textAlign = "left"; }
    }
    ctx.restore();
  }
  function marcador(ctx, x, y, cor) { // ícone de lugar/data: bolinha com anel
    ctx.fillStyle = cor; ctx.beginPath(); ctx.arc(x, y, 9, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = cor; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x, y, 16, 0, Math.PI * 2); ctx.stroke();
  }

  /** Elemento arrastável: aplica deslocamento/escala salvos (A.els[nome]), animação e registra a caixa para o arraste. */
  function elemento(A, nome, base, anim, desenho) {
    const ctx = A.ctx; const o = (A.els && A.els[nome]) || {};
    const s = clamp(Number(o.s) || 1, 0.4, 2.5); const x = base.x + (Number(o.dx) || 0); const y = base.y + (Number(o.dy) || 0);
    const k = anim ? fase(A.t, anim[0], anim[1]) : 1;
    ctx.save(); ctx.globalAlpha = k; ctx.translate(x, y + (1 - k) * 70); ctx.scale(s, s);
    const caixa = desenho(base.w, base.h) || { w: base.w, h: base.h };
    ctx.restore();
    A.caixas[nome] = [x, y, caixa.w * s, caixa.h * s];
  }

  function logo(A, base, anim) {
    elemento(A, "logo", base, anim, () => {
      const { ctx, gab } = A;
      selo(ctx, 44, 44, 44);
      const l1 = `Gabinete do ${gab.cargo || "Vereador"} ${gab.nome || ""}`.trim();
      const l2 = gab.instagram ? "@" + String(gab.instagram).replace(/^.*instagram\.com\//i, "").replace(/[@/]/g, "") : (gab.camara || "");
      fonte(ctx, 600, 30, FT); ctx.fillStyle = COR.branco; ctx.textBaseline = "top"; ctx.fillText(l1, 108, l2 ? 12 : 28);
      const w1 = ctx.measureText(l1).width;
      fonte(ctx, 400, 26, FX); ctx.fillStyle = COR.fraco; if (l2) ctx.fillText(l2, 108, 52);
      return { w: 108 + Math.max(w1, ctx.measureText(l2).width), h: 88 };
    });
  }
  function numeracao(A) { // "2/5" do carrossel
    if (!A.total || A.total < 2) return;
    const { ctx, W } = A; const t = `${A.indice + 1}/${A.total}`;
    fonte(ctx, 700, 30, FT); const w = ctx.measureText(t).width + 40;
    ctx.fillStyle = "rgba(255,255,255,.14)"; ctx.beginPath(); ctx.roundRect(W - 60 - w, 48, w, 56, 28); ctx.fill();
    ctx.fillStyle = COR.branco; ctx.textBaseline = "middle"; ctx.fillText(t, W - 60 - w + 20, 77);
    if (A.indice === 0) { fonte(ctx, 600, 26, FX); ctx.fillStyle = COR.fraco; ctx.textAlign = "right"; ctx.textBaseline = "alphabetic"; ctx.fillText("Arraste para o lado →", W - 60, A.H - 64); ctx.textAlign = "left"; }
  }

  /** Bloco de texto padrão (etiqueta + título + parágrafo + linhas extras). */
  function blocoTexto(A, base, anim, { rotulo, tit, texto, extras = [], maxTit = 72, linhasTexto = 4 }) {
    elemento(A, "texto", base, anim, (w) => {
      const { ctx } = A; let y = 0;
      if (rotulo) y += etiqueta(ctx, rotulo, 0, 0) + 30;
      y += titulo(ctx, tit, 0, y, w, { max: maxTit, maxLinhas: 3 }) + 22;
      if (texto) y += paragrafo(ctx, texto, 0, y, w, { maxLinhas: linhasTexto }) + 18;
      for (const e of extras.filter((x) => x && x.texto)) {
        marcador(ctx, 18, y + 24, e.cor || COR.lima);
        y += paragrafo(ctx, e.texto, 52, y + 4, w - 52, { tam: 32, peso: 600, cor: COR.branco, maxLinhas: 2 }) + 16;
      }
      return { w, h: Math.max(y, 80) };
    });
  }

  /* ------------------------------ os 8 modelos ------------------------------ */
  const story = (A) => A.H > 1500;
  const MODELOS = {
    acao(A) {
      const c = A.c; const hf = story(A) ? 980 : 590;
      elemento(A, "foto", { x: 60, y: 60, w: 960, h: hf }, [0, 0.16], (w, h) => { foto(A.ctx, A.img.foto, 0, 0, w, h, { zoom: 1.08 - 0.08 * fase(A.t, 0, 1), editor: A.editor }); });
      blocoTexto(A, { x: 60, y: 60 + hf + 48, w: 960, h: 360 }, [0.1, 0.18], { rotulo: ROTULO.acao, tit: c.titulo, texto: c.texto,
        extras: [{ texto: [c.local, c.data].filter(Boolean).join(" · ") }] });
      logo(A, { x: 60, y: A.H - 150, w: 700, h: 88 }, [0.3, 0.15]);
    },
    agenda(A) {
      const c = A.c;
      elemento(A, "texto", { x: 60, y: story(A) ? 200 : 110, w: 960, h: 900 }, [0.05, 0.2], (w) => {
        const { ctx } = A; let y = etiqueta(ctx, ROTULO.agenda, 0, 0) + 34;
        if (c.data) y += titulo(ctx, c.data, 0, y, w, { max: 76, maxLinhas: 2, cor: COR.lima }) + 10;
        if (c.titulo) y += titulo(ctx, c.titulo, 0, y, w, { max: 48, min: 34, maxLinhas: 2 }) + 28;
        const itens = String(c.itens || "").split(/\n/).map((l) => l.trim()).filter(Boolean).slice(0, story(A) ? 10 : 7);
        itens.forEach((linha, i) => {
          const k = A.t >= 1 ? 1 : fase(A.t, 0.15 + i * 0.05, 0.12);
          ctx.save(); ctx.globalAlpha *= k; ctx.translate((1 - k) * 60, 0);
          const m = linha.match(/^(\d{1,2}\s*(?:h|:)\s*\d{0,2}(?:min)?)\s*[-–—:]?\s*(.*)$/i);
          ctx.fillStyle = "rgba(255,255,255,.08)"; ctx.beginPath(); ctx.roundRect(0, y, w, 92, 20); ctx.fill();
          let x = 28;
          if (m) { fonte(ctx, 700, 34, FT); ctx.fillStyle = COR.lima; ctx.textBaseline = "middle"; ctx.fillText(m[1].replace(/\s+/g, ""), x, y + 46); x += 150; }
          fonte(ctx, 600, 32, FX); ctx.fillStyle = COR.branco; ctx.textBaseline = "middle";
          let t = m ? m[2] : linha; while (ctx.measureText(t).width > w - x - 24 && t.length > 4) t = t.slice(0, -2);
          ctx.fillText(t !== (m ? m[2] : linha) ? t + "…" : t, x, y + 46);
          ctx.restore(); y += 108;
        });
        return { w, h: y };
      });
      logo(A, { x: 60, y: A.H - 150, w: 700, h: 88 }, [0.3, 0.15]);
    },
    projeto(A) {
      const c = A.c; const temFoto = !!A.img.foto; const hf = story(A) ? 760 : 470; let y0 = story(A) ? 160 : 110;
      if (temFoto) { elemento(A, "foto", { x: 60, y: 60, w: 960, h: hf }, [0, 0.16], (w, h) => { foto(A.ctx, A.img.foto, 0, 0, w, h, { zoom: 1.08 - 0.08 * fase(A.t, 0, 1) }); }); y0 = 60 + hf + 48; }
      elemento(A, "texto", { x: 60, y: y0, w: 960, h: 600 }, [0.1, 0.18], (w) => {
        const { ctx } = A; let y = etiqueta(ctx, ROTULO.projeto, 0, 0) + 28;
        if (c.numero) y += paragrafo(ctx, c.numero, 0, y, w, { tam: 40, peso: 700, fam: FT, cor: COR.lima, maxLinhas: 1 }) + 12;
        y += titulo(ctx, c.titulo, 0, y, w, { max: temFoto ? 64 : 78, maxLinhas: temFoto ? 3 : 4 }) + 24;
        if (c.texto) y += paragrafo(ctx, c.texto, 0, y, w, { maxLinhas: temFoto ? 3 : 6 }) + 24;
        if (c.situacao) {
          fonte(ctx, 600, 30, FX); const t = `Situação: ${c.situacao}`; const tw = Math.min(w, ctx.measureText(t).width + 48);
          ctx.strokeStyle = COR.ciano; ctx.lineWidth = 3; ctx.beginPath(); ctx.roundRect(1.5, y, tw, 64, 32); ctx.stroke();
          ctx.fillStyle = COR.branco; ctx.textBaseline = "middle"; ctx.fillText(t, 24, y + 33, w - 48); y += 64;
        }
        return { w, h: y };
      });
      logo(A, { x: 60, y: A.H - 150, w: 700, h: 88 }, [0.3, 0.15]);
    },
    recado(A) {
      const c = A.c;
      elemento(A, "texto", { x: 80, y: story(A) ? 360 : 150, w: 920, h: 800 }, [0.05, 0.22], (w) => {
        const { ctx } = A; fonte(ctx, 700, 280, FT); ctx.fillStyle = COR.lima; ctx.textBaseline = "top"; ctx.fillText("“", -10, -40);
        let y = 200;
        y += titulo(ctx, c.titulo, 0, y, w, { max: 76, maxLinhas: 3 }) + 30;
        y += paragrafo(ctx, c.texto, 0, y, w, { tam: 40, maxLinhas: story(A) ? 12 : 8 });
        return { w, h: y };
      });
      logo(A, { x: 80, y: A.H - 150, w: 700, h: 88 }, [0.3, 0.15]);
    },
    numero(A) {
      const c = A.c;
      elemento(A, "texto", { x: 60, y: story(A) ? 420 : 170, w: 960, h: 800 }, [0.02, 0.15], (w) => {
        const { ctx } = A; let y = etiqueta(ctx, ROTULO.numero, 0, 0) + 30;
        // contador: anima a parte numérica (1.234 / 87% / R$ 2,5 mi)
        let n = String(c.numero || "0");
        const m = n.match(/^(\D*)([\d.]+(?:,\d+)?)(.*)$/);
        if (m && A.t < 1) {
          const valor = Number(m[2].replace(/\./g, "").replace(",", "."));
          const dec = (m[2].split(",")[1] || "").length; const k = fase(A.t, 0.05, 0.4);
          n = m[1] + (valor * k).toLocaleString("pt-BR", { minimumFractionDigits: dec, maximumFractionDigits: dec }) + m[3];
        }
        let tam = 300; fonte(ctx, 700, tam, FT); while (ctx.measureText(String(c.numero || "0")).width > w && tam > 80) { tam -= 8; fonte(ctx, 700, tam, FT); }
        ctx.fillStyle = COR.lima; ctx.textBaseline = "top"; ctx.fillText(n, -6, y); y += tam * 1.02 + 10;
        y += titulo(ctx, c.titulo, 0, y, w, { max: 60, maxLinhas: 3 }) + 22;
        y += paragrafo(ctx, c.texto, 0, y, w, { maxLinhas: 4 });
        return { w, h: y };
      });
      logo(A, { x: 60, y: A.H - 150, w: 700, h: 88 }, [0.3, 0.15]);
    },
    evento(A) {
      const c = A.c; const temFoto = !!A.img.foto; const hf = story(A) ? 860 : 560; let y0 = story(A) ? 220 : 120;
      if (temFoto) { elemento(A, "foto", { x: 60, y: 60, w: 960, h: hf }, [0, 0.16], (w, h) => { foto(A.ctx, A.img.foto, 0, 0, w, h, { zoom: 1.08 - 0.08 * fase(A.t, 0, 1) }); }); y0 = 60 + hf + 48; }
      blocoTexto(A, { x: 60, y: y0, w: 960, h: 500 }, [0.1, 0.18], { rotulo: ROTULO.evento, tit: c.titulo, texto: c.texto, maxTit: temFoto ? 64 : 80, linhasTexto: temFoto ? 2 : 4,
        extras: [{ texto: [c.data, c.hora].filter(Boolean).join(" · "), cor: COR.lima }, { texto: c.local, cor: COR.ciano }] });
      logo(A, { x: 60, y: A.H - 150, w: 700, h: 88 }, [0.3, 0.15]);
    },
    aniversario(A) {
      const c = A.c; const { ctx, W, H } = A;
      // confete (posição fixa por semente, para a arte sair igual sempre)
      let s = 7; const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
      const cores = [COR.lima, COR.ciano, "#fff", "#7FD3F7"];
      for (let i = 0; i < 54; i++) {
        const x = rnd() * W, y0 = rnd() * H, r = 6 + rnd() * 10, cor = cores[i % 4];
        const y = A.t < 1 ? y0 - (1 - fase(A.t, 0, 0.6)) * 400 : y0;
        ctx.save(); ctx.globalAlpha = 0.42; ctx.fillStyle = cor; ctx.translate(x, y); ctx.rotate(rnd() * 3);
        if (i % 3) ctx.fillRect(-r, -r / 3, r * 2, r * 0.7); else { ctx.beginPath(); ctx.arc(0, 0, r * 0.6, 0, Math.PI * 2); ctx.fill(); }
        ctx.restore();
      }
      const temFoto = !!A.img.foto; const yFoto = story(A) ? 300 : 130;
      if (temFoto) elemento(A, "foto", { x: W / 2 - 210, y: yFoto, w: 420, h: 420 }, [0, 0.2], (w, h) => {
        ctx.fillStyle = COR.lima; ctx.beginPath(); ctx.arc(w / 2, h / 2, w / 2 + 12, 0, Math.PI * 2); ctx.fill();
        foto(ctx, A.img.foto, 0, 0, w, h, { circulo: true });
      });
      elemento(A, "texto", { x: 80, y: temFoto ? yFoto + 500 : (story(A) ? 640 : 400), w: 920, h: 600 }, [0.1, 0.2], (w) => {
        let y = 0; ctx.textAlign = "center";
        y += paragrafo(ctx, "Feliz aniversário,", w / 2, y, w, { tam: 58, peso: 600, fam: FT, cor: COR.branco, maxLinhas: 1 }) + 6;
        let tam = 130; fonte(ctx, 700, tam, FT); const nome = (c.nome || "").trim() || "—";
        while (ctx.measureText(nome).width > w && tam > 60) { tam -= 4; fonte(ctx, 700, tam, FT); }
        ctx.fillStyle = COR.lima; ctx.textBaseline = "top"; ctx.fillText(nome + "!", w / 2, y); y += tam * 1.15 + 20;
        y += paragrafo(ctx, c.texto, w / 2, y, w, { tam: 38, maxLinhas: 4 });
        ctx.textAlign = "left";
        return { w, h: y };
      });
      logo(A, { x: 60, y: H - 150, w: 700, h: 88 }, [0.3, 0.15]);
    },
    antes_depois(A) {
      const c = A.c; const st = story(A);
      const caixa = st ? [{ x: 60, y: 60, w: 960, h: 640 }, { x: 60, y: 730, w: 960, h: 640 }] : [{ x: 60, y: 60, w: 468, h: 640 }, { x: 552, y: 60, w: 468, h: 640 }];
      [["antes", "Antes", "#fff"], ["depois", "Depois", COR.lima]].forEach(([nome, rot, cor], i) =>
        elemento(A, nome, caixa[i], [i * 0.12, 0.18], (w, h) => {
          foto(A.ctx, A.img[nome], 0, 0, w, h, { editor: A.editor, rotulo: rot, zoom: 1.06 - 0.06 * fase(A.t, i * 0.12, 0.8) });
          etiqueta(A.ctx, rot, 24, 24, { fundo: cor });
        }));
      blocoTexto(A, { x: 60, y: (st ? 1370 : 700) + 50, w: 960, h: 300 }, [0.28, 0.16], { tit: c.titulo, texto: c.texto, maxTit: 60, linhasTexto: st ? 3 : 2,
        extras: [{ texto: c.local }] });
      logo(A, { x: 60, y: A.H - 150, w: 700, h: 88 }, [0.38, 0.14]);
    },
  };


  /* ------------- stories "Indicação atendida" / "Solicitação atendida" (padrão das artes do gabinete) ------------- */
  /** Foto cobrindo a área inteira, sem cantos (fundo da arte). */
  function fotoCheia(A, nome, x, y, w, h, rotulo) {
    elemento(A, nome, { x, y, w, h }, null, (bw, bh) => {
      foto(A.ctx, A.img[nome], 0, 0, bw, bh, { raio: 0, zoom: 1.1 - 0.1 * fase(A.t, 0, 1), editor: A.editor, rotulo });
    });
  }
  /** Escurece a parte de baixo para o texto e a marca aparecerem sobre a foto. */
  function sombraBase(A, ini = 0.62) {
    const { ctx, W, H } = A; const g = ctx.createLinearGradient(0, H * ini, 0, H);
    g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(0.55, "rgba(0,0,0,.45)"); g.addColorStop(1, "rgba(0,0,0,.88)");
    ctx.fillStyle = g; ctx.fillRect(0, H * ini, W, H * (1 - ini));
  }
  function check(ctx, cx, cy, r) { // bolinha verde com ✓ branco
    const g = ctx.createLinearGradient(cx, cy - r, cx, cy + r); g.addColorStop(0, "#5CD655"); g.addColorStop(1, COR.verde2);
    ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(cx, cy, r + r * 0.14, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#fff"; ctx.lineWidth = r * 0.24; ctx.lineCap = "round"; ctx.lineJoin = "round";
    ctx.beginPath(); ctx.moveTo(cx - r * 0.45, cy + r * 0.02); ctx.lineTo(cx - r * 0.12, cy + r * 0.34); ctx.lineTo(cx + r * 0.48, cy - r * 0.32); ctx.stroke();
  }
  /** Carimbo: anel verde "pincelado", faixa marinho com o texto em 2 linhas e o ✓. ang em graus. */
  function carimbo(A, base, linhas, ang) {
    elemento(A, "selo", base, [0.12, 0.12], (w, h) => {
      const { ctx } = A; const k = A.t >= 1 ? 1 : fase(A.t, 0.12, 0.14); const esc = 1.5 - 0.5 * k;
      ctx.save(); ctx.translate(w / 2, h / 2); ctx.scale(esc, esc); ctx.rotate((ang * Math.PI) / 180);
      const R = Math.min(w, h) * 0.47;
      // anel com falhas de pincel (sempre igual: semente fixa)
      let sd = 3; const rnd = () => ((sd = (sd * 9301 + 49297) % 233280) / 233280);
      ctx.strokeStyle = COR.verde; ctx.lineCap = "round";
      for (const [r, lw, n] of [[R, R * 0.07, 9], [R * 0.86, R * 0.025, 6]]) {
        for (let i = 0; i < n; i++) {
          const a0 = (i / n) * Math.PI * 2 + rnd() * 0.2, a1 = a0 + (Math.PI * 2 / n) * (0.72 + rnd() * 0.25);
          ctx.lineWidth = lw * (0.7 + rnd() * 0.5); ctx.beginPath(); ctx.arc(0, 0, r, a0, a1); ctx.stroke();
        }
      }
      // faixa
      fonte(ctx, 800, 100, FT); const larg = Math.max(...linhas.map((l) => ctx.measureText(l).width));
      const tam = Math.min(R * 0.36, (R * 2.05) / (larg / 100)); fonte(ctx, 800, tam, FT);
      const fw = Math.max(...linhas.map((l) => ctx.measureText(l).width)) + tam * 1.1, fh = tam * 2.45;
      ctx.fillStyle = COR.verde; ctx.beginPath(); ctx.roundRect(-fw / 2 - tam * 0.22, -fh / 2 - tam * 0.22, fw + tam * 0.44, fh + tam * 0.44, tam * 0.7); ctx.fill();
      ctx.fillStyle = COR.marinho2; ctx.beginPath(); ctx.roundRect(-fw / 2, -fh / 2, fw, fh, tam * 0.55); ctx.fill();
      ctx.strokeStyle = "#fff"; ctx.lineWidth = tam * 0.08; ctx.beginPath(); ctx.roundRect(-fw / 2 + tam * 0.16, -fh / 2 + tam * 0.16, fw - tam * 0.32, fh - tam * 0.32, tam * 0.42); ctx.stroke();
      ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      linhas.forEach((l, i) => ctx.fillText(l, 0, (i - (linhas.length - 1) / 2) * tam * 1.02 + tam * 0.06));
      ctx.textAlign = "left";
      check(ctx, fw / 2 - tam * 0.15, fh / 2 - tam * 0.05, tam * 0.72);
      ctx.restore();
      return { w, h };
    });
  }
  /** Linhas de texto em caixas brancas (cada linha na sua caixa), alinhadas à esquerda ou ao centro. */
  function etiquetasBrancas(A, base, linhas, centro) {
    elemento(A, "texto", base, null, (w) => {
      const { ctx } = A; let y = 0; const pad = 18;
      linhas.filter((l) => l.texto).forEach((l, i) => {
        const k = A.t >= 1 ? 1 : fase(A.t, 0.28 + i * 0.07, 0.12);
        let tam = l.tam || 38; fonte(ctx, l.peso, tam, l.fam || FX);
        const extra = l.ok ? tam * 1.15 : 0;
        while (ctx.measureText(l.texto).width + extra > w - pad * 2 && tam > 22) { tam -= 1; fonte(ctx, l.peso, tam, l.fam || FX); }
        const tw = ctx.measureText(l.texto).width + extra + pad * 2, th = tam * 1.5;
        const x = centro ? (w - tw) / 2 : 0;
        ctx.save(); ctx.globalAlpha *= k; ctx.translate((1 - k) * (centro ? 0 : -50), (1 - k) * (centro ? 30 : 0));
        ctx.fillStyle = "#fff"; ctx.fillRect(x, y, tw, th);
        ctx.fillStyle = "#111"; ctx.textBaseline = "middle"; ctx.fillText(l.texto, x + pad, y + th / 2 + 1);
        if (l.ok) { // quadradinho verde com ✓ (no lugar do emoji, que nem todo computador desenha)
          const q = tam * 0.92, qx = x + tw - pad - q, qy = y + (th - q) / 2;
          ctx.fillStyle = COR.verde; ctx.beginPath(); ctx.roundRect(qx, qy, q, q, q * 0.2); ctx.fill();
          ctx.strokeStyle = "#fff"; ctx.lineWidth = q * 0.14; ctx.lineCap = "round"; ctx.lineJoin = "round";
          ctx.beginPath(); ctx.moveTo(qx + q * 0.24, qy + q * 0.52); ctx.lineTo(qx + q * 0.43, qy + q * 0.72); ctx.lineTo(qx + q * 0.78, qy + q * 0.3); ctx.stroke();
        }
        ctx.restore();
        y += th + 6;
      });
      return { w, h: Math.max(y, 60) };
    });
  }
  /** Marca do gabinete no padrão das artes: "VEREADOR" numa faixa, nome em 2 linhas e a seta azul/verde. */
  function marcaNome(A, base, { contorno = false } = {}) {
    elemento(A, "logo", base, [0.36, 0.14], (w, h) => {
      const { ctx, gab } = A;
      const partes = String(gab.nome || "").trim().split(/\s+/).filter(Boolean);
      const l1 = partes[0] || "", l2 = partes.slice(1).join(" ");
      const cargo = String(gab.cargo || "Vereador").toUpperCase();
      const tam = h * 0.36;
      fonte(ctx, 700, tam, FT); const wn = Math.max(ctx.measureText(l1).width, ctx.measureText(l2).width);
      // faixa do cargo
      const tc = tam * 0.3; fonte(ctx, 600, tc, FT); if ("letterSpacing" in ctx) ctx.letterSpacing = `${Math.round(tc * 0.32)}px`;
      const wc = ctx.measureText(cargo).width + tc * 1.6, hc = tc * 1.55;
      if (contorno) { ctx.strokeStyle = "#fff"; ctx.lineWidth = 2.5; ctx.strokeRect(1, 1, wc, hc); }
      else { ctx.fillStyle = COR.marinho2; ctx.beginPath(); ctx.roundRect(0, 0, wc, hc, 4); ctx.fill(); }
      ctx.fillStyle = "#fff"; ctx.textBaseline = "middle"; ctx.fillText(cargo, tc * 0.8, hc / 2 + 1);
      if ("letterSpacing" in ctx) ctx.letterSpacing = "0px";
      // nome
      fonte(ctx, 700, tam, FT); ctx.textBaseline = "top"; ctx.fillStyle = "#fff";
      ctx.fillText(l1, 0, hc + tam * 0.02); if (l2) ctx.fillText(l2, 0, hc + tam * 0.95);
      // seta (chevron) em degradê ciano → lima
      const sx = Math.max(wc, wn * 0.9) + tam * 0.25, sy = hc * 0.2, sh = tam * 1.5, sw = sh * 0.62;
      const g = ctx.createLinearGradient(sx, sy, sx + sw, sy + sh); g.addColorStop(0, COR.ciano); g.addColorStop(1, COR.lima);
      ctx.fillStyle = g; ctx.beginPath();
      ctx.moveTo(sx, sy); ctx.lineTo(sx + sw * 0.42, sy); ctx.lineTo(sx + sw, sy + sh / 2); ctx.lineTo(sx + sw * 0.42, sy + sh);
      ctx.lineTo(sx, sy + sh); ctx.lineTo(sx + sw * 0.58, sy + sh / 2); ctx.closePath(); ctx.fill();
      return { w: sx + sw, h: hc + tam * (l2 ? 2.05 : 1.1) };
    });
  }
  /** A foto tem fundo transparente (PNG recortado)? Então desenha inteira; senão, em círculo. */
  const transp = new WeakMap();
  function temTransparencia(img) {
    if (!img || !img.naturalWidth) return false;
    if (transp.has(img)) return transp.get(img);
    let r = false;
    try {
      const c = document.createElement("canvas"); c.width = 24; c.height = 24; const x = c.getContext("2d");
      x.drawImage(img, 0, 0, 24, 24); const d = x.getImageData(0, 0, 24, 24).data;
      r = d[3] < 200 || d[(23) * 4 + 3] < 200; // cantos de cima
    } catch { r = false; }
    transp.set(img, r); return r;
  }
  /** Foto do vereador com o selo "Vereador presente" (só aparece se houver foto escolhida). */
  function presenca(A, base) {
    if (!A.img.vereador) return;
    elemento(A, "vereador", base, [0.42, 0.14], (w, h) => {
      const { ctx, gab } = A; const img = A.img.vereador;
      const hf = h * 0.8;
      if (temTransparencia(img)) {
        const k = Math.min(w / img.naturalWidth, hf / img.naturalHeight); const iw = img.naturalWidth * k, ih = img.naturalHeight * k;
        ctx.drawImage(img, (w - iw) / 2, hf - ih, iw, ih);
      } else {
        const d = Math.min(w * 0.82, hf * 0.92), x = (w - d) / 2, y = hf - d;
        ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(x + d / 2, y + d / 2, d / 2 + 8, 0, Math.PI * 2); ctx.fill();
        foto(ctx, img, x, y, d, d, { circulo: true });
      }
      const linhas = [String(gab.cargo || "Vereador").toUpperCase(), "PRESENTE"];
      const tam = h * 0.075; fonte(ctx, 800, tam, FT);
      const tw = Math.max(...linhas.map((l) => ctx.measureText(l).width)), bw = tw + tam * 1.2 + tam * 1.9, bh = tam * 2.6;
      const bx = (w - bw) / 2, by = hf - tam * 0.6;
      ctx.fillStyle = "#fff"; ctx.fillRect(bx, by, bw, bh);
      ctx.fillStyle = COR.marinho2; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      linhas.forEach((l, i) => ctx.fillText(l, bx + tam * 0.6 + tw / 2, by + bh / 2 + (i - 0.5) * tam * 1.05));
      ctx.textAlign = "left";
      check(ctx, bx + bw - tam * 0.95, by + bh / 2, tam * 0.95);
      return { w, h: by + bh };
    });
  }

  function indicacao_atendida(A) {
    const c = A.c; const { W, H } = A; const st = story(A);
    fotoCheia(A, "foto", 0, 0, W, H, "Foto");
    sombraBase(A, st ? 0.6 : 0.5);
    carimbo(A, { x: W - (st ? 470 : 430), y: st ? 30 : 20, w: st ? 450 : 410, h: st ? 400 : 360 }, ["INDICAÇÃO", "ATENDIDA"], 15);
    etiquetasBrancas(A, { x: 60, y: H - (st ? 450 : 420), w: W - 120, h: 200 }, [
      { texto: c.rua, peso: 700, fam: FT, tam: 38 },
      { texto: c.bairro ? `Bairro: ${String(c.bairro).replace(/^bairro:?\s*/i, "")}` : "", peso: 700, fam: FT, tam: 38 },
      { texto: c.servico, peso: 400, fam: FX, tam: 38 },
    ], true);
    marcaNome(A, { x: W / 2 - 150, y: H - (st ? 230 : 210), w: 320, h: 160 });
  }
  function solicitacao_atendida(A) {
    const c = A.c; const { W, H } = A; const st = story(A);
    if (A.img.foto2) { fotoCheia(A, "foto", 0, 0, W, Math.round(H / 2)); fotoCheia(A, "foto2", 0, Math.round(H / 2), W, H - Math.round(H / 2)); }
    else fotoCheia(A, "foto", 0, 0, W, H, "Foto");
    sombraBase(A, st ? 0.66 : 0.55);
    carimbo(A, { x: st ? 30 : 20, y: st ? 30 : 20, w: st ? 520 : 460, h: st ? 400 : 360 }, ["SOLICITAÇÃO", "ATENDIDA"], -8);
    const temPres = !!A.img.vereador;
    etiquetasBrancas(A, { x: st ? 92 : 60, y: H - (st ? 470 : 440), w: temPres ? 520 : W - 160, h: 200 }, [
      { texto: c.rua, peso: "italic 400", fam: FX, tam: 38 },
      { texto: c.bairro ? `Bairro: ${String(c.bairro).replace(/^bairro:?\s*/i, "")}` : "", peso: "italic 700", fam: FX, tam: 38 },
      { texto: c.servico, peso: "italic 700", fam: FX, tam: 38, ok: true },
    ], false);
    marcaNome(A, { x: st ? 120 : 70, y: H - (st ? 250 : 220), w: 320, h: 160 }, { contorno: true });
    presenca(A, { x: W - (st ? 400 : 370), y: H - (st ? 520 : 470), w: st ? 380 : 350, h: st ? 470 : 430 });
  }


  /* ---------------- feed no padrão do gabinete: emenda entregue, data comemorativa, projeto de lei, notícia ---------------- */
  /** Texto com marcação simples: **negrito** e *destaque* (cor/estilo do modelo). Quebra palavra a palavra e alinha. */
  function textoRico(ctx, texto, x, y, maxW, { tam = 38, lh = 1.22, fam = FX, peso = 400, cor = "#fff", forte = {}, destaque = {}, alinhar = "left", maxLinhas = 8 } = {}) {
    if (!texto) return 0;
    const pedacos = []; const re = /(\*\*[^*]+\*\*|\*[^*]+\*)/g; let ult = 0, m;
    const add = (t, est) => t.split(/(\s+|\n)/).forEach((w) => { if (w === "\n") pedacos.push({ quebra: true }); else if (w && !/^\s+$/.test(w)) pedacos.push({ w, est }); });
    while ((m = re.exec(texto))) { add(texto.slice(ult, m.index), null); add(m[0].replace(/^\*\*?|\*\*?$/g, ""), m[0].startsWith("**") ? "forte" : "destaque"); ult = m.index + m[0].length; }
    add(texto.slice(ult), null);
    const est = (e) => ({ peso, fam, cor, ...(e === "forte" ? { peso: 700, ...forte } : e === "destaque" ? { peso: 700, ...destaque } : {}) });
    const medir = (p) => { const e = est(p.est); fonte(ctx, e.peso, tam * (e.escala || 1), e.fam); return ctx.measureText(e.caixa ? p.w.toUpperCase() : p.w).width; };
    fonte(ctx, peso, tam, fam); const esp = ctx.measureText(" ").width;
    const linhas = [[]]; let lw = 0;
    for (const p of pedacos) {
      if (p.quebra) { linhas.push([]); lw = 0; continue; }
      const w = medir(p); const atual = linhas[linhas.length - 1];
      if (atual.length && lw + esp + w > maxW) { linhas.push([]); lw = 0; }
      linhas[linhas.length - 1].push({ ...p, largura: w }); lw += (linhas[linhas.length - 1].length > 1 ? esp : 0) + w;
    }
    const usadas = linhas.slice(0, maxLinhas); const alin = ctx.textAlign; ctx.textAlign = "left";
    usadas.forEach((l, i) => {
      const total = l.reduce((s, p) => s + p.largura, 0) + esp * Math.max(0, l.length - 1);
      let cx = alinhar === "center" ? x - total / 2 : alinhar === "right" ? x - total : x; const cy = y + i * tam * lh;
      l.forEach((p) => {
        const e = est(p.est); fonte(ctx, e.peso, tam * (e.escala || 1), e.fam); ctx.fillStyle = e.cor; ctx.textBaseline = "top";
        ctx.fillText(e.caixa ? p.w.toUpperCase() : p.w, cx, cy);
        if (e.sublinhado) { ctx.fillRect(cx, cy + tam * 1.02, p.largura, Math.max(2, tam * 0.06)); }
        cx += p.largura + esp;
      });
    });
    ctx.textAlign = alin;
    return usadas.length * tam * lh;
  }
  /** Pílula com texto (ex.: "EMENDA IMPOSITIVA"), com contorno opcional e leve inclinação. */
  function pilula(ctx, texto, cx, cy, { tam = 64, fundo: f = COR.marinho2, cor = "#fff", borda = null, ang = 0, it = true, maxW = 940 } = {}) {
    if (!texto) return [0, 0];
    let t = tam; fonte(ctx, `${it ? "italic " : ""}800`, t, FT);
    while (ctx.measureText(texto).width > maxW - t * 1.4 && t > 26) { t -= 2; fonte(ctx, `${it ? "italic " : ""}800`, t, FT); }
    const w = ctx.measureText(texto).width + t * 1.3, h = t * 1.42;
    ctx.save(); ctx.translate(cx, cy); ctx.rotate((ang * Math.PI) / 180);
    if (borda) { ctx.fillStyle = borda; ctx.beginPath(); ctx.roundRect(-w / 2 - 8, -h / 2 - 8, w + 16, h + 16, h / 2 + 8); ctx.fill(); }
    ctx.fillStyle = f; ctx.beginPath(); ctx.roundRect(-w / 2, -h / 2, w, h, h / 2); ctx.fill();
    ctx.fillStyle = cor; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(texto, 0, t * 0.04);
    ctx.textAlign = "left"; ctx.restore();
    return [w, h];
  }
  const arroba = (gab) => "@" + (gab.instagram ? String(gab.instagram).replace(/^.*instagram\.com\//i, "").replace(/[@/?].*$/, "") : String(gab.nome || "").replace(/\s+/g, ""));
  /** Pílula escura "Siga nas redes ✓ @perfil" com a foto do vereador. */
  function sigaRedes(A, base) {
    elemento(A, "redes", base, [0.4, 0.14], (w, h) => {
      const { ctx, gab } = A; const at = arroba(gab);
      const tam = h * 0.3; fonte(ctx, "italic 800", tam * 1.1, FX); const wt = Math.max(ctx.measureText(at).width, tam * 7.5);
      const pw = h + 24 + wt + h * 0.45;
      ctx.fillStyle = "rgba(255,255,255,.9)"; ctx.beginPath(); ctx.roundRect(-3, -3, pw + 6, h + 6, (h + 6) / 2); ctx.fill();
      ctx.fillStyle = "#0A1530"; ctx.beginPath(); ctx.roundRect(0, 0, pw, h, h / 2); ctx.fill();
      if (A.img.vereador) { ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(h / 2, h / 2, h / 2 - 3, 0, Math.PI * 2); ctx.fill(); foto(ctx, A.img.vereador, 7, 7, h - 14, h - 14, { circulo: true }); }
      const tx = A.img.vereador ? h + 18 : h * 0.45;
      fonte(ctx, "italic 400", tam, FX); ctx.fillStyle = "#fff"; ctx.textBaseline = "middle"; ctx.fillText("Siga nas redes", tx, h * 0.33);
      const ws = ctx.measureText("Siga nas redes").width;
      ctx.fillStyle = "#1D9BF0"; ctx.beginPath(); ctx.arc(tx + ws + tam * 0.7, h * 0.33, tam * 0.45, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#fff"; ctx.lineWidth = tam * 0.1; ctx.lineCap = "round"; ctx.beginPath();
      ctx.moveTo(tx + ws + tam * 0.5, h * 0.33); ctx.lineTo(tx + ws + tam * 0.65, h * 0.33 + tam * 0.16); ctx.lineTo(tx + ws + tam * 0.92, h * 0.33 - tam * 0.17); ctx.stroke();
      fonte(ctx, "italic 800", tam * 1.1, FX); ctx.fillStyle = "#fff"; ctx.fillText(at, tx, h * 0.7);
      return { w: pw, h };
    });
  }
  function checkAmarelo(ctx, cx, cy, r) {
    ctx.strokeStyle = COR.amarelo; ctx.lineWidth = r * 0.16; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = COR.amarelo; ctx.beginPath(); ctx.arc(cx, cy, r * 0.78, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = COR.marinho; ctx.lineWidth = r * 0.24; ctx.lineCap = "round"; ctx.lineJoin = "round";
    ctx.beginPath(); ctx.moveTo(cx - r * 0.4, cy); ctx.lineTo(cx - r * 0.1, cy + r * 0.32); ctx.lineTo(cx + r * 0.45, cy - r * 0.35); ctx.stroke();
  }

  function emenda_entregue(A) {
    const c = A.c; const { ctx, W, H } = A; const hf = Math.round(H * 0.56);
    const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, COR.azulVivo); g.addColorStop(1, COR.marinho); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    fotoCheia(A, "foto", 0, 0, W, hf, "Foto");
    const s = ctx.createLinearGradient(0, hf * 0.62, 0, hf + 4); s.addColorStop(0, "rgba(31,95,214,0)"); s.addColorStop(1, COR.azulVivo); ctx.fillStyle = s; ctx.fillRect(0, hf * 0.62, W, hf * 0.38 + 4);
    elemento(A, "selo", { x: 60, y: hf - 150, w: W - 120, h: 330 }, [0.12, 0.14], (w) => {
      checkAmarelo(ctx, w / 2, 62, 58);
      pilula(ctx, (c.titulo || "Emenda impositiva").toUpperCase(), w / 2, 175, { tam: 66, fundo: COR.marinho2, borda: "#2F7BEA", ang: -2 });
      const [pw] = pilula(ctx, (c.destaque || "Entregue!").toUpperCase(), w / 2, 278, { tam: 74, fundo: COR.amarelo, cor: COR.marinho, borda: COR.marinho, ang: -2, maxW: 760 });
      ctx.strokeStyle = COR.amarelo; ctx.lineWidth = 9; ctx.lineCap = "round"; // tracinhos de brilho
      [[-28, 0], [0, 4], [26, 8]].forEach(([dy, dx], i) => { ctx.beginPath(); ctx.moveTo(w / 2 + pw / 2 + 26 + dx, 268 + dy * 1.3); ctx.lineTo(w / 2 + pw / 2 + 58 + dx + (i === 1 ? 10 : 0), 262 + dy * 1.9); ctx.stroke(); });
      return { w, h: 330 };
    });
    elemento(A, "texto", { x: 90, y: hf + 220, w: W - 180, h: 260 }, [0.24, 0.14], (w) => {
      const temIcone = !!A.img.icone; const xt = temIcone ? 290 : 0;
      if (temIcone) { const im = A.img.icone; const k = Math.min(240 / im.naturalWidth, 230 / im.naturalHeight); ctx.drawImage(im, (240 - im.naturalWidth * k) / 2, (230 - im.naturalHeight * k) / 2, im.naturalWidth * k, im.naturalHeight * k);
        ctx.fillStyle = "#fff"; ctx.fillRect(262, 10, 4, 210); }
      let y = textoRico(ctx, c.texto, xt, 10, w - xt, { tam: 44, fam: FX, peso: "italic 400", maxLinhas: 3 });
      y += textoRico(ctx, c.local ? `*${c.local.replace(/\*/g, "")}*` : "", xt, 10 + y, w - xt, { tam: 46, fam: FX, peso: "italic 400", destaque: { peso: "italic 800", cor: COR.amarelo }, maxLinhas: 2 });
      if (!temIcone && y) { ctx.fillStyle = COR.amarelo; ctx.fillRect(-26, 12, 6, y - 8); }
      return { w, h: Math.max(y + 10, 80) };
    });
    sigaRedes(A, { x: W / 2 - 270, y: H - 150, w: 540, h: 110 });
  }

  function data_comemorativa(A) {
    const c = A.c; const { ctx, W, H } = A; const st = story(A);
    fotoCheia(A, "foto", 0, 0, W, H, "Fundo");
    const v = ctx.createLinearGradient(0, 0, 0, H); v.addColorStop(0, "rgba(1,35,85,.35)"); v.addColorStop(0.5, "rgba(1,35,85,.15)"); v.addColorStop(1, "rgba(1,35,85,.55)"); ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
    elemento(A, "selo", { x: 60, y: st ? 120 : 60, w: W - 120, h: 360 }, [0.06, 0.14], (w) => {
      pilula(ctx, (c.data || "").toUpperCase(), w / 2, 48, { tam: 54, fundo: COR.verde2, it: false, ang: -1.5, maxW: 760 });
      // título: palavras entre *asteriscos* em amarelo; sem marcação, a última palavra
      let t = String(c.titulo || "").toUpperCase(); if (t && !t.includes("*")) t = t.replace(/(\S+)\s*$/, "*$1*");
      let tam = 132; fonte(ctx, 800, tam, FT);
      const limpo = t.replace(/\*/g, ""); while (tam > 60 && quebrar(ctx, limpo, w).length > 2) { tam -= 4; fonte(ctx, 800, tam, FT); }
      ctx.save(); ctx.shadowColor = "rgba(0,0,0,.45)"; ctx.shadowBlur = 18; ctx.shadowOffsetY = 6;
      const ht = textoRico(ctx, t, w / 2, 110, w, { tam, lh: 1.0, fam: FT, peso: 800, destaque: { peso: 800, cor: COR.amarelo }, alinhar: "center", maxLinhas: 2 });
      ctx.restore();
      return { w, h: 110 + ht };
    });
    if (A.img.destaque) elemento(A, "destaque", { x: 0, y: H * (st ? 0.42 : 0.4), w: W * 0.5, h: H * 0.48 }, [0.16, 0.14], (w, h) => {
      const im = A.img.destaque;
      if (temTransparencia(im)) { const k = Math.min(w / im.naturalWidth, h / im.naturalHeight); ctx.drawImage(im, 0, h - im.naturalHeight * k, im.naturalWidth * k, im.naturalHeight * k); }
      else { ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.roundRect(24, 0, w - 24, h, 30); ctx.fill(); foto(ctx, im, 36, 12, w - 48, h - 24, { raio: 24 }); }
    });
    const xt = A.img.destaque ? W * 0.52 : 120;
    elemento(A, "texto", { x: xt, y: H * (st ? 0.48 : 0.45), w: W - xt - 80, h: 420 }, [0.26, 0.14], (w) => {
      ctx.save(); ctx.shadowColor = "rgba(0,0,0,.55)"; ctx.shadowBlur = 10;
      const h = textoRico(ctx, c.texto, w - 30, 0, w - 30, { tam: 40, fam: FX, peso: 500, alinhar: "right", maxLinhas: 9 });
      ctx.restore();
      if (h) { ctx.fillStyle = COR.lima; ctx.fillRect(w - 8, 6, 8, h - 6); }
      return { w, h: Math.max(h, 60) };
    });
    ctx.fillStyle = COR.marinho; ctx.fillRect(0, H - 150, W, 150); ctx.fillStyle = COR.lima; ctx.fillRect(0, H - 150, W, 6);
    marcaNome(A, { x: W / 2 - 130, y: H - 152, w: 300, h: 140 });
  }

  function projeto_foto(A) {
    const c = A.c; const { ctx, W, H } = A;
    fotoCheia(A, "foto", 0, 0, W, H, "Foto");
    const g = ctx.createLinearGradient(0, H * 0.25, 0, H); g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(0.45, "rgba(0,0,0,.45)"); g.addColorStop(1, "rgba(0,0,0,.8)"); ctx.fillStyle = g; ctx.fillRect(0, H * 0.25, W, H * 0.75);
    elemento(A, "texto", { x: W * 0.36, y: H * 0.38, w: W * 0.6, h: H * 0.42 }, [0.1, 0.16], (w) => {
      ctx.save(); ctx.shadowColor = "rgba(0,0,0,.5)"; ctx.shadowBlur = 16;
      let tam = 118; const tipo = (c.titulo || "Projeto de lei").toUpperCase(); fonte(ctx, 800, tam, FT);
      while (tam > 60 && quebrar(ctx, tipo, w).length > 2) { tam -= 4; fonte(ctx, 800, tam, FT); }
      ctx.textAlign = "center";
      let y = paragrafo(ctx, tipo, w / 2, 0, w, { tam, peso: 800, fam: FT, cor: "#fff", lh: 0.98, maxLinhas: 2 });
      ctx.restore(); ctx.save(); ctx.shadowColor = "rgba(0,0,0,.5)"; ctx.shadowBlur = 16;
      if (c.numero) { fonte(ctx, 800, tam * 0.78, FT); ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.textBaseline = "top"; ctx.fillText(c.numero.toUpperCase(), w / 2, y + 6, w); y += tam * 0.78 * 1.12 + 18; }
      y += textoRico(ctx, c.texto, w / 2, y, w, { tam: 40, lh: 1.2, fam: FT, peso: 500, alinhar: "center", maxLinhas: 6,
        forte: { peso: 800 }, destaque: { peso: 800, caixa: true, sublinhado: true, escala: 1.12 } });
      ctx.restore(); ctx.textAlign = "left";
      return { w, h: y };
    });
    marcaNome(A, { x: W - 320, y: H - 170, w: 260, h: 120 });
    if (c.coautor) elemento(A, "coautor", { x: W - 640, y: H - 160, w: 290, h: 110 }, [0.36, 0.14], (w, h) => {
      ctx.textAlign = "center"; fonte(ctx, 600, 22, FT); if ("letterSpacing" in ctx) ctx.letterSpacing = "6px";
      ctx.fillStyle = "#fff"; ctx.textBaseline = "top"; ctx.fillText(String(A.gab.cargo || "Vereador").toUpperCase(), w / 2, 6);
      if ("letterSpacing" in ctx) ctx.letterSpacing = "0px";
      let t = 56; fonte(ctx, 800, t, FT); while (ctx.measureText(c.coautor).width > w && t > 26) { t -= 2; fonte(ctx, 800, t, FT); }
      ctx.fillText(c.coautor, w / 2, 38); ctx.textAlign = "left";
      ctx.fillStyle = "rgba(255,255,255,.6)"; ctx.fillRect(w + 22, 10, 3, h - 20);
    });
  }

  function noticia(A) {
    const c = A.c; const { ctx, W, H } = A; const st = story(A); const hf = Math.round(H * (st ? 0.62 : 0.72));
    ctx.fillStyle = "#0B1A33"; ctx.fillRect(0, 0, W, H);
    fotoCheia(A, "foto", 0, 0, W, hf + 120, "Foto");
    const g = ctx.createLinearGradient(0, hf - 100, 0, H); g.addColorStop(0, "rgba(11,26,51,0)"); g.addColorStop(0.35, "rgba(11,26,51,.85)"); g.addColorStop(1, "#0B1A33"); ctx.fillStyle = g; ctx.fillRect(0, hf - 100, W, H - hf + 100);
    elemento(A, "texto", { x: 80, y: hf - 60, w: W - 160, h: 300 }, [0.1, 0.16], (w) => {
      fonte(ctx, 700, 44, FT); let tam = 46;
      while (tam > 30 && quebrar(ctx, c.titulo || "", w - 60).length > 4) { tam -= 2; fonte(ctx, 700, tam, FT); }
      const linhas = Math.min(4, quebrar(ctx, c.titulo || "", w - 60).length || 1); const h = linhas * tam * 1.25 + 40;
      ctx.fillStyle = "rgba(31,95,214,.82)"; ctx.fillRect(0, 0, w, h); ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, 8, h);
      paragrafo(ctx, c.titulo, 34, 20, w - 60, { tam, peso: 700, fam: FT, cor: "#fff", lh: 1.25, maxLinhas: 4 });
      return { w, h };
    });
    const rod = (c.texto || "Saiba mais na legenda.").toUpperCase();
    fonte(ctx, 600, 26, FX); if ("letterSpacing" in ctx) ctx.letterSpacing = "1px";
    const rw = ctx.measureText(rod).width + 90;
    ctx.fillStyle = "#D7262B"; ctx.beginPath(); ctx.moveTo(W - rw, H); ctx.lineTo(W - rw + 30, H - 90); ctx.quadraticCurveTo(W - rw + 40, H - 100, W - rw + 70, H - 100); ctx.lineTo(W, H - 100); ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#fff"; ctx.textBaseline = "middle"; ctx.fillText(rod, W - rw + 60, H - 50);
    if ("letterSpacing" in ctx) ctx.letterSpacing = "0px";
    marcaNome(A, { x: 70, y: H - 170, w: 260, h: 120 });
  }

  Object.assign(MODELOS, { emenda_entregue, data_comemorativa, projeto_foto, noticia });
  MODELOS.indicacao_atendida = indicacao_atendida;
  MODELOS.solicitacao_atendida = solicitacao_atendida;

  /** Lâmina interna do carrossel (2 em diante). */
  function lamina(A, s) {
    const temFoto = !!A.img.foto; const hf = 560; let y0 = 140;
    if (temFoto) { elemento(A, "foto", { x: 60, y: 140, w: 960, h: hf }, null, (w, h) => { foto(A.ctx, A.img.foto, 0, 0, w, h); }); y0 = 140 + hf + 48; }
    blocoTexto(A, { x: 60, y: y0, w: 960, h: 500 }, null, { tit: s.titulo, texto: s.texto, maxTit: temFoto ? 58 : 72, linhasTexto: temFoto ? 4 : 9 });
    logo(A, { x: 60, y: A.H - 150, w: 700, h: 88 }, null);
  }

  /**
   * opcoes: { modelo, formato, campos, imagens:{foto,antes,depois → Image}, elementos, gabinete, t, editor, selecionado,
   *           indice (carrossel), total, slide }
   */
  function desenhar(ctx, o) {
    const [W, H] = TAMANHOS[o.formato] || TAMANHOS.feed;
    const A = { ctx, W, H, c: o.campos || {}, img: o.imagens || {}, els: o.elementos || {}, gab: o.gabinete || {}, t: o.t ?? 1,
      editor: !!o.editor, caixas: {}, indice: o.indice || 0, total: o.total || 0 };
    ctx.save(); ctx.clearRect(0, 0, W, H); ctx.textAlign = "left";
    fundo(ctx, W, H, o.modelo === "aniversario" ? "festa" : "");
    if (o.indice > 0 && o.slide) lamina(A, o.slide); else (MODELOS[o.modelo] || MODELOS.recado)(A);
    numeracao(A);
    if (o.editor && o.selecionado && A.caixas[o.selecionado]) {
      const [x, y, w, h] = A.caixas[o.selecionado];
      ctx.setLineDash([14, 10]); ctx.strokeStyle = COR.ciano; ctx.lineWidth = 4; ctx.strokeRect(x - 10, y - 10, w + 20, h + 20); ctx.setLineDash([]);
    }
    ctx.restore();
    return A.caixas;
  }

  /* ------------------------------ vídeo ------------------------------ */
  function tipoVideo() {
    if (!window.MediaRecorder) return null;
    return ["video/mp4;codecs=avc1.42E01E", "video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"]
      .find((t) => MediaRecorder.isTypeSupported(t)) || null;
  }
  /** Grava o canvas enquanto quadro(t) desenha a animação (t de 0 a 1 em ms milissegundos). */
  function gravar(canvas, quadro, ms = 7000, aoProgresso) {
    return new Promise((ok, falha) => {
      const tipo = tipoVideo();
      if (!tipo || !canvas.captureStream) return falha(new Error("Este navegador não grava vídeo. Use o Chrome, o Edge ou o Safari."));
      const rec = new MediaRecorder(canvas.captureStream(30), { mimeType: tipo, videoBitsPerSecond: 8_000_000 });
      const partes = [];
      rec.ondataavailable = (e) => { if (e.data && e.data.size) partes.push(e.data); };
      rec.onstop = () => ok(new Blob(partes, { type: tipo.split(";")[0] }));
      rec.onerror = (e) => falha(e.error || new Error("Falha ao gravar o vídeo."));
      quadro(0); rec.start(250);
      const inicio = performance.now();
      (function passo() {
        const t = (performance.now() - inicio) / ms;
        quadro(Math.min(1, t)); aoProgresso && aoProgresso(Math.min(1, t));
        if (t < 1) requestAnimationFrame(passo); else setTimeout(() => rec.stop(), 300);
      })();
    });
  }

  /* ------------------------------ zip (sem compressão) para o carrossel ------------------------------ */
  const TAB = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = (b) => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = TAB[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  async function zip(arquivos) {
    const enc = new TextEncoder(); const partes = []; const central = []; let pos = 0;
    const d = new Date(); const hora = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    const dia = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    for (const a of arquivos) {
      const dados = new Uint8Array(await a.blob.arrayBuffer()); const nome = enc.encode(a.nome); const crc = crc32(dados);
      const l = new DataView(new ArrayBuffer(30));
      l.setUint32(0, 0x04034b50, true); l.setUint16(4, 20, true); l.setUint16(6, 0x0800, true); l.setUint16(8, 0, true);
      l.setUint16(10, hora, true); l.setUint16(12, dia, true); l.setUint32(14, crc, true); l.setUint32(18, dados.length, true);
      l.setUint32(22, dados.length, true); l.setUint16(26, nome.length, true); l.setUint16(28, 0, true);
      partes.push(l, nome, dados);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
      c.setUint16(12, hora, true); c.setUint16(14, dia, true); c.setUint32(16, crc, true); c.setUint32(20, dados.length, true); c.setUint32(24, dados.length, true);
      c.setUint16(28, nome.length, true); c.setUint32(42, pos, true);
      central.push(c, nome);
      pos += 30 + nome.length + dados.length;
    }
    const tam = central.reduce((s, p) => s + p.byteLength, 0);
    const f = new DataView(new ArrayBuffer(22));
    f.setUint32(0, 0x06054b50, true); f.setUint16(8, arquivos.length, true); f.setUint16(10, arquivos.length, true); f.setUint32(12, tam, true); f.setUint32(16, pos, true);
    return new Blob([...partes, ...central, f], { type: "application/zip" });
  }

  window.PostsArte = { TAMANHOS, ROTULO, desenhar, carregarFontes, gravar, tipoVideo, zip, crc32 };
})();
