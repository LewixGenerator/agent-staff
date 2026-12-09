// Avatares e prévias dos temas prontos (id = id do tema em PRESETS), cada um em versão clara e escura: AVATARS[id](dark) → SVG.
// Ficam como texto (e não como arquivos) para o recorte redondo poder lê-los sem bloqueio do navegador.
const AV = (body) => `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">${body}</svg>`;
const grad = (id, a, b, r) => `<${r ? 'radialGradient' : 'linearGradient'} id="${id}"${r ? '' : ' x1="0" y1="0" x2="1" y2="1"'}><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></${r ? 'radialGradient' : 'linearGradient'}>`;
const star = (x, y, s, fill, op = 1) => `<path d="M${x} ${y - s}Q${x} ${y} ${x + s} ${y}Q${x} ${y} ${x} ${y + s}Q${x} ${y} ${x - s} ${y}Q${x} ${y} ${x} ${y - s}z" fill="${fill}" opacity="${op}"/>`;
const glyph = (s, i) => s[i % s.length].replace('<', '&lt;').replace('>', '&gt;'); // < e > soltos quebram o SVG
const BLUR = (id, n) => `<filter id="${id}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${n}"/></filter>`;

const AVATARS = {
  classico: (d) => AV(`<defs>${d ? grad('g', '#34288a', '#12093a') : grad('g', '#7f63ee', '#e0a0f8')}${BLUR('b', 9)}</defs><rect width="256" height="256" fill="url(#g)"/>`
    + `<circle cx="200" cy="60" r="70" fill="#fff" opacity="${d ? 0.05 : 0.18}"/><circle cx="50" cy="220" r="80" fill="#fff" opacity="${d ? 0.04 : 0.14}"/>`
    + `<g filter="url(#b)">${star(128, 128, 84, d ? '#a98bff' : '#fff')}</g>${star(128, 128, 78, '#fff')}`
    + `${star(196, 70, 20, '#fff', 0.9)}${star(64, 188, 15, '#fff', 0.8)}${star(205, 190, 9, '#fff', 0.7)}${star(58, 70, 8, '#fff', 0.6)}`),

  corporativo: (d) => AV(`<defs>${d ? grad('g', '#1b2c4e', '#0b1424') : grad('g', '#f2f6fc', '#c4d5ee')}${grad('s', d ? '#4a74c4' : '#2d5aa6', d ? '#2c4c8a' : '#173a72')}</defs><rect width="256" height="256" fill="url(#g)"/>`
    + `<g fill="${d ? '#6fa2ff' : '#2f5fa8'}" opacity="${d ? 0.22 : 0.14}"><rect x="22" y="110" width="30" height="146"/><rect x="58" y="80" width="34" height="176"/><rect x="164" y="96" width="34" height="160"/><rect x="204" y="130" width="30" height="126"/></g>`
    + `<path d="M52 256c4-48 34-70 76-70s72 22 76 70z" fill="url(#s)"/><path d="M104 190l24 30 24-30-8-10h-32z" fill="#fff"/><path d="M122 200h12l5 40-11 10-11-10z" fill="${d ? '#38d6ff' : '#2f6fe0'}"/>`
    + `<rect x="114" y="160" width="28" height="30" rx="8" fill="#e9bf9c"/><ellipse cx="128" cy="124" rx="38" ry="44" fill="#f1cfae"/>`
    + `<path d="M88 118c-4-40 20-58 44-58s46 14 40 58c-6-20-18-30-40-30s-34 12-44 30z" fill="${d ? '#8aa0c8' : '#2b3550'}"/>`),

  delicado: (d) => AV(`<defs>${d ? grad('g', '#4a2250', '#150b20', 1) : grad('g', '#ffeaf3', '#f6b3d0', 1)}${grad('p', d ? '#ffb3d6' : '#ffd0e4', d ? '#e0569a' : '#ee6fa6')}${grad('q', d ? '#ff8fc2' : '#ff9cc4', d ? '#b02a74' : '#d9468a')}${BLUR('b', 8)}</defs><rect width="256" height="256" fill="url(#g)"/>`
    + (d ? '<g filter="url(#b)"><circle cx="128" cy="128" r="70" fill="#ff5fae" opacity=".55"/></g>' : '')
    + `<g transform="translate(128 128)">${[0, 45, 90, 135, 180, 225, 270, 315].map((a) => `<ellipse cx="0" cy="-52" rx="24" ry="48" fill="url(#p)" transform="rotate(${a})"/>`).join('')}`
    + `${[22, 67, 112, 157, 202, 247, 292, 337].map((a) => `<ellipse cx="0" cy="-34" rx="17" ry="32" fill="url(#q)" transform="rotate(${a})"/>`).join('')}`
    + `<circle r="20" fill="#ffd76e"/><circle r="20" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="3"/>${[[-7, -5], [6, -8], [8, 6], [-5, 8], [0, 0]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.4" fill="#d9962e"/>`).join('')}</g>`
    + `${star(48, 52, 14, d ? '#ffe9a6' : '#fff', 0.95)}${star(212, 70, 10, d ? '#ffe9a6' : '#fff', 0.85)}${star(206, 206, 15, d ? '#ffe9a6' : '#fff', 0.9)}${star(46, 204, 8, d ? '#ffe9a6' : '#fff', 0.7)}`),

  hacker: (d) => AV(`<defs><radialGradient id="e"><stop offset="0" stop-color="#7dffb0"/><stop offset="1" stop-color="#18c964"/></radialGradient>${BLUR('b', 4)}</defs><rect width="256" height="256" fill="${d ? '#030b06' : '#e4f5e9'}"/>`
    + `<g fill="${d ? '#2dff7a' : '#1a7a3e'}" font-family="monospace" font-size="15" opacity="${d ? 0.5 : 0.4}">${Array.from({ length: 9 }, (_, i) => `<text x="${14 + i * 28}" y="${24 + (i * 37) % 60}">${glyph('01<>/{}ｱ1', i)}</text><text x="${14 + i * 28}" y="${44 + (i * 37) % 60}" opacity=".6">${glyph('1ｱ0}/><{0', i)}</text><text x="${14 + i * 28}" y="${238 - (i * 29) % 40}" opacity=".7">${glyph('0{1/<>ｱ}', i)}</text>`).join('')}</g>`
    + `<path d="M128 40c-52 0-84 40-84 96v120h168V136c0-56-32-96-84-96z" fill="${d ? '#0c1f14' : '#0e2a18'}" stroke="#2dff7a" stroke-width="5"/>`
    + `<path d="M72 256c0-44 24-64 56-64s56 20 56 64z" fill="${d ? '#0c1f14' : '#0e2a18'}" stroke="#2dff7a" stroke-width="3" opacity=".9"/>`
    + `<ellipse cx="128" cy="126" rx="46" ry="54" fill="#000"/><g filter="url(#b)"><ellipse cx="108" cy="122" rx="9" ry="5" fill="#2dff7a"/><ellipse cx="148" cy="122" rx="9" ry="5" fill="#2dff7a"/></g>`
    + `<ellipse cx="108" cy="122" rx="8" ry="4" fill="url(#e)"/><ellipse cx="148" cy="122" rx="8" ry="4" fill="url(#e)"/><path d="M104 152q24 14 48 0" stroke="#2dff7a" stroke-width="3" fill="none" stroke-linecap="round" opacity=".8"/>`),

  sexta: (d) => {
    const line = d ? '#38e0ff' : '#0b5a8c', hot = d ? '#ff9d42' : '#e2670f';
    const ticks = Array.from({ length: 48 }, (_, i) => `<line x1="128" y1="${i % 4 ? 26 : 22}" x2="128" y2="32" transform="rotate(${i * 7.5} 128 128)"/>`).join('');
    return AV(`<defs>${d ? grad('g', '#0b2236', '#030b14', 1) : grad('g', '#f4fbff', '#b8dcf3', 1)}${grad('c', d ? '#eaffff' : '#ffffff', d ? '#1fc8f0' : '#18a6d6', 1)}${BLUR('b', 7)}</defs><rect width="256" height="256" fill="url(#g)"/>`
      + `<g stroke="${line}" fill="none" opacity="${d ? 0.12 : 0.1}">${Array.from({ length: 8 }, (_, i) => `<path d="M${i * 36} 0V256M0 ${i * 36}H256"/>`).join('')}</g>`
      + `<g filter="url(#b)"><circle cx="128" cy="128" r="${d ? 46 : 30}" fill="${d ? '#38e0ff' : '#ffffff'}" opacity="${d ? 0.8 : 0.9}"/></g>`
      + `<g stroke="${line}" fill="none"><circle cx="128" cy="128" r="100" stroke-width="2.5" opacity=".9"/><g stroke-width="2" opacity=".75">${ticks}</g>`
      + `<circle cx="128" cy="128" r="82" stroke-width="9" stroke-dasharray="46 20" opacity=".55"/><circle cx="128" cy="128" r="66" stroke-width="2" opacity=".8"/>`
      + `<path d="M128 78l43 74h-86z" stroke-width="5" stroke-linejoin="round" opacity=".95"/></g>`
      + `<circle cx="128" cy="128" r="94" fill="none" stroke="${hot}" stroke-width="5" stroke-dasharray="60 530" stroke-linecap="round"/><circle cx="128" cy="128" r="94" fill="none" stroke="${hot}" stroke-width="5" stroke-dasharray="40 550" stroke-dashoffset="-300" stroke-linecap="round"/>`
      + `<circle cx="128" cy="128" r="26" fill="url(#c)"/><circle cx="128" cy="128" r="26" fill="none" stroke="${line}" stroke-width="3"/>`);
  },
};

// Prévia de cada tema para o cartão: PREVIEWS[id](dark) → SVG 160x100 que preenche o cartão.
const PV = (body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 100" preserveAspectRatio="xMidYMid slice">${body}</svg>`;
const rainCols = (fill) => `<g fill="${fill}" font-family="monospace" font-size="10">${Array.from({ length: 14 }, (_, i) => `<text x="${6 + i * 11}" y="${14 + (i * 23) % 70}" opacity="${0.3 + (i % 4) * 0.2}">${glyph('01<>{}/ア', i)}</text><text x="${6 + i * 11}" y="${28 + (i * 23) % 70}" opacity="${0.15 + (i % 3) * 0.2}">${glyph('ｱ10{}</>', i)}</text>`).join('')}</g>`;
const petalPv = (x, y, k, a, f1, f2) => `<g transform="translate(${x} ${y}) rotate(${a}) scale(${k})"><path d="M0-10C8-6 7 6 0 10C-7 6-8-6 0-10z" fill="${f1}"/><path d="M0-10C3-4 3 4 0 10" stroke="${f2}" fill="none" stroke-width=".8"/></g>`;
const PREVIEWS = {
  classico: (d) => PV(`<defs><linearGradient id="a" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${d ? '#2a2070' : '#eaf0ff'}"/><stop offset=".55" stop-color="${d ? '#1a1250' : '#f1e9ff'}"/><stop offset="1" stop-color="${d ? '#120a38' : '#ffeaf6'}"/></linearGradient></defs>`
    + `<rect width="160" height="100" fill="url(#a)"/><circle cx="130" cy="18" r="32" fill="${d ? '#8f7bff' : '#9b8cff'}" opacity="${d ? 0.3 : 0.28}"/><circle cx="20" cy="95" r="36" fill="${d ? '#d46bd0' : '#ff9bd0'}" opacity="${d ? 0.22 : 0.3}"/><circle cx="84" cy="52" r="22" fill="${d ? '#6bd5ff' : '#8fd8ff'}" opacity=".2"/>`
    + `${star(52, 22, 5, d ? '#cfc2ff' : '#b9a8ff', 0.9)}${star(100, 80, 4, d ? '#cfc2ff' : '#b9a8ff', 0.8)}${star(146, 62, 3, d ? '#fff' : '#b9a8ff', 0.7)}`),
  corporativo: (d) => PV(`<rect width="160" height="100" fill="${d ? '#0c1424' : '#e8edf5'}"/><rect width="160" height="8" fill="${d ? '#3b6fd0' : '#2f5fa8'}"/>`
    + `<g stroke="${d ? '#6fa2ff' : '#2f5fa8'}" opacity="${d ? 0.16 : 0.12}"><path d="M0 30h160M0 50h160M0 70h160M0 90h160M40 8v92M80 8v92M120 8v92"/></g>`
    + `<g fill="${d ? '#4d86ff' : '#2f5fa8'}" opacity="${d ? 0.55 : 0.3}"><rect x="110" y="72" width="8" height="20"/><rect x="122" y="62" width="8" height="30"/><rect x="134" y="52" width="8" height="40"/><rect x="146" y="42" width="8" height="50"/></g>`
    + `<path d="M0 78C30 70 50 84 80 62S130 48 160 30" fill="none" stroke="${d ? '#38d6ff' : '#2f6fe0'}" stroke-width="2"/>`),
  delicado: (d) => PV(`<defs><radialGradient id="a" cx=".8" cy=".1" r=".9"><stop offset="0" stop-color="${d ? '#5a2a60' : '#ffd6e8'}"/><stop offset="1" stop-color="${d ? '#170c22' : '#fde8f1'}"/></radialGradient></defs><rect width="160" height="100" fill="url(#a)"/>`
    + `<g opacity="${d ? 0.5 : 0.35}" fill="${d ? '#ff7fc0' : '#fff'}"><circle cx="30" cy="30" r="14"/><circle cx="120" cy="80" r="18"/><circle cx="90" cy="20" r="8"/></g>`
    + [[140, 18, 1.3, 30], [26, 82, 1.5, -20], [118, 76, 1, 60], [74, 14, .8, 10], [148, 54, .9, -40], [58, 52, 1.1, 75], [96, 46, .7, -10]].map(([x, y, k, a]) => petalPv(x, y, k, a, d ? '#ff9fcf' : '#f6a5c4', d ? '#ffd2ea' : '#fff')).join('')
    + `${star(40, 20, 4, d ? '#ffe9a6' : '#ffd76e', 0.95)}${star(132, 40, 3, d ? '#ffe9a6' : '#ffd76e', 0.9)}${star(70, 84, 3, d ? '#ffe9a6' : '#ffd76e', 0.8)}`),
  hacker: (d) => PV(`<rect width="160" height="100" fill="${d ? '#000' : '#e4f5e9'}"/>${rainCols(d ? '#2dff7a' : '#1a7a3e')}`),
  sexta: (d) => {
    const l = d ? '#38e0ff' : '#0b5a8c', o = d ? '#ff9d42' : '#e2670f';
    return PV(`<defs><radialGradient id="a" cx=".72" cy=".5" r=".7"><stop offset="0" stop-color="${d ? '#0f3550' : '#ffffff'}"/><stop offset="1" stop-color="${d ? '#04101c' : '#bfe0f5'}"/></radialGradient></defs><rect width="160" height="100" fill="url(#a)"/>`
      + `<g stroke="${l}" opacity="${d ? 0.14 : 0.12}"><path d="M0 20h160M0 40h160M0 60h160M0 80h160M20 0v100M60 0v100M100 0v100M140 0v100"/></g>`
      + `<g fill="none" stroke="${l}"><circle cx="116" cy="50" r="42" opacity=".5"/><circle cx="116" cy="50" r="32" stroke-width="3" stroke-dasharray="14 6" opacity=".7"/><circle cx="116" cy="50" r="22" opacity=".8"/><path d="M116 38l10 17h-20z" stroke-width="1.5"/>`
      + `<path d="M6 12v-6h8M154 12v-6h-8M6 88v6h8M154 88v6h-8" opacity=".8"/></g>`
      + `<path d="M116 8a42 42 0 0 1 36 21" stroke="${o}" stroke-width="2.5" fill="none" stroke-linecap="round"/><circle cx="116" cy="50" r="6" fill="${d ? '#d6fbff' : '#1fa6d6'}"/>`
      + `<g fill="${l}" opacity=".7">${[0, 1, 2, 3, 4, 5, 6].map((i) => `<rect x="${10 + i * 5}" y="${82 - (4 + (i * 7) % 12)}" width="3" height="${4 + (i * 7) % 12}"/>`).join('')}</g>`);
  },
};
const svgUrl = (s) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(s)}`;
const avatarUrl = (id, dark) => svgUrl(AVATARS[id](dark));
const previewUrl = (id, dark) => svgUrl(PREVIEWS[id](dark));

// Rosto de cada ajudante (id p1…p12, ver src/personas.js) no fundo da cor dele: parece gente num grupo, não um ícone.
// Id desconhecido (ex.: ícone de conversa antiga) vira um dos 12 rostos, sempre o mesmo.
const SKINS = ['#f6d3b8', '#e2ad8c', '#b97c58', '#7d4b33'];
const HAIRS = ['#2b1d14', '#6b3f22', '#b5652d', '#e0b04a', '#1d1d24', '#9a9aa6'];
function faceSvg(id, bg = '#8b5cf6') {
  const i = /^p([1-9]|1[0-2])$/.test(id) ? Number(id.slice(1)) - 1 : [...String(id)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % 12;
  const skin = SKINS[i % 4], hair = HAIRS[(i * 7) % 6], style = Math.floor(i / 3) % 4;
  const top = [
    'M19 29c0-10 6-15 13-15s13 5 13 15c-3-5-8-7-13-7s-10 2-13 7z', // curto
    'M18 30c0-11 6-16 14-16s14 5 14 16c-4-3-6-8-7-10-4 4-12 6-21 10z', // franja
    '', // cacheado (círculos abaixo)
    'M19 28c0-9 6-14 13-14s13 5 13 14c-3-4-8-6-13-6s-10 2-13 6z', // coque
  ][style];
  return AV(`<svg viewBox="0 0 64 64" width="256" height="256"><circle cx="32" cy="32" r="32" fill="${bg}"/>`
    + (style === 1 || style === 3 ? `<path d="M17 31c0-11 6-18 15-18s15 7 15 18v13H17z" fill="${hair}"/>` : '') // cabelo comprido atrás
    + `<path d="M11 64c2-11 10-17 21-17s19 6 21 17z" fill="#fff" opacity=".9"/><rect x="28" y="40" width="8" height="8" rx="3" fill="${skin}"/>`
    + `<circle cx="32" cy="30" r="12.5" fill="${skin}"/>`
    + (style === 2 ? [[21, 22], [25, 17.5], [32, 16], [39, 17.5], [43, 22]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="5.2" fill="${hair}"/>`).join('') : `<path d="${top}" fill="${hair}"/>`)
    + (style === 3 ? `<circle cx="32" cy="13" r="5" fill="${hair}"/>` : '')
    + `<circle cx="27.5" cy="31" r="1.6" fill="#2b2b2b"/><circle cx="36.5" cy="31" r="1.6" fill="#2b2b2b"/>`
    + `<path d="M28.5 36q3.5 2.6 7 0" stroke="#2b2b2b" stroke-width="1.6" fill="none" stroke-linecap="round"/>`
    + (i % 5 === 2 ? '<g fill="none" stroke="#2b2b2b" stroke-width="1.2"><circle cx="27.5" cy="31" r="3.6"/><circle cx="36.5" cy="31" r="3.6"/><path d="M31.1 31h1.8"/></g>' : '')
    + '</svg>');
}
const faceUrl = (id, bg) => svgUrl(faceSvg(id, bg));

if (typeof module === 'object') module.exports = { AVATARS, PREVIEWS, faceSvg };
