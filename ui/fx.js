// Fundos animados dos temas (além da chuva de código, que fica em theme.js). Cada um desenha num <canvas> a ~30 quadros por segundo.
// FX_DRAW[nome](w, h) prepara o estado e devolve draw(ctx, t, hue, dark): t em segundos, hue = tom do tema (0-359), dark = modo escuro.
const TAU = Math.PI * 2;
const fxRnd = (a, b) => a + Math.random() * (b - a);
const fxHash = (n) => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };
const fxGlow = (ctx, x, y, r, color) => { // mancha de luz suave
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color); g.addColorStop(1, color.replace(/ ?\/ ?[\d.]+\)$/, ' / 0)'));
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
};
const fxSpark = (ctx, x, y, s) => { // estrelinha de 4 pontas
  ctx.beginPath();
  ctx.moveTo(x, y - s); ctx.quadraticCurveTo(x, y, x + s, y); ctx.quadraticCurveTo(x, y, x, y + s); ctx.quadraticCurveTo(x, y, x - s, y); ctx.quadraticCurveTo(x, y, x, y - s);
  ctx.fill();
};

const FX_DRAW = {
  // Delicado: jardim com pétalas girando ao cair, brilhos e luzes suaves. No escuro vira um jardim à noite com vagalumes.
  petals(w, h) {
    const ps = Array.from({ length: 40 }, () => ({ x: fxRnd(0, w), y: fxRnd(-h, h), z: fxRnd(0.35, 1), vy: fxRnd(0.35, 1), sw: fxRnd(0.5, 1.4), ph: fxRnd(0, TAU), flip: fxRnd(0.6, 2), k: Math.random() }))
      .sort((a, b) => a.z - b.z); // as de trás primeiro
    const bokeh = Array.from({ length: 12 }, () => ({ x: fxRnd(0, w), y: fxRnd(0, h), r: fxRnd(14, 52), vy: fxRnd(0.08, 0.25), ph: fxRnd(0, TAU) }));
    const stars = Array.from({ length: 22 }, () => ({ x: fxRnd(0, w), y: fxRnd(0, h), ph: fxRnd(0, TAU), s: fxRnd(3, 8) }));
    const flies = Array.from({ length: 16 }, () => ({ x: fxRnd(0, w), y: fxRnd(h * 0.3, h), ph: fxRnd(0, TAU), sp: fxRnd(0.3, 0.9) }));
    return (ctx, t, hue, dark) => {
      if (dark) { fxGlow(ctx, w * 0.82, h * 0.1, Math.max(w, h) * 0.55, `hsl(${hue} 60% 38% / 0.55)`); fxGlow(ctx, w * 0.1, h * 0.95, Math.max(w, h) * 0.5, `hsl(${hue - 30} 55% 28% / 0.5)`); }
      else { fxGlow(ctx, w * 0.1, h * 0.05, Math.max(w, h) * 0.6, `hsl(${hue} 100% 92% / 0.9)`); fxGlow(ctx, w * 0.95, h * 0.9, Math.max(w, h) * 0.6, `hsl(${hue + 30} 100% 88% / 0.8)`); }
      for (const b of bokeh) { // bolhas de luz subindo devagar
        b.y -= b.vy; if (b.y < -b.r) { b.y = h + b.r; b.x = fxRnd(0, w); }
        fxGlow(ctx, b.x + Math.sin(t * 0.3 + b.ph) * 20, b.y, b.r, dark ? `hsl(${hue} 90% 65% / ${0.1 + Math.sin(t + b.ph) * 0.04})` : `hsl(${hue} 100% 97% / ${0.5 + Math.sin(t + b.ph) * 0.15})`);
      }
      ctx.fillStyle = dark ? 'hsl(48 100% 85%)' : 'hsl(45 100% 68%)';
      for (const s of stars) { ctx.globalAlpha = Math.max(0, Math.sin(t * 1.6 + s.ph)) * (dark ? 0.9 : 0.8); fxSpark(ctx, s.x, s.y, s.s); }
      ctx.globalAlpha = 1;
      for (const p of ps) {
        p.y += p.vy * p.z * 1.4;
        if (p.y > h + 30) { p.y = -30; p.x = fxRnd(0, w); }
        const s = 7 + p.z * 15;
        ctx.save();
        ctx.translate(p.x + Math.sin(t * p.sw + p.ph) * 30 * p.z, p.y);
        ctx.rotate(Math.sin(t * p.sw * 0.7 + p.ph) * 0.9 + p.k * 3);
        ctx.scale(Math.cos(t * p.flip + p.ph) * 0.6 + 0.4, 1); // vira de lado ao cair
        ctx.globalAlpha = 0.45 + p.z * 0.5;
        if (dark && p.z > 0.7) { ctx.shadowColor = `hsl(${hue} 100% 70% / 0.7)`; ctx.shadowBlur = 14; }
        ctx.fillStyle = dark ? `hsl(${hue + p.k * 16 - 8} 80% ${58 + p.z * 16}%)` : `hsl(${hue + p.k * 16 - 8} 85% ${86 - p.z * 14}%)`;
        ctx.beginPath(); // pétala em forma de gota com ponta
        ctx.moveTo(0, -s); ctx.bezierCurveTo(s * 0.95, -s * 0.55, s * 0.7, s * 0.75, 0, s); ctx.bezierCurveTo(-s * 0.7, s * 0.75, -s * 0.95, -s * 0.55, 0, -s);
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = dark ? `hsl(${hue} 90% 88% / 0.55)` : `hsl(${hue} 80% 97% / 0.85)`; // nervura
        ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, -s * 0.8); ctx.quadraticCurveTo(s * 0.12, 0, 0, s * 0.85); ctx.stroke();
        ctx.restore();
      }
      ctx.globalAlpha = 1;
      if (dark) for (const f of flies) { // vagalumes
        f.x += Math.sin(t * f.sp + f.ph) * 0.5; f.y += Math.cos(t * f.sp * 1.3 + f.ph) * 0.35;
        const a = 0.4 + Math.sin(t * 2 + f.ph) * 0.4;
        fxGlow(ctx, f.x, f.y, 14, `hsl(52 100% 70% / ${a * 0.5})`);
        ctx.fillStyle = `hsl(52 100% 88% / ${a})`; ctx.fillRect(f.x - 1, f.y - 1, 2, 2);
      }
    };
  },

  // Sexta-feira: painel holográfico completo. Reator girando, radar, leituras de dados, ondas e cantos de moldura.
  hud(w, h) {
    const dots = Array.from({ length: 50 }, () => ({ x: fxRnd(0, w), y: fxRnd(0, h), v: fxRnd(0.2, 0.8), a: fxRnd(0.2, 0.8) }));
    const LINES = ['SYS.CORE', 'NET.LINK', 'AUX.PWR', 'SCAN.AREA', 'VOICE.IN', 'MEM.BANK', 'THERMAL', 'ARC.OUT'];
    return (ctx, t, hue, dark) => {
      const c = (a) => (dark ? `hsl(${hue} 100% 62% / ${a})` : `hsl(${hue} 95% 28% / ${Math.min(1, a * 1.5)})`);
      const o = (a) => (dark ? `hsl(30 100% 60% / ${a})` : `hsl(22 95% 44% / ${Math.min(1, a * 1.4)})`); // detalhes em laranja/dourado
      ctx.globalCompositeOperation = dark ? 'lighter' : 'source-over';
      ctx.lineWidth = 1;
      ctx.strokeStyle = c(0.07); // grade fina, com linha mais forte a cada 4
      ctx.beginPath();
      for (let x = 0; x < w; x += 32) { ctx.moveTo(x, 0); ctx.lineTo(x, h); }
      for (let y = 0; y < h; y += 32) { ctx.moveTo(0, y); ctx.lineTo(w, y); }
      ctx.stroke();
      ctx.strokeStyle = c(0.1); ctx.beginPath();
      for (let x = 0; x < w; x += 128) { ctx.moveTo(x, 0); ctx.lineTo(x, h); }
      for (let y = 0; y < h; y += 128) { ctx.moveTo(0, y); ctx.lineTo(w, y); }
      ctx.stroke();

      const R = Math.min(w, h) * 0.34, cx = w * 0.64, cy = Math.max(R + 40, h * 0.3);
      fxGlow(ctx, cx, cy, R * 1.3, c(dark ? 0.2 + Math.sin(t * 2) * 0.05 : 0.1));
      // radar: setor que gira deixando um rastro
      ctx.save();
      ctx.beginPath(); ctx.arc(cx, cy, R * 1.12, 0, TAU); ctx.clip();
      const sweep = ctx.createConicGradient(t * 1.1, cx, cy);
      sweep.addColorStop(0, c(0.28)); sweep.addColorStop(0.14, c(0)); sweep.addColorStop(1, c(0));
      ctx.fillStyle = sweep; ctx.fillRect(cx - R * 1.2, cy - R * 1.2, R * 2.4, R * 2.4);
      ctx.restore();
      // anéis: contorno com marcas, arcos pontilhados, arcos grossos e triângulo central
      ctx.lineWidth = 1.5; ctx.strokeStyle = c(0.55);
      ctx.beginPath(); ctx.arc(cx, cy, R * 1.1, 0, TAU); ctx.stroke();
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(t * 0.12);
      ctx.beginPath();
      for (let i = 0; i < 72; i++) { const a = (i / 72) * TAU, l = i % 6 ? 6 : 12; ctx.moveTo(Math.cos(a) * R * 1.1, Math.sin(a) * R * 1.1); ctx.lineTo(Math.cos(a) * (R * 1.1 - l), Math.sin(a) * (R * 1.1 - l)); }
      ctx.stroke(); ctx.restore();
      ctx.setLineDash([3, 7]); ctx.strokeStyle = c(0.5);
      ctx.beginPath(); ctx.arc(cx, cy, R * 0.94, -t * 0.3, -t * 0.3 + TAU); ctx.stroke();
      ctx.setLineDash([]);
      ctx.lineWidth = 7; ctx.strokeStyle = c(0.4);
      for (let i = 0; i < 3; i++) { const a = t * 0.5 + (i * TAU) / 3; ctx.beginPath(); ctx.arc(cx, cy, R * 0.78, a, a + 1.5); ctx.stroke(); }
      ctx.lineWidth = 2.5; ctx.strokeStyle = o(0.85);
      ctx.beginPath(); ctx.arc(cx, cy, R * 0.62, -t * 0.9, -t * 0.9 + 1.1); ctx.stroke();
      ctx.beginPath(); ctx.arc(cx, cy, R * 0.62, -t * 0.9 + 3.14, -t * 0.9 + 3.14 + 0.5); ctx.stroke();
      ctx.lineWidth = 2; ctx.strokeStyle = c(0.8);
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(t * 0.35); // triângulo do reator
      ctx.beginPath();
      for (let i = 0; i < 3; i++) { const a = (i / 3) * TAU - 1.5708; ctx[i ? 'lineTo' : 'moveTo'](Math.cos(a) * R * 0.46, Math.sin(a) * R * 0.46); }
      ctx.closePath(); ctx.stroke(); ctx.restore();
      const pulse = 1 + Math.sin(t * 3) * 0.12;
      fxGlow(ctx, cx, cy, R * 0.3 * pulse, dark ? 'hsl(190 100% 85% / 0.85)' : c(0.55));
      ctx.fillStyle = dark ? 'hsl(190 100% 95%)' : c(0.9); ctx.beginPath(); ctx.arc(cx, cy, R * 0.07, 0, TAU); ctx.fill();
      ctx.lineWidth = 1; ctx.strokeStyle = c(0.35); // mira cruzada
      ctx.beginPath(); ctx.moveTo(cx - R * 1.35, cy); ctx.lineTo(cx - R * 1.15, cy); ctx.moveTo(cx + R * 1.15, cy); ctx.lineTo(cx + R * 1.35, cy);
      ctx.moveTo(cx, cy - R * 1.35); ctx.lineTo(cx, cy - R * 1.15); ctx.moveTo(cx, cy + R * 1.15); ctx.lineTo(cx, cy + R * 1.35); ctx.stroke();

      // molduras nos quatro cantos
      ctx.lineWidth = 2; ctx.strokeStyle = c(0.7);
      const m = 12, L = 26;
      ctx.beginPath();
      for (const [x, y, dx, dy] of [[m, m, 1, 1], [w - m, m, -1, 1], [m, h - m, 1, -1], [w - m, h - m, -1, -1]]) { ctx.moveTo(x, y + dy * L); ctx.lineTo(x, y); ctx.lineTo(x + dx * L, y); }
      ctx.stroke();

      // ondas (equalizador) no rodapé e leituras de dados à esquerda
      const bars = Math.floor((w - 48) / 7);
      for (let i = 0; i < bars; i++) {
        const v = (Math.sin(t * 2.2 + i * 0.5) * 0.5 + 0.5) * (Math.sin(t * 0.7 + i * 0.13) * 0.4 + 0.6), bh = 4 + v * 26;
        ctx.fillStyle = i % 9 === 0 ? o(0.75) : c(0.3 + v * 0.3); ctx.fillRect(24 + i * 7, h - 24 - bh, 4, bh);
      }
      ctx.font = '10px ui-monospace, Menlo, monospace'; ctx.textBaseline = 'top';
      const seed = Math.floor(t * 1.5);
      LINES.forEach((name, i) => {
        const y = h * 0.5 + i * 15;
        if (y > h - 70) return;
        const val = Math.floor(fxHash(seed * 0.1 + i) * 99);
        ctx.fillStyle = c(0.55); ctx.fillText(name, 24, y);
        ctx.fillStyle = i === 3 ? o(0.9) : c(0.85); ctx.fillText(`${String(val).padStart(2, '0')}%`, 24 + 76, y);
        ctx.fillStyle = c(0.25); ctx.fillRect(24 + 108, y + 4, 36, 3);
        ctx.fillStyle = i === 3 ? o(0.8) : c(0.7); ctx.fillRect(24 + 108, y + 4, 36 * (val / 99), 3);
      });
      ctx.fillStyle = c(0.8); ctx.fillText(`F.R.I.D.A.Y. ▸ ONLINE${Math.floor(t * 2) % 2 ? ' _' : ''}`, 24, 20);

      for (const d of dots) { // partículas subindo
        d.y -= d.v; if (d.y < -4) { d.y = h + 4; d.x = fxRnd(0, w); }
        ctx.globalAlpha = d.a * (0.6 + Math.sin(t * 2 + d.x) * 0.4);
        ctx.fillStyle = c(0.9); ctx.fillRect(d.x, d.y, 2, 2);
      }
      ctx.globalAlpha = 1;
      const sy = ((t * 80) % (h + 100)) - 50; // linha de varredura
      const sg = ctx.createLinearGradient(0, sy - 36, 0, sy);
      sg.addColorStop(0, c(0)); sg.addColorStop(1, c(0.14));
      ctx.fillStyle = sg; ctx.fillRect(0, sy - 36, w, 36);
      ctx.globalCompositeOperation = 'source-over';
    };
  },

  // Corporativo: grade discreta, gráficos de linha e barras subindo. No escuro, um painel de dados em azul-marinho.
  grid(w, h) {
    const line = (t, k, amp, base) => (x) => base + Math.sin(x / (80 * k) + t * 0.4 * k) * amp + Math.sin(x / (33 * k) - t * 0.25) * amp * 0.4;
    const bars = Array.from({ length: Math.ceil(w / 26) }, (_, i) => ({ ph: i * 0.9, k: fxRnd(0.5, 1) }));
    return (ctx, t, hue, dark) => {
      const ink = (a, l = 40) => (dark ? `hsl(${hue} 85% 68% / ${a})` : `hsl(${hue} 55% ${l}% / ${a})`);
      ctx.strokeStyle = ink(dark ? 0.09 : 0.09);
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = 0; x < w; x += 32) { ctx.moveTo(x, 0); ctx.lineTo(x, h); }
      for (let y = 0; y < h; y += 32) { ctx.moveTo(0, y); ctx.lineTo(w, y); }
      ctx.stroke();
      bars.forEach((b, i) => { // barras de um gráfico no rodapé
        const bh = 10 + (Math.sin(t * 0.6 + b.ph) * 0.5 + 0.5) * b.k * h * 0.2;
        ctx.fillStyle = ink(dark ? 0.12 : 0.09); ctx.fillRect(i * 26 + 4, h - bh, 16, bh);
      });
      [[1, 26, 0.62, 0.2], [1.5, 20, 0.5, 0.12]].forEach(([k, amp, pos, a], i) => {
        const f = line(t + i * 9, k, amp, h * pos);
        ctx.beginPath();
        for (let x = 0; x <= w; x += 6) ctx[x ? 'lineTo' : 'moveTo'](x, f(x));
        ctx.strokeStyle = ink(a + 0.22, 42); ctx.lineWidth = 2;
        if (dark) { ctx.shadowColor = ink(0.8); ctx.shadowBlur = 8; }
        ctx.stroke(); ctx.shadowBlur = 0;
        ctx.lineTo(w, h); ctx.lineTo(0, h); ctx.closePath();
        const g = ctx.createLinearGradient(0, h * pos - amp, 0, h);
        g.addColorStop(0, ink(a * 0.6, 50)); g.addColorStop(1, ink(0, 50));
        ctx.fillStyle = g; ctx.fill();
        for (let x = 40 + i * 20; x < w; x += 110) { // pontos de dados com halo
          ctx.fillStyle = ink(0.2); ctx.beginPath(); ctx.arc(x, f(x), 7, 0, TAU); ctx.fill();
          ctx.fillStyle = ink(0.8, 38); ctx.beginPath(); ctx.arc(x, f(x), 3, 0, TAU); ctx.fill();
        }
      });
    };
  },

  // Clássico: manchas de cor passeando (claro) ou aurora com estrelas (escuro).
  aurora(w, h) {
    const stars = Array.from({ length: 40 }, () => ({ x: fxRnd(0, w), y: fxRnd(0, h * 0.8), ph: fxRnd(0, TAU), s: fxRnd(0.6, 1.8) }));
    return (ctx, t, hue, dark) => {
      if (!dark) {
        [[-40, 0.3, 0.3, 0.13, 0.17], [10, 0.7, 0.35, 0.11, 0.21], [72, 0.5, 0.75, 0.15, 0.15], [30, 0.2, 0.8, 0.09, 0.19]].forEach(([dh, bx, by, sp, ph], i) => {
          const x = w * (bx + Math.sin(t * sp + i) * 0.18), y = h * (by + Math.cos(t * ph + i * 2) * 0.15);
          fxGlow(ctx, x, y, Math.max(w, h) * 0.5, `hsl(${hue + dh} 100% 75% / 0.5)`);
        });
        return;
      }
      ctx.fillStyle = '#fff';
      for (const s of stars) { ctx.globalAlpha = 0.25 + Math.max(0, Math.sin(t + s.ph)) * 0.6; ctx.fillRect(s.x, s.y, s.s, s.s); }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'lighter';
      [[-30, 0.32, 0.9, 0.5], [20, 0.5, 1.2, 0.4], [90, 0.66, 0.7, 0.35]].forEach(([dh, base, sp, amp], i) => { // fitas de luz
        const top = (x) => h * base + Math.sin(x / 90 + t * 0.35 * sp + i * 2) * h * 0.07 * amp * 2 + Math.sin(x / 40 - t * 0.2 + i) * h * 0.02;
        const g = ctx.createLinearGradient(0, h * (base - 0.2), 0, h * (base + 0.25));
        g.addColorStop(0, `hsl(${hue + dh} 90% 60% / 0)`); g.addColorStop(0.45, `hsl(${hue + dh} 90% 60% / 0.34)`); g.addColorStop(1, `hsl(${hue + dh} 90% 60% / 0)`);
        ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(0, h);
        for (let x = 0; x <= w; x += 8) ctx.lineTo(x, top(x));
        ctx.lineTo(w, h); ctx.closePath(); ctx.fill();
      });
      ctx.globalCompositeOperation = 'source-over';
    };
  },
};

let fxTimer = null;
// Liga (name) ou desliga (null) o fundo animado no <canvas id="matrix">.
function runFx(name, getHue, dark = false) {
  clearInterval(fxTimer);
  const c = document.getElementById('matrix');
  if (!c || !FX_DRAW[name]) return;
  let w = 0, h = 0, draw = null;
  const frame = (t) => {
    if (c.clientWidth !== w || c.clientHeight !== h) { // também refaz se a janela mudar de tamanho
      w = c.width = c.clientWidth; h = c.height = c.clientHeight;
      draw = FX_DRAW[name](w, h);
    }
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, w, h);
    draw(ctx, t, getHue(), dark);
  };
  frame(0);
  // shortcut: quem pede menos movimento fica com o primeiro quadro parado
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const t0 = performance.now();
    fxTimer = setInterval(() => frame((performance.now() - t0) / 1000), 33);
  }
}
