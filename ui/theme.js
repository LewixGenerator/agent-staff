// Tema: a paleta inteira sai de um tom (--h no style.css). 260 = o violeta original.
const DEFAULT_HUE = 260;
const HUES = [
  [260, 'Violeta'], [215, 'Azul'], [180, 'Turquesa'], [145, 'Verde'], [30, 'Laranja'], [345, 'Rosa'],
];

// Luminância relativa (WCAG) de hsl(h 100% l%).
function lum(h, l) {
  const k = (n) => (n + h / 30) % 12;
  const a = Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  const lin = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(f(0)) + 0.7152 * lin(f(8)) + 0.0722 * lin(f(4));
}

// Texto sobre o degradê (mesmos 3 tons do --grad no style.css): branco ou escuro, o que tiver mais contraste no pior trecho.
function onGrad(h) {
  const L = [[h - 38, 0.68], [h, 0.71], [h + 67, 0.73]].map(([x, l]) => lum(((x % 360) + 360) % 360, l));
  const white = 1.05 / (Math.min(...L) + 0.05);
  const dark = (Math.min(...L) + 0.05) / 0.065; // #1e1b3a ≈ luminância 0.015
  return white >= dark ? '#fff' : '#1e1b3a';
}

function applyHue(h) {
  const hue = Number.isInteger(h) ? h : DEFAULT_HUE;
  const root = document.documentElement.style;
  root.setProperty('--h', hue);
  root.setProperty('--on-grad', onGrad(hue));
}

// Tom dominante de pixels RGBA: histograma de 36 faixas pesado pela saturação.
// Ignora transparente (cantos do recorte), cinzas, quase preto e quase branco. null = foto sem cor.
function dominantHue(px) {
  const bins = new Array(36).fill(0);
  const sums = new Array(36).fill(0);
  let total = 0;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] < 128) continue;
    const r = px[i] / 255, g = px[i + 1] / 255, b = px[i + 2] / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    const l = (max + min) / 2;
    const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
    if (s < 0.2 || l < 0.12 || l > 0.92) continue;
    let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h = (h * 60 + 360) % 360;
    const k = Math.floor(h / 10);
    bins[k] += s;
    sums[k] += h * s;
    total += s;
  }
  const k = bins.indexOf(Math.max(...bins));
  if (total < 1 || bins[k] === 0) return null; // shortcut: menos de ~1 pixel "colorido" equivalente
  return Math.round(sums[k] / bins[k]) % 360;
}

// No navegador: data URL do avatar → tom dominante (ou null).
async function hueFromImage(src) {
  const img = new Image();
  img.src = src;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = c.height = 48; // pequeno basta e é rápido
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0, 48, 48);
  return dominantHue(ctx.getImageData(0, 0, 48, 48).data);
}

// ---------- tema completo: modo escuro + fundo (cor, chuva de código ou imagem/GIF) ----------
// Fundos animados (fx.js) e chuva de código: cor de base de cada um no modo claro e no escuro (todos têm os dois).
const FX_BASE = {
  petals: { light: '#fde8f1', dark: '#190d22' }, hud: { light: '#e8f4fd', dark: '#05101b' },
  grid: { light: '#e8edf5', dark: '#0b1322' }, aurora: { light: '#f6f3ff', dark: '#0a0a1d' },
  matrix: { light: '#eef9f1', dark: '#000000' },
};
const BGS = ['none', 'color', 'image', ...Object.keys(FX_BASE)];
const THEME_DEFAULT = { dark: false, bg: 'none', color: '#e8edf5', veil: 45, giphyKey: '' };
// Temas prontos: um clique ajusta cor, fundo e avatar (`avatar` = chave em AVATARS, avatars.js). `dark` é só o modo sugerido:
// todos funcionam nos dois modos, e quem já escolheu claro/escuro mantém a escolha.
const PRESETS = [
  { id: 'classico', label: 'Clássico', hint: 'Aurora suave', avatar: 'classico', hue: DEFAULT_HUE, theme: { dark: false, bg: 'aurora' } },
  { id: 'corporativo', label: 'Corporativo', hint: 'Painel de dados', avatar: 'corporativo', hue: 215, theme: { dark: false, bg: 'grid' } },
  { id: 'delicado', label: 'Delicado', hint: 'Jardim de pétalas', avatar: 'delicado', hue: 345, theme: { dark: false, bg: 'petals' } },
  { id: 'hacker', label: 'Hacker', hint: 'Chuva de código', avatar: 'hacker', hue: 145, theme: { dark: true, bg: 'matrix', veil: 50 } },
  { id: 'sexta', label: 'Sexta-feira', hint: 'Painel holográfico', avatar: 'sexta', hue: 195, theme: { dark: true, bg: 'hud' } },
];

