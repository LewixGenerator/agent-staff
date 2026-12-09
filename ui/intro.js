// Abertura: só quando o app abre (o processo principal manda ?intro=1 na primeira janela), nunca ao trocar o
// formato da janela. Poeira de luz converge, a esfera surge com uma onda, o nome aparece letra a letra e a tela
// se abre em círculo a partir da esfera. Toque ou tecla pula. Com "reduzir movimento" do Mac, não aparece.
// A camada entra no DOM já aqui (antes da primeira pintura), para o app não piscar por baixo.
const introBox = (() => {
  if (new URLSearchParams(location.search).get('intro') !== '1' || matchMedia('(prefers-reduced-motion: reduce)').matches) return null;
  const box = document.createElement('div');
  box.className = 'intro';
  box.setAttribute('aria-hidden', 'true'); // enfeite: leitores de tela vão direto para o app
  box.innerHTML = '<canvas></canvas><div class="intro-stage"><div class="intro-pop"><span class="intro-ring"></span><span class="intro-ring"></span>'
    + '<div class="orb"><img alt="" hidden></div></div><p class="intro-name"></p><p class="intro-sub"></p></div>';
  document.querySelector('.app').append(box);
  return box;
})();

// name: nome do assistente; sub: saudação; avatar: imagem (data URL) ou null; hue: tom do tema.
function playIntro({ name, sub, avatar, hue }) {
  const box = introBox;
  if (!box || box.dataset.played) return;
  box.dataset.played = '1';
  const full = Math.PI * 2;
  const img = box.querySelector('img');
  if (avatar) { img.src = avatar; img.hidden = false; }
  box.querySelector('.intro-name').replaceChildren(...[...name].map((ch, i) => {
    const s = document.createElement('span');
    s.textContent = ch;
    s.style.setProperty('--i', i);
    return s;
  }));
  box.querySelector('.intro-sub').textContent = sub;

  // centro da esfera: de onde a poeira converge e a tela se abre
  const w = box.clientWidth;
  const h = box.clientHeight;
  const b = box.getBoundingClientRect();
  const o = box.querySelector('.orb').getBoundingClientRect();
  const cx = o.left + o.width / 2 - b.left;
  const cy = o.top + o.height / 2 - b.top;
  box.style.setProperty('--cx', `${cx}px`);
  box.style.setProperty('--cy', `${cy}px`);

  const cv = box.querySelector('canvas');
  const ctx = cv.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  cv.width = w * dpr;
  cv.height = h * dpr;
  ctx.scale(dpr, dpr);
  const HIT = 650; // ms: a poeira chega e a esfera surge (igual ao atraso de .intro-pop no CSS)
  const far = Math.hypot(w, h) * 0.6;
  const dust = Array.from({ length: 110 }, () => ({
    a: Math.random() * full, r: far * (0.5 + Math.random() * 0.7), delay: Math.random() * 260,
    spin: (Math.random() - 0.5) * 3, size: 0.7 + Math.random() * 1.8, hue: hue + Math.random() * 120 - 60,
  }));
  const sparks = Array.from({ length: 70 }, () => ({
    a: Math.random() * full, v: 70 + Math.random() * Math.max(w, h) * 0.5, size: 0.6 + Math.random() * 1.7, hue: hue + Math.random() * 90 - 45,
  }));
  const dot = (x, y, r, hh, alpha) => {
    ctx.fillStyle = `hsl(${hh} 100% 74% / ${alpha})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, full);
    ctx.fill();
  };
  let start = null;
  let raf = 0;
  const frame = (now) => {
    start ??= now;
    const t = now - start;
    // apaga só um pouco o quadro anterior: cada ponto deixa um rastro
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = 'rgba(0, 0, 0, 0.2)';
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'lighter';
    for (const p of dust) {
      const k = (t - p.delay) / (HIT - p.delay);
      if (k <= 0 || k >= 1) continue;
      const e = k * k * k; // acelera ao chegar perto
      const r = p.r * (1 - e);
      const a = p.a + p.spin * e;
      dot(cx + Math.cos(a) * r, cy + Math.sin(a) * r, p.size * (0.5 + e), p.hue, 0.35 + 0.65 * e);
    }
    const k = (t - HIT) / 1100;
    if (k > 0 && k < 1) {
      const d = 1 - (1 - k) ** 3; // a explosão freia
      for (const s of sparks) dot(cx + Math.cos(s.a) * s.v * d, cy + Math.sin(s.a) * s.v * d, s.size * (1 - k) + 0.3, s.hue, 1 - k);
    }
    if (t < HIT + 1500) raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
  box.classList.add('go');

  let left = false;
  const leave = () => {
    if (left) return;
    left = true;
    clearTimeout(timer);
    window.removeEventListener('keydown', leave);
    box.classList.add('out');
    setTimeout(() => { cancelAnimationFrame(raf); box.remove(); }, 800);
  };
  const timer = setTimeout(leave, 2600);
  box.addEventListener('pointerdown', leave);
  window.addEventListener('keydown', leave);
}
