// Mapa do projeto na página do projeto: criar com um toque e explorar. Mostra o desenho (arquivos ligados
// entre si), as áreas, os arquivos centrais e quanto se lê com e sem o mapa. Os dados vêm de src/code-map.js.
const MAP_COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2']; // validadas (daltonismo)
const MAP_OTHER = '#8f8ca8';
const MAP_MAX_NODES = 300; // shortcut: o desenho calcula todos contra todos; acima disso fica pesado (a lista mostra tudo)
const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const compact = (n) => (n >= 1000 ? `${(n / 1000).toLocaleString('pt-BR', { maximumFractionDigits: n >= 10000 ? 0 : 1 })} mil` : String(n));
const plural = (n, one, many) => `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`;
const fileName = (p) => p.slice(p.lastIndexOf('/') + 1);

function mapSection(p) {
  const box = el('section', { class: 'map-box', 'aria-live': 'polite' });
  const ask = async (channel) => {
    const data = await api.invoke(channel, p.path);
    if (box.isConnected) show(data);
  };
  const create = async () => {
    box.replaceChildren(mapHero(true));
    try { await ask('map:build'); } catch (e) { show(null); toast(errText(e)); }
  };
  const show = (data) => {
    if (!data) return box.replaceChildren(mapHero(false, create));
    if (!data.files.length) return box.replaceChildren(empty('folder', 'Não achei código para mapear', 'Esse projeto não tem arquivos de programação que eu saiba ler.'));
    box.replaceChildren(...mapReady(p, data, { create, removed: () => show(null) }));
  };
  box.append(el('p', { class: 'hint', text: 'Procurando o mapa…' }));
  ask('map:get').catch((e) => box.replaceChildren(mapHero(false, create), el('p', { class: 'hint', text: errText(e) })));
  return box;
}

// Convite (e a espera): uma constelação que se desenha sozinha.
function mapHero(busy, create) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 240 120');
  svg.setAttribute('aria-hidden', 'true');
  const pts = [[120, 60, 13], [62, 34, 8], [52, 88, 7], [180, 30, 9], [192, 86, 8], [22, 56, 4], [118, 14, 5], [124, 106, 5], [222, 54, 4]];
  const links = [[0, 1], [0, 2], [0, 3], [0, 4], [1, 5], [2, 5], [0, 6], [0, 7], [3, 8], [4, 8], [1, 6]];
  const add = (tag, attrs, i) => {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    n.style.animationDelay = `${i * 0.12}s`;
    svg.append(n);
  };
  links.forEach(([a, b], i) => add('line', { x1: pts[a][0], y1: pts[a][1], x2: pts[b][0], y2: pts[b][1], pathLength: 1 }, i));
  pts.forEach(([x, y, r], i) => add('circle', { cx: x, cy: y, r, fill: MAP_COLORS[i % MAP_COLORS.length] }, i));
  const steps = [['file', 'Leio os arquivos'], ['sparkles', 'Desenho o mapa'], ['search', 'Consulto antes de responder']];
  return el('div', { class: `map-hero${busy ? ' busy' : ''}` },
    svg,
    el('h3', { text: busy ? 'Desenhando o mapa…' : 'Mapa do projeto' }),
    !busy && el('p', { text: 'Eu estudo o projeto uma vez. Depois sei onde cada coisa está e procuro direto, para ler só o necessário.' }),
    !busy && el('ol', { class: 'map-steps' }, ...steps.map(([ic, text]) => el('li', {}, el('span', { class: 'v-icon', html: icon(ic) }), el('span', { text })))),
    !busy && el('button', { type: 'button', class: 'primary small', html: `${icon('sparkles')} Criar o mapa`, onclick: create }),
    !busy && el('small', { class: 'muted', text: 'Leva segundos. Não usa IA e não muda nada no projeto.' }));
}