// Valida o que vem da janela: o arquivo de configuração só guarda valores conhecidos.
function cleanTheme(t) {
  const d = THEME_DEFAULT;
  return {
    dark: t?.dark === true,
    bg: BGS.includes(t?.bg) ? t.bg : d.bg,
    color: typeof t?.color === 'string' && /^#[0-9a-f]{6}$/i.test(t.color) ? t.color : d.color,
    veil: Number.isInteger(t?.veil) ? Math.min(90, Math.max(0, t.veil)) : d.veil,
    giphyKey: typeof t?.giphyKey === 'string' && /^[\w-]{8,64}$/.test(t.giphyKey) ? t.giphyKey : '',
  };
}

// Aplica na janela. `image`: data URL do fundo escolhido (ou null).
function applyTheme(theme, image = null) {
  const t = cleanTheme(theme);
  const root = document.documentElement;
  const bg = t.bg === 'image' && !image ? 'none' : t.bg;
  root.classList.toggle('dark', t.dark);
  root.dataset.bg = bg;
  const fx = FX_BASE[bg];
  root.style.setProperty('--bg-color', t.bg === 'color' ? t.color : fx ? fx[t.dark ? 'dark' : 'light'] : '#000');
  const img = document.getElementById('bg-img'); // <img> e não CSS: imagem/GIF grande dentro de uma variável de estilo não aparece
  if (image) img.src = image; else img.removeAttribute('src');
  // a camada de cor por cima mantém o texto legível sobre qualquer fundo
  root.style.setProperty('--veil', `${t.dark ? '8, 10, 22' : '255, 255, 255'}`);
  root.style.setProperty('--veil-a', bg === 'matrix' || bg === 'image' ? t.veil / 100 : 0);
  matrixRain(bg === 'matrix', t.dark);
  runFx(fx ? bg : null, () => Number(root.style.getPropertyValue('--h')) || DEFAULT_HUE, t.dark);
}

let rain = null;
function matrixRain(on, dark = true) {
  clearInterval(rain);
  const c = document.getElementById('matrix');
  if (!on || !c) return;
  c.width = c.clientWidth; // o fundo já está visível (data-bg), então tem tamanho
  c.height = c.clientHeight;
  const ctx = c.getContext('2d');
  const chars = 'アイウエオカキクケコサシスセソ0123456789ﾊﾋﾌﾍﾎ<>/{}=+*';
  const drops = Array.from({ length: Math.ceil(c.width / 14) }, () => Math.random() * -40);
  const frame = () => {
    ctx.fillStyle = dark ? 'rgba(0, 0, 0, 0.1)' : 'rgba(238, 249, 241, 0.14)';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.fillStyle = `hsl(${getComputedStyle(document.documentElement).getPropertyValue('--h')} ${dark ? '100% 60%' : '90% 26%'})`;
    ctx.font = '14px monospace';
    drops.forEach((y, i) => {
      ctx.fillText(chars[Math.floor(Math.random() * chars.length)], i * 14, y * 14);
      drops[i] = y * 14 > c.height && Math.random() > 0.975 ? 0 : y + 1;
    });
  };
  // shortcut: quem pede menos movimento fica com o fundo preto parado; upgrade: sorteio de letras estático
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) rain = setInterval(frame, 70);
}

if (typeof module === 'object') module.exports = { FX_BASE, onGrad, dominantHue, DEFAULT_HUE, HUES, cleanTheme, PRESETS, THEME_DEFAULT };
