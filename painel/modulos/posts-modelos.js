/* Fase 12: desenho das artes (canvas), sem bibliotecas.
 * window.PostsArte.desenhar(ctx, opcoes) desenha um dos 8 modelos no formato pedido e devolve as "caixas" dos elementos
 * que podem ser arrastados (foto, antes, depois, texto, logo). t (0 → 1) é o andamento da animação do story; 1 = arte parada.
 * Também: gravar(canvas, quadro, ms) → vídeo (MP4 quando o navegador grava; senão WebM) e zip(arquivos) → carrossel em .zip.
 * Cores e fontes são as do painel (tokens de painel.css): marinho, azul, ciano, lima; Sora e Instrument Sans. */
(function () {
  "use strict";
  const COR = { marinho: "#012355", marinho2: "#023475", azul: "#0F5398", ciano: "#23B7F2", lima: "#A2CF0A", branco: "#FFFFFF", suave: "rgba(255,255,255,.80)", fraco: "rgba(255,255,255,.55)" };
  const FT = '"Sora", system-ui, sans-serif';
  const FX = '"Instrument Sans", system-ui, sans-serif';
  const TAMANHOS = { feed: [1080, 1350], story: [1080, 1920], carrossel: [1080, 1350] };
  const SELO = new Path2D("M3 9.5 12 4l9 5.5M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20.5h18");
  const ROTULO = { acao: "Ação do gabinete", agenda: "Agenda do dia", projeto: "Projeto", recado: "Recado", numero: "Em números",
    evento: "Evento", aniversario: "", antes_depois: "Antes e depois" };

  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const ease = (x) => 1 - Math.pow(1 - clamp(x, 0, 1), 3);
  const fase = (t, ini, dur) => ease((t - ini) / dur);

  async function carregarFontes() {
    if (!document.fonts?.load) return;
    await Promise.all(["700 80px Sora", "600 40px Sora", '400 40px "Instrument Sans"', '600 40px "Instrument Sans"']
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