// Número que sobe até o valor.
function countUp(n) {
  const b = el('b', { text: compact(calm() ? n : 0) });
  if (calm()) return b;
  const start = performance.now();
  const step = (now) => {
    const t = Math.min(1, Math.max(0, now - start) / 900);
    b.textContent = compact(Math.round(n * (1 - (1 - t) ** 3)));
    if (t < 1 && (b.isConnected || t < 0.1)) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
  return b;
}

// Barras comparando valores; onPick torna cada linha um botão.
function mapBars(rows, onPick) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return el('div', { class: 'map-bars' }, ...rows.map((r, i) => {
    const fill = el('span', { class: 'map-bar-fill' });
    fill.style.width = `${Math.max(1.5, (100 * r.value) / max)}%`;
    fill.style.animationDelay = `${i * 0.12}s`;
    if (r.color) fill.style.background = r.color;
    return el(onPick ? 'button' : 'div', { class: 'map-bar', title: r.title, ...(onPick && { type: 'button', onclick: () => onPick(r) }) },
      el('span', { class: 'map-bar-top' }, el('span', { text: r.label }), el('b', { text: r.text })),
      el('span', { class: 'map-bar-track' }, fill));
  }));
}

function mapReady(p, data, { create, removed }) {
  const { files, edges, totals } = data;
  const sizes = {};
  for (const f of files) sizes[f.area] = (sizes[f.area] || 0) + 1;
  const names = Object.keys(sizes).sort((a, b) => sizes[b] - sizes[a] || a.localeCompare(b));
  const colorOf = (area) => MAP_COLORS[names.indexOf(area)] || MAP_OTHER;
  const uses = files.map(() => []);
  const usedBy = files.map(() => []);
  for (const [a, b] of edges) { uses[a].push(b); usedBy[b].push(a); }

  const detail = el('div', { class: 'map-detail', hidden: true });
  const graph = mapGraph({ files, edges, colorOf, areas: names.slice(0, MAP_COLORS.length), onSelect: (i) => paintDetail(i) });
  const select = (i, reveal) => {
    graph.select(i);
    paintDetail(i);
    if (reveal) graphCard.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'start' });
  };

  function paintDetail(i) {
    detail.hidden = i == null;
    if (i == null) return;
    const f = files[i];
    const dot = el('span', { class: 'map-dot' });
    dot.style.background = colorOf(f.area);
    const neighbors = (title, list) => list.length > 0 && el('div', {}, el('h4', { text: `${title} (${list.length})` }),
      el('div', { class: 'chips small' }, ...list.slice(0, 20).map((j) => el('button', { type: 'button', text: fileName(files[j].path), title: files[j].path, onclick: () => select(j) }))));
    detail.replaceChildren(...[
      el('div', { class: 'map-detail-head' }, dot, el('strong', { text: fileName(f.path) }),
        el('button', { type: 'button', class: 'icon-btn', title: 'Fechar', 'aria-label': 'Fechar os detalhes', html: icon('x'), onclick: () => select(null) })),
      el('small', { class: 'muted', text: `${f.path} · ${plural(f.lines, 'linha', 'linhas')} · ${plural(f.count, 'peça', 'peças')}` }),
      f.summary && el('p', { text: f.summary }),
      neighbors('Usa', uses[i]),
      neighbors('É usado por', usedBy[i]),
      f.symbols.length > 0 && el('div', {}, el('h4', { text: 'O que tem dentro' }),
        el('ul', { class: 'map-pieces' }, ...f.symbols.map((s) => el('li', {}, el('span', { class: 'tag', text: s.kind }), el('span', { class: 'map-piece', text: s.name }), el('small', { class: 'muted', text: `linha ${s.line}` })))),
        f.count > f.symbols.length && el('small', { class: 'muted', text: `e mais ${f.count - f.symbols.length}.` })),
      el('button', { type: 'button', class: 'link', text: 'Mostrar no Finder', onclick: () => api.invoke('project:reveal', p.path, f.path).catch((e) => toast(errText(e))) }),
    ].filter(Boolean));
  }

  // topo
  const remove = el('button', { type: 'button', class: 'link', text: 'Apagar mapa', onclick: async () => {
    if (!remove.dataset.armed) { remove.dataset.armed = '1'; remove.textContent = 'Tocar de novo para apagar'; return; } // dois toques
    try { await api.invoke('map:remove', p.path); removed(); } catch (e) { toast(errText(e)); }
  } });
  const head = el('div', { class: 'map-head' },
    el('div', {}, el('h2', { class: 'section-title', text: 'Mapa do projeto' }),
      el('small', { class: 'muted', text: `Atualizado em ${when(data.builtAt)}. Uso o mapa a partir da próxima conversa.` })),
    el('div', { class: 'map-head-actions' }, el('button', { type: 'button', class: 'ghost-btn compact', text: 'Atualizar', onclick: create }), remove));
  const stats = el('div', { class: 'v-stats' },
    ...[[totals.files, 'arquivos'], [totals.pieces, 'peças (funções e afins)'], [totals.links, 'ligações entre arquivos']]
      .map(([n, label]) => el('div', { class: 'v-stat' }, countUp(n), el('span', { text: label }))));

  // desenho + lista
  const list = el('div', { class: 'map-list', hidden: true }, ...names.map((area) => el('div', {},
    el('h4', { text: area }),
    ...files.map((f, i) => f.area === area && el('button', { type: 'button', class: 'res-item', onclick: () => select(i) },
      el('strong', { text: fileName(f.path) }), el('small', { text: f.summary || f.path }))).filter(Boolean))));
  const tool = (label, text, fn) => el('button', { type: 'button', class: 'map-tool', title: label, 'aria-label': label, text, onclick: fn });
  const zoomTools = el('div', { class: 'map-zoom' }, tool('Aproximar', '+', () => graph.zoom(1.3)), tool('Afastar', '−', () => graph.zoom(1 / 1.3)), tool('Ver tudo', '⤢', () => graph.fit()));
  const stage = el('div', { class: 'map-stage' }, graph.node, zoomTools);
  const found = el('small', { class: 'muted' });
  const search = el('input', { type: 'search', class: 'map-search', placeholder: 'Procurar no mapa (ex.: login)', 'aria-label': 'Procurar no mapa', oninput: () => {
    const q = search.value.trim().toLocaleLowerCase('pt-BR');
    const hits = q ? files.map((f, i) => (`${f.path} ${f.summary} ${f.symbols.map((s) => s.name).join(' ')}`.toLocaleLowerCase('pt-BR').includes(q) ? i : -1)).filter((i) => i >= 0) : null;
    graph.highlight(hits && new Set(hits));
    found.textContent = hits ? plural(hits.length, 'arquivo encontrado', 'arquivos encontrados') : '';
    [...list.querySelectorAll('.res-item')].forEach((b) => { b.hidden = !!q && !b.textContent.toLocaleLowerCase('pt-BR').includes(q); });
  } });
  const toggle = el('button', { type: 'button', class: 'ghost-btn compact', text: 'Ver em lista', 'aria-pressed': 'false', onclick: () => {
    const asList = list.hidden;
    list.hidden = !asList;
    stage.hidden = asList;
    toggle.textContent = asList ? 'Ver desenho' : 'Ver em lista';
    toggle.setAttribute('aria-pressed', String(asList));
  } });
  const legendItems = names.slice(0, MAP_COLORS.length).map((a) => [a, a, sizes[a]]);
  const rest = names.slice(MAP_COLORS.length);
  if (rest.length) legendItems.push([null, 'outras áreas', rest.reduce((s, a) => s + sizes[a], 0)]);
  const legend = el('div', { class: 'chips small map-legend', role: 'group', 'aria-label': 'Áreas do projeto' }, ...legendItems.map(([key, label, n]) => {
    const dot = el('span', { class: 'map-dot' });
    dot.style.background = key == null ? MAP_OTHER : colorOf(key);
    return el('button', { type: 'button', 'aria-pressed': 'false', disabled: key == null, onclick: (e) => {
      const on = e.currentTarget.getAttribute('aria-pressed') !== 'true';
      for (const b of legend.children) b.setAttribute('aria-pressed', 'false');
      e.currentTarget.setAttribute('aria-pressed', String(on));
      graph.area(on ? key : null);
    } }, dot, el('span', { text: `${label} ${n}` }));
  }));
  const graphCard = el('div', { class: 'report-card map-card' },
    el('div', { class: 'map-toolbar' }, search, toggle),
    found, stage, list, legend,
    el('small', { class: 'muted', text: `Cada bolinha é um arquivo (maior = mais conteúdo). As linhas mostram quem usa quem. Toque para ver detalhes; arraste para mover.${files.length > MAP_MAX_NODES ? ` O desenho mostra os ${MAP_MAX_NODES} principais; a lista mostra todos.` : ''}` }),
    detail);

  const { biggest } = totals;
  const saving = el('div', { class: 'report-card' },
    el('h3', { html: `${icon('chart')} Ler tudo ou só o trecho` }),
    mapBars([
      { label: 'Ler o projeto inteiro', value: totals.all, text: `≈ ${compact(totals.all)}` },
      { label: `Ler o maior arquivo (${fileName(biggest.path)})`, title: biggest.path, value: biggest.tokens, text: `≈ ${compact(biggest.tokens)}` },
      { label: 'Ler só um trecho dele, achado pelo mapa', value: biggest.snippet, text: `≈ ${compact(biggest.snippet)}` },
    ]),
    el('small', { class: 'muted', text: 'Estimativa em tokens, a unidade que a IA cobra (cerca de 4 letras cada). A economia de verdade muda de pergunta para pergunta, e em projetos pequenos pode ser pouca.' }),
    data.truncated && el('small', { class: 'muted', text: 'O projeto é muito grande: o mapa cobre os primeiros 3.000 arquivos.' }));

  const central = files.map((f, i) => ({ i, f, n: usedBy[i].length })).filter((x) => x.n).sort((a, b) => b.n - a.n).slice(0, 6);
  const hubs = central.length > 0 && el('div', { class: 'report-card' },
    el('h3', { html: `${icon('star')} Peças centrais` }),
    el('small', { class: 'muted', text: 'Arquivos que mais gente usa. Mexer neles afeta mais coisas.' }),
    mapBars(central.map(({ i, f, n }) => ({ i, label: fileName(f.path), title: f.path, value: n, color: colorOf(f.area), text: plural(n, 'arquivo usa', 'arquivos usam') })), (r) => select(r.i, true)));

  return [head, stats, graphCard, saving, hubs, data.truncated && null].filter(Boolean);
}

// O desenho: bolinhas que se afastam entre si, ligações que puxam e cada área puxando para o seu canto.
function mapGraph({ files, edges, colorOf, areas, onSelect }) {
  const degree = files.map(() => 0);
  for (const [a, b] of edges) { degree[a] += 1; degree[b] += 1; }
  const shown = files.map((_, i) => i).sort((a, b) => degree[b] - degree[a] || files[b].tokens - files[a].tokens).slice(0, MAP_MAX_NODES);
  const spread = 40 + Math.sqrt(shown.length) * 22;
  const anchors = new Map([...areas, null].map((a, k, all) => {
    const t = (2 * Math.PI * k) / Math.max(1, all.length - 1);
    return [a, a == null ? [0, 0] : [Math.cos(t) * spread, Math.sin(t) * spread * 0.75]];
  }));
  const nodes = shown.map((i, k) => ({
    i, x: Math.cos(k * 2.4) * (4 + k * 0.4), y: Math.sin(k * 2.4) * (4 + k * 0.4), vx: 0, vy: 0, // começam juntas e se abrem
    r: Math.min(17, 3.5 + Math.sqrt(files[i].tokens) / 11), anchor: anchors.get(areas.includes(files[i].area) ? files[i].area : null),
  }));
  const byFile = new Map(nodes.map((n) => [n.i, n]));
  const links = edges.map(([a, b]) => [byFile.get(a), byFile.get(b)]).filter(([a, b]) => a && b);

  const canvas = el('canvas', { class: 'map-canvas', tabindex: '0', role: 'img', 'aria-label': `Desenho de ${nodes.length} arquivos e suas ligações. Use "Ver em lista" para navegar pelo teclado; setas movem e as teclas mais e menos aproximam.` });
  const tip = el('div', { class: 'map-tip', hidden: true });
  const node = el('div', { class: 'map-canvas-wrap' }, canvas, tip);
  const ctx = canvas.getContext('2d');
  const view = { x: 0, y: 0, k: 1, auto: true };
  let alpha = 1;
  let selected = null;
  let hover = null;
  let hits = null;
  let area = null;
  let drag = null;
  let born = 0;
  let frame = 0;

  function tick() {
    for (let a = 0; a < nodes.length; a += 1) {
      const n = nodes[a];
      for (let b = a + 1; b < nodes.length; b += 1) {
        const m = nodes[b];
        const dx = n.x - m.x || 0.1;
        const dy = n.y - m.y || 0.1;
        const d2 = dx * dx + dy * dy;
        const near = n.r + m.r + 6;
        const f = (d2 < near * near ? 0.12 : 0) + (220 / Math.max(d2, 60)) / Math.sqrt(d2);
        n.vx += dx * f * alpha; n.vy += dy * f * alpha;
        m.vx -= dx * f * alpha; m.vy -= dy * f * alpha;
      }
      n.vx += (n.anchor[0] - n.x) * 0.012 * alpha;
      n.vy += (n.anchor[1] - n.y) * 0.012 * alpha;
    }
    for (const [a, b] of links) {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy) || 1;
      const f = ((d - 55) / d) * 0.02 * alpha;
      a.vx += dx * f; a.vy += dy * f; b.vx -= dx * f; b.vy -= dy * f;
    }
    for (const n of nodes) {
      if (drag?.node === n) { n.vx = 0; n.vy = 0; continue; }
      n.vx *= 0.82; n.vy *= 0.82;
      n.x += Math.max(-12, Math.min(12, n.vx)); n.y += Math.max(-12, Math.min(12, n.vy));
    }
    alpha *= 0.985;
  }

  // Enquadra tudo (até a pessoa mover ou aproximar).
  function frameAll(w, h) {
    const xs = nodes.map((n) => n.x);
    const ys = nodes.map((n) => n.y);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    view.k = Math.min(1.8, (w - 56) / Math.max(1, x1 - x0), (h - 56) / Math.max(1, y1 - y0));
    view.x = -((x0 + x1) / 2) * view.k;
    view.y = -((y0 + y1) / 2) * view.k;
  }

  function draw(now) {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
    if (view.auto) frameAll(w, h);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.translate(w / 2 + view.x, h / 2 + view.y);
    ctx.scale(view.k, view.k);

    const focus = selected != null ? byFile.get(selected) : hover;
    const near = focus && new Set([focus, ...links.filter((l) => l.includes(focus)).flat()]);
    const lit = (n) => (!hits || hits.has(n.i)) && (!area || files[n.i].area === area) && (!near || near.has(n));
    const grow = calm() ? 1 : Math.min(1, (now - born) / 900);

    for (const [a, b] of links) {
      const on = focus ? a === focus || b === focus : lit(a) && lit(b);
      ctx.globalAlpha = (focus && on ? 0.8 : on ? 0.22 : 0.05) * grow;
      ctx.strokeStyle = focus && on ? '#1e1b3a' : '#6c6987';
      ctx.lineWidth = (focus && on ? 1.6 : 1) / view.k;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      if (focus && on && !calm()) { // pontinho correndo de quem usa para quem é usado
        const t = ((now / 1100) + (a.i % 7) / 7) % 1;
        ctx.globalAlpha = 1;
        ctx.fillStyle = colorOf(files[b.i].area);
        ctx.beginPath(); ctx.arc(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, 3 / view.k, 0, 7); ctx.fill();
      }
    }
    nodes.forEach((n, k) => {
      const pop = calm() ? 1 : Math.max(0, Math.min(1, (now - born - (k / nodes.length) * 700) / 350));
      const r = n.r * pop * (pop < 1 ? 1 + Math.sin(pop * Math.PI) * 0.35 : 1);
      if (r <= 0) return;
      const color = colorOf(files[n.i].area);
      ctx.globalAlpha = lit(n) ? 1 : 0.14;
      if (n.i === selected || (hits && lit(n))) {
        const pulse = calm() ? 5 : 5 + Math.sin(now / 260) * 2.5;
        ctx.fillStyle = color;
        ctx.globalAlpha = 0.25;
        ctx.beginPath(); ctx.arc(n.x, n.y, r + pulse, 0, 7); ctx.fill();
        ctx.globalAlpha = 1;
      }
      ctx.fillStyle = color;
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2 / view.k;
      ctx.beginPath(); ctx.arc(n.x, n.y, r, 0, 7); ctx.fill(); ctx.stroke();
    });

    // nomes: das áreas sempre; dos arquivos perto do foco ou com zoom
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const taken = []; // um nome não cobre outro: o que não couber fica só na dica
    const label = (text, x, y, size, bold) => {
      ctx.font = `${bold ? 700 : 500} ${size / view.k}px -apple-system, sans-serif`;
      const wide = ctx.measureText(text).width + 10 / view.k;
      const tall = (size * 1.5) / view.k;
      if (taken.some((t) => Math.abs(t.x - x) * 2 < t.wide + wide && Math.abs(t.y - y) * 2 < t.tall + tall)) return;
      taken.push({ x, y, wide, tall });
      ctx.fillStyle = 'rgba(255,255,255,0.86)';
      ctx.beginPath(); ctx.roundRect(x - wide / 2, y - (size * 0.75) / view.k, wide, (size * 1.5) / view.k, 6 / view.k); ctx.fill();
      ctx.fillStyle = '#1e1b3a';
      ctx.fillText(text, x, y);
    };
    ctx.globalAlpha = grow;
    if (!focus) {
      for (const a of areas) {
        const mine = nodes.filter((n) => files[n.i].area === a);
        if (!mine.length || (area && area !== a)) continue;
        const top = Math.min(...mine.map((n) => n.y - n.r));
        label(a, mine.reduce((s, n) => s + n.x, 0) / mine.length, top - 10 / view.k, 11.5, true);
      }
    }
    // o arquivo em foco vem primeiro, então o nome dele sempre aparece
    const named = near ? [...near].slice(0, 14) : view.k > 1.9 ? nodes.filter(lit) : hits && hits.size <= 12 ? nodes.filter(lit) : [];
    for (const n of named) label(fileName(files[n.i].path), n.x, n.y + n.r + 10 / view.k, 11, n === focus);
    ctx.globalAlpha = 1;
  }

  // Só anima enquanto está na tela e há algo se mexendo.
  function loop(now) {
    frame = 0;
    if (!canvas.isConnected || !canvas.clientWidth) return; // fora da tela: o observador acorda quando voltar
    born ||= now;
    if (alpha > 0.015) tick();
    draw(now);
    const moving = alpha > 0.015 || now - born < 1300 || (!calm() && (selected != null || hover || hits?.size));
    if (moving) wake();
  }
  function wake() { frame ||= requestAnimationFrame(loop); }
  if (calm()) { while (alpha > 0.015) tick(); }
  new ResizeObserver(wake).observe(canvas);

  const point = (e) => {
    const r = canvas.getBoundingClientRect();
    return { sx: e.clientX - r.left, sy: e.clientY - r.top, x: (e.clientX - r.left - r.width / 2 - view.x) / view.k, y: (e.clientY - r.top - r.height / 2 - view.y) / view.k };
  };
  // alvo maior que a bolinha, para acertar com facilidade
  const under = ({ x, y }) => nodes.map((n) => [Math.hypot(n.x - x, n.y - y) - n.r, n]).filter(([d]) => d < 9 / view.k).sort((a, b) => a[0] - b[0])[0]?.[1] || null;
  const zoom = (factor) => { view.auto = false; const k = Math.max(0.15, Math.min(6, view.k * factor)); view.x *= k / view.k; view.y *= k / view.k; view.k = k; wake(); };

  canvas.onpointerdown = (e) => {
    const at = point(e);
    drag = { node: under(at), sx: at.sx, sy: at.sy, moved: false };
    canvas.setPointerCapture(e.pointerId);
  };
  canvas.onpointermove = (e) => {
    const at = point(e);
    if (drag) {
      if (!drag.moved && Math.hypot(at.sx - drag.sx, at.sy - drag.sy) < 4) return;
      drag.moved = true;
      tip.hidden = true;
      view.auto = false;
      if (drag.node) { drag.node.x = at.x; drag.node.y = at.y; if (!calm()) alpha = Math.max(alpha, 0.25); } else { view.x += at.sx - drag.sx; view.y += at.sy - drag.sy; drag.sx = at.sx; drag.sy = at.sy; }
      wake();
      return;
    }
    const n = under(at);
    canvas.classList.toggle('on-node', !!n);
    if (n !== hover) { hover = n; wake(); }
    tip.hidden = !n;
    if (!n) return;
    const f = files[n.i];
    tip.replaceChildren(el('strong', { text: fileName(f.path) }), el('span', { text: `${f.area} · ${plural(f.lines, 'linha', 'linhas')} · ${plural(f.count, 'peça', 'peças')}` }), f.summary && el('small', { text: f.summary }) || '');
    tip.style.left = `${Math.max(4, Math.min(at.sx + 12, canvas.clientWidth - tip.offsetWidth - 4))}px`;
    tip.style.top = `${at.sy + 14 + tip.offsetHeight > canvas.clientHeight ? Math.max(4, at.sy - tip.offsetHeight - 10) : at.sy + 14}px`;
  };
  canvas.onpointerup = () => {
    if (drag && !drag.moved) { selected = drag.node?.i ?? null; onSelect(selected); }
    drag = null;
    wake();
  };
  canvas.onpointerleave = () => { hover = null; tip.hidden = true; wake(); };
  // pinça do trackpad (ou ctrl + rolagem) aproxima; a rolagem comum continua rolando a página
  canvas.addEventListener('wheel', (e) => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); zoom(Math.exp(-e.deltaY / 150)); }, { passive: false });
  canvas.onkeydown = (e) => {
    const move = { ArrowLeft: [40, 0], ArrowRight: [-40, 0], ArrowUp: [0, 40], ArrowDown: [0, -40] }[e.key];
    if (move) { view.auto = false; view.x += move[0]; view.y += move[1]; } else if (e.key === '+' || e.key === '=') zoom(1.3); else if (e.key === '-') zoom(1 / 1.3); else return;
    e.preventDefault();
    wake();
  };

  return {
    node,
    zoom,
    fit: () => { view.auto = true; wake(); },
    select: (i) => { selected = i; wake(); },
    highlight: (set) => { hits = set; wake(); },
    area: (a) => { area = a; wake(); },
  };
}
