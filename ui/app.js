// Globais vindos de outros scripts: `api` (preload), `ICONS`/`icon`/`art` (icons.js),
// `md`/`friendlyDue`/`localDay`/`esc` (markdown.js), `applyHue`/`hueFromImage`/`HUES`/`DEFAULT_HUE`/`applyTheme`/`PRESETS`/`cleanTheme` (theme.js), `AVATARS`/`PREVIEWS`/`avatarUrl`/`svgUrl` (avatars.js). Não redeclarar: dá SyntaxError.
const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const STEPS = ['welcome', 'you', 'me', 'folders', 'look', 'brain', 'voice', 'extras'];
// Abas das configurações (engrenagem): cada uma mostra algumas das seções do primeiro acesso.
const SETTINGS_TABS = [['geral', 'Geral', ['you', 'me', 'extras']], ['pastas', 'Pastas', ['folders']], ['visual', 'Visual', ['look']], ['cerebro', 'Cérebro', ['brain']], ['voz', 'Voz', ['voice']]];
let settingsTab = 'geral';

let state; // { config, workdir, avatar, mode, globalDir, homeDir }
let draft; // configuração sendo editada
let step = 0;
let settingsMode = false;
let tab = 'home';
let todoData = null; // { sprints, todos, today }
let turn = null; // resposta em andamento: { el, text, sources }
let busy = false;
const added = new Set(); // sugestões de lembrete já aceitas (sobrevive ao re-render do streaming)

document.body.dataset.mode = new URLSearchParams(location.search).get('mode') || 'floating';
for (const n of $$('[data-icon]')) n.innerHTML = icon(n.dataset.icon);
$('#new-chat').innerHTML = icon('plus');
$('#history').innerHTML = icon('clock');
$('#settings').innerHTML = icon('gear');
$('#hide').innerHTML = icon('minus');
$('#sheet-close').innerHTML = icon('x');
$('.send').innerHTML = icon('send');
window.addEventListener('DOMContentLoaded', init); // depois de todos os scripts carregarem

async function init() {
  state = await api.invoke('config:get');
  applyHue(state.config?.hue);
  applyTheme(state.config?.theme, state.bgImage);
  playIntro({ // só faz algo na primeira janela do app (ui/intro.js)
    name: state.config?.assistantName || 'Agent Staff',
    sub: state.config ? `${hello()}, ${state.config.userName}.` : 'Olá! Vamos começar?',
    avatar: state.avatar,
    hue: state.config?.hue ?? DEFAULT_HUE,
  });
  loadModePref();
  leftQueue = readQueue(); // o que ficou na fila quando o app fechou
  if (state.config) { await loadTodos(); showTab('home'); } else onboarding(0);
  loadPersonas();
}

// Fichas dos ajudantes (foto, rosto, cor, nome) para a conversa parecer um grupo. Recarrega ao salvar a aparência.
let personaMap = {};
async function loadPersonas() {
  personaMap = await api.invoke('personas:all').catch(() => personaMap);
  for (const item of $$('#feed .turn')) if (item.steps) paintSteps(item, item.steps);
}
// Foto de quem fala: a que a pessoa pôs, senão o rosto desenhado na cor dele.
const agentPic = (p) => p?.photo || faceUrl(p?.avatar, HEX.test(p?.color) ? p.color : undefined);

// ---------------- utilidades ----------------

// el('button', { class: 'x', text: 'Oi', onclick }, filhos…)
function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'text') n.textContent = v;
    else if (k === 'html') n.innerHTML = v;
    else if (k === 'style') n.style.cssText = v; // a janela proíbe style="" (CSP): pelo .style é permitido
    else if (k.startsWith('on') || k === 'value' || k === 'checked') n[k] = v;
    else n.setAttribute(k, v === true ? '' : v);
  }
  n.append(...kids.flat().filter((k) => k != null && k !== false));
  return n;
}

// "Error invoking remote method 'x': Error: msg" → "msg"
const errText = (e) => String(e?.message ?? e).replace(/^Error invoking remote method '[^']+': (\w*Error: )?/, '');

function toast(text) {
  const t = $('#toast');
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.hidden = true; }, 2600);
}

function openSheet(title, ...content) {
  $('#sheet-title').textContent = title;
  $('#sheet-body').replaceChildren(...content.filter((c) => c != null && c !== false)); // como no el()
  $('#sheet').hidden = false;
  $('#sheet-body').querySelector('input, textarea')?.focus();
}
const closeSheet = () => { $('#sheet').hidden = true; };
$('#sheet-close').onclick = closeSheet;
$('#sheet').onclick = (e) => { if (e.target.id === 'sheet') closeSheet(); };

// Excluir em dois toques: o botão vira "Tem certeza?" antes de agir.
function dangerButton(label, action) {
  const b = el('button', { type: 'button', class: 'danger', html: `${icon('trash')} ${label}` });
  b.onclick = async () => {
    if (!b.dataset.armed) {
      b.dataset.armed = '1';
      b.innerHTML = `${icon('alert')} Tem certeza? Toque de novo`;
      setTimeout(() => { delete b.dataset.armed; b.innerHTML = `${icon('trash')} ${label}`; }, 3500);
      return;
    }
    await action();
  };
  return b;
}

// Menu que abre por cima de um botão (modo da conversa, "Mais" das abas). Setas andam, Esc e clique fora fecham.
function popMenu(btn, menu, onPick) {
  const items = () => $$('[data-value]', menu);
  const close = (focus) => {
    menu.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
    if (focus) btn.focus();
  };
  btn.addEventListener('click', () => {
    if (!menu.hidden) return close();
    for (const m of $$('.pop-menu')) m.hidden = true; // um aberto por vez
    menu.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    (items().find((i) => i.getAttribute('aria-checked') === 'true' || i.getAttribute('aria-current') === 'true') || items()[0]).focus();
  });
  menu.addEventListener('click', (e) => {
    const i = e.target.closest('[data-value]');
    if (!i) return;
    close(true);
    onPick(i.dataset.value);
  });
  menu.addEventListener('keydown', (e) => {
    const list = items();
    const d = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (d) { e.preventDefault(); list[(list.indexOf(document.activeElement) + d + list.length) % list.length].focus(); }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); } // não esconde a janela
    if (e.key === 'Tab') close();
  });
  document.addEventListener('pointerdown', (e) => { if (!menu.hidden && !menu.contains(e.target) && !btn.contains(e.target)) close(); });
}

function field(label, control, hint) {
  return el('label', { class: 'field' }, el('span', { text: label }), control, hint && el('small', { text: hint }));
}

function setAvatar(src) {
  for (const img of $$('.orb img')) {
    img.hidden = !src;
    if (src) img.src = src;
  }
}

const tilde = (p) => p.replace(state.homeDir, '~');
const base = (p) => p.split('/').filter(Boolean).pop() || p;

// ---------------- navegação ----------------

function showView(id) {
  for (const v of $$('.view')) v.hidden = v.id !== id;
}

// Páginas do menu "Mais": enquanto uma delas está aberta, a aba mostra o ícone e o nome dela.
const MORE = { github: ['github', 'GitHub'], tools: ['wrench', 'Ferramentas'] };
function paintMore(name) {
  const [ic, label] = MORE[name] || ['more', 'Mais'];
  const b = $('#more-btn');
  b.firstElementChild.innerHTML = icon(ic);
  $('.more-label', b).textContent = label;
  b.setAttribute('aria-current', String(!!MORE[name]));
  for (const i of $$('#more-menu [data-value]')) i.setAttribute('aria-current', String(i.dataset.value === name));
}

function showTab(name) {
  tab = name;
  closeSheet();
  showView(name);
  $('#tabs').hidden = false;
  for (const b of $$('#tabs > button:not(#more-btn)')) b.setAttribute('aria-current', String(b.dataset.tab === name));
  paintMore(name);
  document.body.dataset.tab = name;
  $('#new-chat').hidden = !(name === 'home' && document.body.classList.contains('talking'));
  $('#rest').hidden = false;
  $('#settings').hidden = false;
  $('#history').hidden = false;
  $('#voice-start').hidden = state.voice?.on === false;
  $('#title').textContent = state.config.assistantName;
  const inProject = state.workdir !== state.globalDir;
  // De qual projeto é esta conversa: clicar abre a página do projeto (se ele está na lista).
  const known = inProject && projects.some((p) => p.path === state.workdir);
  $('#place').hidden = false;
  $('#place').textContent = inProject ? `📁 ${base(state.workdir)}` : '🏠 Geral';
  $('#place').title = inProject ? `${tilde(state.workdir)}${known ? ' · abrir a página do projeto' : ''}` : 'Conversa geral, fora dos projetos';
  $('#place').disabled = !known;
  $('#place').onclick = () => { projectOpen = state.workdir; store.set('projects:open', state.workdir); showTab('projects'); };
  setAvatar(state.avatar);
  applyHue(state.config.hue); // desfaz a prévia de cor e de tema se saiu das configurações sem salvar
  applyTheme(state.config.theme, state.bgImage);
  if (name === 'home') renderHome();
  if (name === 'todos') renderTodos();
  if (name === 'tools') renderTools();
  if (name === 'report') renderReport();
  if (name === 'projects') renderProjects();
  if (name === 'github') renderGithub();
}
for (const b of $$('#tabs > button:not(#more-btn)')) b.onclick = () => showTab(b.dataset.tab);
popMenu($('#more-btn'), $('#more-menu'), showTab);

// ---------------- configuração ----------------

function onboarding(start, asSettings = false) {
  const c = state.config;
  settingsMode = asSettings;
  draft = {
    userName: c?.userName ?? '',
    assistantName: c?.assistantName ?? '',
    openAtLogin: c?.openAtLogin ?? true,
    windowMode: state.mode,
    dirs: (c?.dirs ?? []).map((d) => ({ ...d })),
    avatar: null,
    hue: c?.hue ?? DEFAULT_HUE,
    theme: cleanTheme(c?.theme),
    modeSet: !!c?.theme, // quem já salvou um tema tem claro/escuro escolhido
    bgImage: undefined, // undefined = mantém o atual; null = tira; texto = imagem nova
    provider: state.brain?.source ?? 'claude', // o cérebro em uso de verdade (config antiga sem provedor = Claude)
    omniroute: { provider: c?.omniroute?.provider ?? null, ready: false }, // ready: régua montada (loadLadder)
    voice: { key: undefined, pick: null, editing: false }, // key: chave nova já conferida; pick: voz escolhida (voice-view.js)
  };
  $('#voiceOn').checked = state.voice?.on ?? true;
  $('#userName').value = draft.userName;
  $('#assistantName').value = draft.assistantName;
  $('#openAtLogin').checked = draft.openAtLogin;
  $('#showProgress').checked = !!c?.showProgress;
  setAvatar(state.avatar);
  document.body.classList.remove('talking');
  $('#new-chat').hidden = true;
  $('#history').hidden = true;
  $('#rest').hidden = true;
  $('#settings').hidden = !c; // 1ª vez: não há para onde voltar
  $('#tabs').hidden = true;
  $('#onboarding').classList.toggle('as-settings', asSettings);
  closeSheet();
  showView('onboarding');
  if (asSettings) {
    showSettingsTab('geral');
    renderDirs();
    renderModes();
    renderColors();
    renderTheme();
    renderProviderSelect();
    checkBrain();
    checkMemory();
    renderVoiceSettings();
    $('#onboarding').scrollTop = 0;
  } else goStep(start);
}

function showSettingsTab(name) {
  settingsTab = name;
  const steps = SETTINGS_TABS.find(([id]) => id === name)[2];
  for (const s of $$('.step')) s.hidden = !steps.includes(s.dataset.step);
  const seg = segmented(SETTINGS_TABS.map(([id, label]) => [id, label]), () => settingsTab, showSettingsTab);
  seg.setAttribute('aria-label', 'Partes das configurações');
  $('#settings-tabs').replaceChildren(seg);
  $('#onboarding').scrollTop = 0;
}

function goStep(i) {
  step = i;
  const name = STEPS[i];
  for (const s of $$('.step')) s.hidden = s.dataset.step !== name;
  $('#dots').replaceChildren(...STEPS.map((_, n) => el('span', { class: n === i ? 'on' : n < i ? 'done' : '' })));
  $('#back').style.visibility = i === 0 ? 'hidden' : 'visible';
  refreshNext();
  if (name === 'you') $('#userName').focus();
  if (name === 'me') $('#assistantName').focus();
  if (name === 'folders') renderDirs();
  if (name === 'look') { renderModes(); renderColors(); renderTheme(); }
  if (name === 'brain') { renderProviderSelect(); checkBrain(); }
  if (name === 'voice') renderVoiceSettings();
  if (name === 'extras') checkMemory();
}

function refreshNext() {
  for (const b of $$('[data-needs]')) b.disabled = !$(`#${b.dataset.needs}`).value.trim();
}

$('#back').onclick = () => goStep(Math.max(0, step - 1));
for (const b of $$('[data-next]')) b.onclick = () => goStep(step + 1);
for (const id of ['userName', 'assistantName']) {
  $(`#${id}`).oninput = (e) => { draft[id] = e.target.value; refreshNext(); };
  $(`#${id}`).onkeydown = (e) => { if (e.key === 'Enter' && e.target.value.trim() && !settingsMode) goStep(step + 1); };
}
for (const b of $$('#name-ideas button')) {
  b.onclick = () => { $('#assistantName').value = draft.assistantName = b.textContent; refreshNext(); };
}

$('#avatar-pick').onclick = () => $('#avatar-file').click();
$('#avatar-file').onchange = async (e) => {
  if (!e.target.files[0]) return;
  draft.avatar = await cropCircle(e.target.files[0]);
  draft.presetAvatar = false; // foto escolhida vale mais que o avatar do tema
  setAvatar(draft.avatar);
  if (settingsMode) renderColors(); // nas configurações a seção de cores já está na tela
};

// Recorte quadrado central + círculo em 256px: fica bonito na esfera e legível na barra de menu.
// `file`: arquivo escolhido ou, nos avatares dos temas, um data URL de SVG.
async function cropCircle(file) {
  let img;
  if (typeof file === 'string') {
    img = new Image(); // createImageBitmap não lê SVG
    img.src = file;
    await img.decode();
  } else img = await createImageBitmap(file);
  const side = Math.min(img.width, img.height);
  const c = el('canvas', { width: 256, height: 256 });
  const ctx = c.getContext('2d');
  ctx.beginPath();
  ctx.arc(128, 128, 128, 0, Math.PI * 2);
  ctx.clip();
  ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 256, 256);
  return c.toDataURL('image/png');
}

function renderDirs() {
  const items = [{ path: state.globalDir, mode: 'edit', fixed: true }, ...draft.dirs];
  $('#dirs').replaceChildren(...items.map((d) => {
    const seg = el('div', { class: 'seg', role: 'radiogroup', 'aria-label': `Permissão em ${base(d.path)}` },
      ...[['read', '👀 Só olhar'], ['edit', '✏️ Pode organizar']].map(([m, label]) => el('button', {
        type: 'button', role: 'radio', 'aria-checked': String(d.mode === m), text: label, disabled: !!d.fixed,
        onclick: () => { d.mode = m; renderDirs(); },
      })));
    return el('li', { class: 'dir' },
      el('span', { class: 'folder', html: icon('folder') }),
      el('div', { class: 'dir-info' }, el('strong', { text: d.fixed ? 'Minhas anotações' : base(d.path) }), el('small', { text: tilde(d.path) })),
      d.fixed
        ? el('span', { class: 'pill-ok', text: 'Sempre' })
        : el('button', {
          type: 'button', class: 'remove', title: 'Remover pasta', 'aria-label': `Remover ${base(d.path)}`, html: icon('x'),
          onclick: () => { draft.dirs = draft.dirs.filter((x) => x !== d); renderDirs(); },
        }),
      seg);
  }));
}

$('#add-dir').onclick = async () => {
  const p = await api.invoke('dirs:pick');
  if (p && p !== state.globalDir && !draft.dirs.some((d) => d.path === p)) draft.dirs.push({ path: p, mode: 'read' });
  renderDirs();
};

function renderModes() {
  for (const b of $$('#modes [data-mode]')) {
    b.setAttribute('aria-checked', String(b.dataset.mode === draft.windowMode));
    b.onclick = () => { draft.windowMode = b.dataset.mode; renderModes(); };
  }
}

// Bolinhas de cor + uma sugerida pelo tom dominante da foto do assistente.
async function renderColors() {
  const src = draft.avatar || state.avatar;
  let photo = null;
  try { photo = src ? await hueFromImage(src) : null; } catch { /* imagem ilegível: sem sugestão */ }
  const options = [...HUES, ...(photo == null ? [] : [[photo, 'Da sua foto', true]])];
  $('#colors').replaceChildren(...options.map(([h, label, fromPhoto]) => {
    const b = el('button', {
      type: 'button', role: 'radio', class: fromPhoto ? 'photo' : null, title: label, 'aria-label': label,
      'aria-checked': String(draft.hue === h),
      onclick: () => { draft.hue = h; draft.preset = null; applyHue(h); renderColors(); renderTheme(); preview(); },
    });
    b.style.setProperty('--h', h);
    return b;
  }));
  $('#photo-hint').hidden = photo == null || draft.hue === photo;
  $('#photo-hint').textContent = '📷 Sugestão: a última cor combina com a sua foto.';
}

// ---------------- tema: modo escuro, fundo e temas prontos ----------------

const currentBg = () => (draft.bgImage === undefined ? state.bgImage : draft.bgImage);
const preview = () => applyTheme(draft.theme, currentBg()); // mostra na hora, ainda sem salvar

// Foto ou GIF do computador, guardado como veio (para o GIF continuar mexendo).
const readDataUrl = (file) => new Promise((ok, no) => {
  const r = new FileReader();
  r.onload = () => ok(r.result);
  r.onerror = no;
  r.readAsDataURL(file);
});

function renderTheme() {
  const t = draft.theme;
  const set = (patch) => { Object.assign(t, patch); draft.preset = null; preview(); renderTheme(); };
  const current = () => PRESETS.find((p) => p.id === draft.avatarPreset); // tema do avatar em uso (continua valendo se a pessoa mexer na cor ou no fundo)
  // claro/escuro: quem nunca escolheu vê cada tema no modo que fica melhor nele
  const darkOf = (p) => (draft.modeSet ? draft.theme.dark : p.theme.dark);
  const useAvatar = async (p) => { draft.avatar = await cropCircle(avatarUrl(p.avatar, draft.theme.dark)); setAvatar(draft.avatar); };
  const pick = async (p) => {
    // a foto da pessoa só é trocada se ela concordar; trocar de tema pronto em seguida não pergunta de novo
    const own = !draft.presetAvatar && (draft.avatar || state.avatar);
    if (own && !confirm('Este tema tem um avatar próprio e vai trocar a sua foto atual. Pode trocar? (Dá para desfazer antes de salvar.)')) return;
    if (!draft.presetAvatar) draft.avatarBefore = draft.avatar; // null = ainda vale a foto já salva
    draft.presetAvatar = true;
    draft.preset = draft.avatarPreset = p.id;
    draft.hue = p.hue; applyHue(p.hue);
    draft.theme = cleanTheme({ ...draft.theme, ...p.theme, dark: darkOf(p) });
    await useAvatar(p);
    preview(); renderColors(); renderTheme();
  };
  const setMode = async (dark) => {
    draft.modeSet = true;
    draft.theme.dark = dark;
    if (draft.presetAvatar && current()) await useAvatar(current()); // o avatar do tema acompanha o modo
    preview(); renderTheme();
  };
  const undo = () => {
    draft.avatar = draft.avatarBefore;
    draft.presetAvatar = false;
    setAvatar(draft.avatar || state.avatar);
    renderColors(); renderTheme();
  };
  // cartão = prévia do tema: fundo, avatar e duas bolhas de conversa na cor dele
  const cards = PRESETS.map((p) => {
    const dk = darkOf(p);
    const pv = el('div', { class: dk ? 'pv dk' : 'pv' },
      el('img', { src: avatarUrl(p.avatar, dk), alt: '' }), el('i', { class: 'u' }), el('i', { class: 'a' }));
    pv.style.backgroundImage = `url("${svgUrl(PREVIEWS[p.id](dk))}")`;
    pv.style.setProperty('--ph', p.hue);
    return el('button', { type: 'button', class: 'preset-card', role: 'radio', 'aria-checked': String(draft.preset === p.id), onclick: () => pick(p) },
      pv, el('strong', { text: p.label }), el('small', { text: p.hint }));
  });
  const cur = draft.presetAvatar && current();
  const mode = segmented([[false, '☀️ Claro'], [true, '🌙 Escuro']], () => (draft.modeSet ? draft.theme.dark : null), setMode);
  mode.setAttribute('aria-label', 'Claro ou escuro');
  $('#presets').replaceChildren(
    el('div', { class: 'preset-bar' }, el('span', { text: 'Modo' }), mode),
    ...cards,
    ...(cur ? [el('div', { class: 'avatar-row' },
      el('img', { src: avatarUrl(cur.avatar, draft.theme.dark), alt: '' }),
      el('span', {}, el('strong', { text: `Avatar do tema ${cur.label}` }), el('small', { text: 'Troca junto com o claro/escuro.' })),
      el('button', { type: 'button', class: 'undo-btn', html: `${icon('undo')} Voltar à minha foto`, onclick: undo }))] : []));
  const kids = [
    el('strong', { text: 'Fundo' }),
    el('div', { class: 'chips small', role: 'radiogroup', 'aria-label': 'Fundo' },
      ...[['none', '🚫 Padrão'], ['color', '🎨 Cor'], ['matrix', '🟩 Código'], ['petals', '🌸 Pétalas'], ['hud', '🛰️ Painel'], ['grid', '📈 Gráficos'], ['aurora', '🌌 Aurora'], ['image', '🖼️ Imagem / GIF']]
        .map(([v, label]) => el('button', { type: 'button', role: 'radio', text: label, 'aria-pressed': String(t.bg === v), onclick: () => set({ bg: v }) }))),
  ];
  if (t.bg === 'color') kids.push(el('div', { class: 'theme-row' }, el('input', { type: 'color', value: t.color, 'aria-label': 'Cor do fundo', oninput: (e) => { t.color = e.target.value; preview(); } })));
  if (t.bg === 'image') kids.push(imagePicker(t, set));
  if (t.bg === 'matrix' || t.bg === 'image') {
    kids.push(el('label', { class: 'theme-row' }, el('span', { text: 'Camada por cima (deixa o texto legível)' }),
      el('input', { type: 'range', min: 0, max: 90, value: t.veil, 'aria-label': 'Intensidade da camada por cima', oninput: (e) => { t.veil = Number(e.target.value); preview(); } })));
  }
  $('#theme-box').replaceChildren(...kids);
}

function imagePicker(t, set) {
  const file = el('input', { type: 'file', accept: 'image/*', hidden: true, onchange: async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    if (f.size > 8e6) return toast('Essa imagem é grande demais (máximo 8 MB).');
    draft.bgImage = await readDataUrl(f);
    set({});
  } });
  const grid = el('div', { class: 'gif-grid' });
  const q = el('input', { type: 'search', placeholder: 'Buscar GIFs no Giphy…', 'aria-label': 'Buscar GIFs' });
  const search = async () => {
    grid.replaceChildren(el('small', { class: 'hint', text: 'Buscando…' }));
    try {
      const items = await api.invoke('theme:giphy', q.value);
      grid.replaceChildren(...(items.length ? items.map((g) => el('button', {
        type: 'button', title: 'Usar como fundo',
        onclick: async () => {
          try { draft.bgImage = await api.invoke('theme:giphy-pick', g.id); set({}); } catch (e) { toast(errText(e)); }
        },
      }, el('img', { src: g.thumb, alt: '' }))) : [el('small', { class: 'hint', text: 'Nada encontrado.' })]));
    } catch (e) { grid.replaceChildren(); toast(errText(e)); }
  };
  q.onkeydown = (e) => { if (e.key === 'Enter') search(); };
  return el('div', { class: 'theme-box' },
    el('div', { class: 'theme-row' },
      el('button', { type: 'button', class: 'ghost-btn', text: '📁 Escolher do computador', onclick: () => file.click() }), file,
      currentBg() && el('button', { type: 'button', class: 'ghost-btn', text: 'Tirar imagem', onclick: () => { draft.bgImage = null; set({ bg: 'none' }); } })),
    el('div', { class: 'theme-row' }, q, el('button', { type: 'button', class: 'ghost-btn', text: 'Buscar', onclick: search })),
    grid);
}

// ---------------- cérebro: Claude ou um provedor do OmniRoute ----------------
// O Claude Code continua rodando as ferramentas nos dois casos; o OmniRoute só troca o modelo que pensa.

// Logos (ui/logos, copiados do OmniRoute) pelo provedor ou pela família do modelo. Sem logo conhecido: null.
const LOGOS = [
  [/^codex$/, 'codex'], [/claude|anthropic|opus|sonnet|haiku|fable/, 'claude'], [/gemini|gemma/, 'gemini'],
  [/gpt|openai|chatgpt|codex/, 'openai'], [/antigravity|^agy$|google|vertex/, 'google'], [/kiro/, 'kiro'],
  [/copilot|github/, 'copilot'], [/qwen/, 'qwen'], [/deepseek/, 'deepseek'], [/mistral|codestral|devstral/, 'mistral'],
  [/llama|^meta/, 'meta'], [/grok|xai/, 'xai'], [/kimi|moonshot/, 'kimi'], [/glm|zhipu/, 'zhipu'], [/minimax/, 'minimax'],
  [/openrouter/, 'openrouter'], [/groq/, 'groq'], [/cerebras/, 'cerebras'], [/nvidia|nemotron/, 'nvidia'],
  [/ollama/, 'ollama'], [/perplexity|sonar/, 'perplexity'], [/cohere|command-r/, 'cohere'], [/omniroute/, 'omniroute'],
];
function logo(id, cls = 'logo') {
  const name = String(id ?? '').toLowerCase().split('/').pop(); // "antigravity/gemini-3-flash" → a família do modelo
  const f = LOGOS.find(([r]) => r.test(name))?.[1];
  return f ? el('img', { class: cls, src: `logos/${f}.svg`, alt: '', 'aria-hidden': 'true' }) : null;
}

let omniList = []; // provedores do OmniRoute (omniroute:overview)
let omniSeq = 0; // descarta respostas atrasadas quando a pessoa troca de opção no meio

// Consumo do plano do Claude numa linha, para comparar com os provedores do OmniRoute.
function claudeQuota() {
  const parts = [['Sessão', state?.usage?.session], ['Semana', state?.usage?.week]]
    .map(([label, w]) => [label, livePct(w)]).filter(([, p]) => p != null)
    .map(([label, p]) => `${label}: ${p >= 100 ? 'esgotada' : `${p}% usada`}`);
  return parts.length ? parts.join(' · ') : 'O consumo aparece depois da primeira resposta.';
}

function renderProviderSelect() {
  $('#claude-quota').textContent = claudeQuota();
  for (const r of $$('input[name="provider"]')) {
    r.checked = r.value === draft.provider;
    r.onchange = () => { draft.provider = r.value; checkBrain(); };
  }
}

function setBrainStatus(s, text) {
  $('#brain').dataset.state = s;
  $('#brain-text').textContent = text;
  $('#brain-action').hidden = true;
  $('#brain-alt').hidden = true;
  $('#brain-details').hidden = true;
}

// Uma pergunta com botão (e, opcional, um link ao lado: [texto, ação]). mark: logo no botão (ex.: 'google').
function brainAsk(text, label, onclick, alt, mark) {
  setBrainStatus('todo', text);
  const btn = $('#brain-action');
  Object.assign(btn, { onclick, hidden: false });
  btn.replaceChildren(...[mark && logo(mark), label].filter(Boolean));
  if (alt) Object.assign($('#brain-alt'), { textContent: alt[0], onclick: alt[1], hidden: false });
}

// Tarefas longas do processo principal (src/setup.js), com o texto que aparece enquanto rodam.
const reopen = ['Abrir o navegador de novo', () => api.invoke('setup:reopen')];
const JOBS = {
  'install:claude': ['Instalando o Claude… leva uns 2 minutos.', 'setup:install', 'claude'],
  'install:omniroute': ['Preparando o OmniRoute…', 'setup:install', 'omniroute'],
  login: ['Abri o navegador: entre na sua conta do Claude e depois volte aqui.', 'setup:login', null, reopen],
  google: ['Abri o navegador: entre com sua conta Google e depois volte aqui.', 'omniroute:google', null, reopen],
};
const STEP_TEXT = {
  claude: 'Instalando o Claude… leva uns 2 minutos.',
  node: 'Baixando o Node.js, que o OmniRoute usa…',
  omniroute: 'Instalando o OmniRoute… pode levar alguns minutos.',
  start: 'Ligando o OmniRoute…',
};
api.on('setup:progress', (step) => { if ($('#brain').dataset.state === 'loading' && STEP_TEXT[step]) $('#brain-text').textContent = STEP_TEXT[step]; });

// Roda (ou volta a esperar) uma tarefa; then: a próxima, sem perguntar de novo (instalar → entrar na conta).
async function runJob(key, then) {
  const [text, channel, arg, alt] = JOBS[key];
  const seq = ++omniSeq;
  $('#brain-next').disabled = true;
  setBrainStatus('loading', text);
  if (alt) Object.assign($('#brain-alt'), { textContent: alt[0], onclick: alt[1], hidden: false });
  try {
    await api.invoke(channel, arg);
  } catch (e) {
    if (seq !== omniSeq) return;
    const [msg, details] = errText(e).split('\n\n'); // "amigável\n\ndetalhes técnicos" (src/setup.js)
    brainAsk(msg, 'Tentar de novo', () => runJob(key, then));
    $('#brain-details').hidden = !details;
    $('pre', $('#brain-details')).textContent = details || '';
    return;
  }
  if (seq !== omniSeq) return;
  if (then) runJob(then);
  else checkBrain();
}

// O que falta para o cérebro escolhido funcionar, e o botão que resolve. O app instala tudo na pasta
// da pessoa (sem senha do computador); só entrar na conta acontece no navegador.
async function checkBrain() {
  const omni = draft.provider === 'omniroute';
  const seq = ++omniSeq;
  $('#provider-config').hidden = !omni;
  $('#brain-next').disabled = true;
  setBrainStatus('loading', 'Verificando…');
  const s = await api.invoke('setup:status');
  if (seq !== omniSeq) return; // a pessoa trocou de opção enquanto verificava
  const running = s.busy.find((k) => JOBS[k]);
  if (running) return runJob(running); // a pessoa saiu e voltou no meio da instalação
  if (!omni) {
    if (s.claude.loggedIn) {
      $('#brain-next').disabled = false;
      return setBrainStatus('ok', 'Conectado! Está tudo certo.');
    }
    if (!s.claude.installed) return brainAsk('Eu penso com o Claude, que ainda não está neste computador. Posso instalar para você: leva uns 2 minutos e não pede a senha do computador.', 'Instalar para mim', () => runJob('install:claude', 'login'));
    return brainAsk('Falta só entrar na sua conta do Claude. Eu abro o navegador para você.', 'Entrar na minha conta', () => runJob('login'));
  }
  // Com o OmniRoute basta o Claude Code instalado (ele roda as ferramentas); a conta do Claude fica de lado.
  const missing = [!s.claude.installed && 'o Claude Code (é ele que mexe nas suas pastas)', !s.omniroute.installed && 'o OmniRoute'].filter(Boolean);
  if (missing.length) return brainAsk(`Para usar o OmniRoute eu preciso instalar ${missing.join(' e ')}. Leva alguns minutos e não pede a senha do computador.`, 'Instalar para mim', () => runJob('install:omniroute'));
  if (!s.omniroute.running) return runJob('install:omniroute'); // já instalado: só liga, sem perguntar
  checkOmni();
}

// Sem conta no OmniRoute: a do Google conecta aqui mesmo; as outras, pelo painel do OmniRoute.
// shortcut: num OmniRoute recém-instalado o painel pede uma senha (a do .env dele); trazer outros provedores para cá quando pedirem.
function askAccount(text) {
  brainAsk(text, 'Conectar minha conta Google', () => runJob('google'), ['Usar outro provedor', () => openDashboard(() => {
    brainAsk('Abri o painel do OmniRoute. Conecte a conta por lá e depois volte aqui.', 'Já conectei', checkOmni, ['Usar a conta Google', () => runJob('google')], 'google');
  })], 'google');
}

// Painel do OmniRoute numa janela do app, já logado com a senha guardada. Se ela não existe (ou mudou),
// pergunta uma vez; "Não lembro a senha" cria uma nova. opened: o que fazer depois que abriu.
async function openDashboard(opened = () => {}, typed = null, reset = false) {
  let r;
  try {
    r = await api.invoke('omniroute:dashboard', typed, reset);
  } catch (e) {
    closeSheet(); // não deixa botão preso em "Entrando…"
    return toast(errText(e));
  }
  if (!r?.needPassword) {
    closeSheet();
    return opened();
  }
  const input = el('input', { type: 'password', class: 'big-input', autocomplete: 'current-password', 'aria-label': 'Senha do painel do OmniRoute' });
  const wait = (b, text) => { b.disabled = true; b.textContent = text; }; // a resposta pode levar alguns segundos
  const go = () => { if (input.value) { wait($('#dash-enter'), 'Entrando…'); openDashboard(opened, input.value); } };
  input.onkeydown = (e) => { if (e.key === 'Enter') go(); };
  openSheet('Senha do painel do OmniRoute',
    el('p', { class: 'lead', text: 'O painel do OmniRoute pede a senha que você criou nele. Eu guardo ela com segurança neste computador e não pergunto de novo.' }),
    input,
    r.wrong && el('p', { class: 'form-error', role: 'alert', text: 'Essa senha não entrou. Confira e tente de novo.' }),
    el('div', { class: 'sheet-actions' },
      el('button', { type: 'button', class: 'link', text: 'Não lembro a senha', onclick: () => openSheet('Criar uma senha nova',
        el('p', { class: 'lead', text: 'Eu crio uma senha nova para o painel do OmniRoute e guardo para você. A senha antiga deixa de valer. Suas contas conectadas continuam iguais.' }),
        el('div', { class: 'sheet-actions' },
          el('button', { type: 'button', class: 'link', text: 'Voltar', onclick: () => openDashboard(opened) }),
          el('button', { type: 'button', class: 'primary', text: 'Criar senha nova', onclick: (e) => { wait(e.target, 'Criando…'); openDashboard(opened, null, true); } }))) }),
      el('button', { id: 'dash-enter', type: 'button', class: 'primary', text: 'Entrar', onclick: go })));
}

async function checkOmni() {
  const seq = ++omniSeq;
  setBrainStatus('loading', 'Procurando as contas conectadas no OmniRoute…');
  let list;
  try {
    list = await api.invoke('omniroute:overview');
  } catch (e) {
    if (seq !== omniSeq) return;
    $('#provider-config').replaceChildren();
    return brainAsk(errText(e), 'Tentar de novo', checkBrain);
  }
  if (seq !== omniSeq) return;
  omniList = list;
  if (!list.length) {
    $('#provider-config').replaceChildren();
    return askAccount('O OmniRoute está pronto. Falta conectar uma conta: com a sua conta Google eu já consigo pensar.');
  }
  renderOmni();
  if (list.some((p) => p.id === draft.omniroute.provider && !p.broken)) loadLadder();
  else setBrainStatus('todo', 'Escolha qual provedor eu uso.');
}

function renderOmni() {
  $('#provider-config').replaceChildren(
    el('div', { class: 'omni-top' },
      el('strong', { text: 'Qual provedor eu uso?' }),
      el('button', { type: 'button', class: 'link', text: 'Atualizar', onclick: checkOmni })),
    el('div', { class: 'omni-list', role: 'radiogroup', 'aria-label': 'Provedores do OmniRoute' }, ...omniList.map(omniItem)),
    el('div', { id: 'omni-ladder', class: 'omni-ladder', hidden: true }),
    el('p', { class: 'hint' }, 'Quer outra conta? ',
      el('button', { type: 'button', class: 'link inline', text: 'Conectar conta Google', onclick: () => runJob('google') }), ' ou ',
      el('button', { type: 'button', class: 'link inline', text: 'abrir o painel do OmniRoute', onclick: () => openDashboard() }), '.'),
    el('p', { class: 'hint', text: 'Com o OmniRoute eu continuo usando suas pastas, tarefas e o terminal do mesmo jeito. E-mail e Drive ficam de fora: eles dependem da sua conta do Claude.' }));
}

// Um provedor: nome, plano, as janelas de cota (quanto sobra e quando renova) e quantos modelos têm cota.
function omniItem(p) {
  const n = p.models.filter((m) => m.available).length;
  const [badge, tone] = p.broken ? ['Reconectar', 'bad'] : !p.available ? ['Sem cota agora', 'bad'] : p.note ? ['Cota não informada', ''] : ['Com cota', 'ok'];
  return el('button', {
    type: 'button', role: 'radio', class: 'omni-item', 'aria-checked': String(p.id === draft.omniroute.provider), disabled: p.broken,
    onclick: () => {
      draft.omniroute = { provider: p.id, ready: false };
      renderOmni();
      loadLadder();
    },
  },
  el('span', { class: 'omni-head' }, el('span', { class: 'omni-name' }, logo(p.id, 'logo big'), el('strong', { text: p.name })), el('span', { class: `omni-badge ${tone}`, text: badge })),
  p.plan && el('small', { class: 'muted', text: p.plan }),
  ...p.windows.slice(0, 3).map(quotaRow),
  el('small', { class: 'muted', text: p.broken ? 'Essa conexão precisa ser refeita no OmniRoute.' : p.note ? `${p.note} ${p.models.length} modelos.` : `${n} de ${p.models.length} modelos com cota agora` }));
}

// O OmniRoute já zera a janela renovada (left = 100): horário vencido vira null para o número continuar aparecendo.
const toMeter = (w) => ({ pct: 100 - w.left, resetsAt: Date.parse(w.resetsAt) > Date.now() ? Date.parse(w.resetsAt) / 1000 : null });

const shortDate = (iso) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

// Barra com o quanto JÁ FOI USADO da janela. Esgotada: barra cheia listrada, "Esgotado" e quando renova.
function quotaRow(w) {
  if (w.balance) {
    return el('span', { class: `quota${w.left <= 0 ? ' out' : ''}` },
      el('span', { class: 'quota-label', text: w.label }),
      el('span', { class: 'quota-left' }, el('b', { text: w.balance }), w.left <= 0 && ' · sem saldo para usar'));
  }
  const used = Math.max(0, Math.min(100, 100 - w.left));
  const out = w.left <= 0;
  const bar = el('span', { class: 'usage-bar', 'aria-hidden': 'true' }, el('i'));
  bar.firstChild.style.setProperty('--pct', `${used}%`);
  return el('span', { class: `quota${out ? ' out' : ''}`, 'data-usage': usageLevel(used) },
    el('span', { class: 'quota-label', text: w.label }),
    bar,
    out
      ? el('span', { class: 'quota-left' }, el('b', { text: 'Esgotado' }), w.resetsAt && ` · renova ${shortDate(w.resetsAt)}`)
      : el('span', { class: 'quota-left', text: `${used}% usado` }));
}

// Monta (ou reaproveita) a régua do provedor escolhido: um modelo com cota ordena os outros por potência.
async function loadLadder(force) {
  const seq = ++omniSeq;
  const p = omniList.find((x) => x.id === draft.omniroute.provider);
  $('#brain-next').disabled = true;
  setBrainStatus('loading', 'Pensando na ordem dos modelos, do mais leve ao mais potente…');
  let t;
  try {
    t = await api.invoke('omniroute:ladder', p.id, !!force);
  } catch (e) {
    if (seq === omniSeq) setBrainStatus('todo', errText(e));
    return;
  }
  if (seq !== omniSeq) return;
  draft.omniroute.ready = true;
  renderLadder(t, p);
  $('#brain-next').disabled = false;
  setBrainStatus('ok', p.available ? `Pronto! Vou pensar com ${p.name}.` : `Pronto, mas ${p.name} está sem cota agora: eu volto a responder quando renovar.`);
}

// Níveis seguidos com o mesmo modelo viram uma linha só ("1–3 🪶 Gemini 3.1 Flash Lite").
function renderLadder(t, p) {
  const free = new Set(p.models.filter((m) => m.available).map((m) => m.id));
  const box = $('#omni-ladder');
  box.hidden = false;
  box.replaceChildren(
    el('div', { class: 'omni-top' },
      el('strong', { text: 'Régua de esforço' }),
      el('button', { type: 'button', class: 'link', text: 'Reordenar', onclick: () => loadLadder(true) })),
    el('small', { class: 'muted', text: t.by ? `Ordem sugerida pelo ${t.by}, do mais leve ao mais potente.` : 'Ordem estimada pelo nome dos modelos: nenhum modelo com cota pôde ordenar agora.' }),
    ladderList(t, (m) => !free.has(m)));
}

// "Sonnet · esforço equilibrado" no Claude; no OmniRoute só o nome do modelo (o esforço já vem nele).
function comboText(model, effort, t = state.brain) {
  const name = (t.models[model] || model).split(' · ')[0];
  return effort && t.efforts[effort] ? `${name} · esforço ${t.efforts[effort].toLowerCase()}` : name;
}

// A régua em linhas: níveis seguidos com a mesma combinação viram uma linha ("1–3 🪶 Gemini 3.1 Flash Lite").
// off(modelo): true quando o modelo está sem cota agora.
// onPick(nível): as linhas viram botões para escolher o nível (folha de esforço).
function ladderList(t, off = () => false, onPick = null) {
  const runs = [];
  t.levels.forEach((l, i) => {
    const last = runs.at(-1);
    if (last && last.model === l.model && last.effort === l.effort) last.to = i + 1;
    else runs.push({ model: l.model, effort: l.effort, emoji: l.emoji, name: l.name, from: i + 1, to: i + 1 });
  });
  return el('ol', { class: 'ladder' }, ...runs.map((r) => {
    const kids = [
      el('span', { class: 'ladder-lvl', text: r.from === r.to ? `${r.from}` : `${r.from}–${r.to}` }),
      logo(r.model) || el('span', { class: 'logo', 'aria-hidden': 'true', text: r.emoji }), // sem logo conhecido: o emoji do nível
      el('span', { class: 'ladder-name', text: comboText(r.model, r.effort, t) }),
      off(r.model) && el('small', { text: 'sem cota agora' }),
    ];
    return el('li', { class: off(r.model) ? 'off' : null, 'data-from': r.from, 'data-to': r.to },
      ...(onPick ? [el('button', { type: 'button', class: 'ladder-pick', title: r.name, onclick: () => onPick(r.from) }, ...kids)] : kids));
  }));
}

// Abre as configurações já na parte do cérebro (atalho da folha de esforço e do aviso de limite).
function openBrainSettings() {
  closeSheet();
  onboarding(1, true);
  showSettingsTab('cerebro');
}

async function checkMemory() {
  const ok = await api.invoke('memory:status');
  $('#mem-on').hidden = !ok;
  $('#mem-action').hidden = ok;
}
$('#mem-action').onclick = () => api.invoke('memory:install');

async function saveSetup() {
  if (!draft.userName.trim() || !draft.assistantName.trim()) return toast('Preencha os dois nomes.');
  if (draft.provider === 'omniroute' && !draft.omniroute.ready) return toast('Escolha um provedor do OmniRoute (e espere a régua ficar pronta).');
  const modeChanged = draft.windowMode !== state.mode;
  state = await api.invoke('setup:save', {
    userName: draft.userName,
    assistantName: draft.assistantName,
    openAtLogin: $('#openAtLogin').checked,
    showProgress: $('#showProgress').checked,
    windowMode: draft.windowMode,
    dirs: draft.dirs,
    hue: draft.hue,
    theme: draft.theme,
    provider: draft.provider,
    omniroute: draft.provider === 'omniroute' ? { provider: draft.omniroute.provider } : undefined,
    voice: { on: $('#voiceOn').checked, key: draft.voice.key },
  }, draft.avatar, draft.bgImage);
  if (draft.voice.pick) prefs.voice = draft.voice.pick; // prefs: voice-view.js
  if (draft.voice.ptt !== undefined) prefs.ptt = draft.voice.ptt;
  savePrefs();
  if (modeChanged) return; // a janela vai ser recriada no novo formato
  await loadTodos();
  showTab('home');
  if (settingsMode) toast('Configurações salvas.');
}
$('#finish').onclick = saveSetup;
$('#save-settings').onclick = saveSetup;
// Nada do rascunho foi aplicado ainda: voltar descarta, e showTab desfaz a prévia de cor e de foto.
$('#cancel-settings').onclick = () => showTab(tab);

$('#settings').onclick = () => {
  if (!$('#onboarding').hidden) { if (state.config) showTab(tab); } else onboarding(1, true);
};

// ---------------- início ----------------

const hello = () => {
  const h = new Date().getHours();
  return h < 5 ? 'Boa noite' : h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
};

function renderHome() {
  if (!document.body.classList.contains('talking')) {
    $('#greeting').textContent = `${hello()}, ${state.config.userName}.`;
    const d = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
    $('#today').textContent = d[0].toUpperCase() + d.slice(1);
    setStatus(summaryLine());
  }
  renderSpot();
  renderResume();
  renderGitHome();
  paintBrain();
}

// Painel do início: números do dia (tarefas e GitHub) e as pendências do GitHub por projeto.
// Cada projeto abre a folha de revisão (changesSheet, github-view.js): nada é salvo ou enviado sem passar por ela.
// Os pedidos vêm da internet: o painel aparece logo com o que é local e se completa quando chegam.
let homePrs = null; // null: ainda não chegou (ou o GitHub não está conectado)
async function renderGitHome(refresh = true) {
  const box = $('#git-home');
  const talking = () => document.body.classList.contains('talking');
  if (talking()) { box.hidden = true; $('#kpis').hidden = true; return; }
  const all = await api.invoke('projects:pending').catch(() => ({}));
  if (talking()) return;
  // arquivos com cara de senha nunca são salvos por aqui: não contam como pendência
  const savable = (i) => i.changes.filter((c) => !c.risky);
  const rows = (projects || []).filter((p) => all[p.path]?.git && (savable(all[p.path]).length || all[p.path].ahead));
  if (refresh) api.invoke('github:prs').then((r) => { homePrs = r.items; renderGitHome(false); }).catch(() => {});
  const prs = (homePrs || []).filter((p) => p.state !== 'draft');
  renderKpis(rows, prs);
  box.hidden = !rows.length && !prs.length;
  if (box.hidden) return box.replaceChildren();

  const files = rows.reduce((n, p) => n + savable(all[p.path]).length, 0);
  const ahead = rows.reduce((n, p) => n + (all[p.path].ahead || 0), 0);
  const projectRow = (p) => {
    const i = all[p.path];
    const n = savable(i).length;
    const lines = savable(i).reduce((t, c) => ({ add: t.add + (c.add || 0), del: t.del + (c.del || 0) }), { add: 0, del: 0 });
    return el('li', {}, el('button', { type: 'button', class: 'git-row', onclick: () => changesSheet(p, () => renderGitHome(false)) },
      projectBadge(p),
      el('span', { class: 'spot-text' }, el('strong', { text: p.name }),
        el('span', { class: 'git-meta' },
          i.branch && el('span', { class: 'chip' }, el('span', { html: icon('branch') }), i.branch),
          n > 0 && el('small', { text: `${n} ${n === 1 ? 'arquivo' : 'arquivos'}` }),
          n > 0 && (lines.add || lines.del) > 0 && diffStat(lines.add, lines.del),
          i.ahead > 0 && el('small', { class: 'go', text: `${i.ahead} para enviar` }),
          i.ahead == null && el('small', { text: 'fora do GitHub' }))),
      el('span', { class: 'git-go', html: icon('chevronRight') })));
  };
  const prRow = (p) => el('li', {}, el('button', {
    type: 'button', class: 'git-row',
    onclick: () => openSheet(`Pedido #${p.number}`, ...prDetail(p, () => { closeSheet(); return renderGitHome(); })),
  },
  el('span', { class: `pr-dot ${p.checks === 'fail' || p.state === 'changes' ? 'warn' : p.state === 'approved' ? 'ok' : ''}`, html: icon('branch') }),
  el('span', { class: 'spot-text' }, el('strong', { text: p.title }),
    el('span', { class: 'git-meta' }, el('small', { text: `${p.repo.split('/')[1]} #${p.number}` }), prChips(p))),
  el('span', { class: 'git-go', html: icon('chevronRight') })));

  const reload = el('button', { type: 'button', class: 'icon-btn', title: 'Atualizar', 'aria-label': 'Atualizar pendências', html: icon('refresh') });
  reload.onclick = () => { reload.disabled = true; renderGitHome(); };
  box.replaceChildren(el('div', { class: 'card git-home' },
    el('div', { class: 'git-head' }, el('span', { class: 'v-icon', html: icon('github') }),
      el('span', { class: 'spot-text' }, el('strong', { text: 'Pendências no GitHub' }),
        el('small', { text: [files && `${files} ${files === 1 ? 'arquivo para salvar' : 'arquivos para salvar'}`, ahead && `${ahead} para enviar`].filter(Boolean).join(' · ') || 'Tudo salvo e enviado' })),
      reload),
    rows.length > 0 && el('ul', { class: 'git-list' }, ...rows.slice(0, 4).map(projectRow)),
    rows.length > 4 && el('button', { type: 'button', class: 'link', text: `Ver os ${rows.length} projetos`, onclick: () => showTab('projects') }),
    prs.length > 0 && el('h3', { class: 'section-title', text: `Pedidos para juntar (${prs.length})` }),
    prs.length > 0 && el('ul', { class: 'git-list' }, ...prs.slice(0, 3).map(prRow)),
    prs.length > 3 && el('button', { type: 'button', class: 'link', text: 'Ver todos os pedidos', onclick: () => showTab('github') })));
}

// Os quatro números do topo; cada um leva para onde se resolve.
function renderKpis(rows, prs) {
  const s = todoData && summarize(todoData.todos, todoData.today);
  const tile = (ic, value, label, tone, go) => el('button', { type: 'button', class: `kpi${tone ? ` ${tone}` : ''}`, onclick: go },
    el('span', { class: 'kpi-icon', html: icon(ic) }), el('b', { text: value == null ? '—' : String(value) }), el('small', { text: label }));
  const failing = prs.filter((p) => p.checks === 'fail' || p.state === 'changes').length;
  $('#kpis').hidden = false;
  $('#kpis').replaceChildren(
    tile('calendar', s?.today.length, 'para hoje', null, () => showTab('todos')),
    tile('alert', s?.overdue.length, s?.overdue.length === 1 ? 'atrasada' : 'atrasadas', s?.overdue.length ? 'warn' : null, () => showTab('todos')),
    tile('upload', rows.length, 'a revisar', rows.length ? 'go' : null, () => $('#git-home').scrollIntoView({ behavior: 'smooth', block: 'nearest' })),
    tile('github', homePrs && prs.length, prs.length === 1 ? 'pedido' : 'pedidos', failing ? 'warn' : null, () => showTab('github')));
}

function summaryLine() {
  if (!todoData) return 'Como posso ajudar?';
  const s = summarize(todoData.todos, todoData.today);
  const parts = [];
  if (s.today.length) parts.push(`${s.today.length} ${s.today.length > 1 ? 'tarefas' : 'tarefa'} para hoje`);
  if (s.overdue.length) parts.push(`${s.overdue.length} ${s.overdue.length > 1 ? 'atrasadas' : 'atrasada'}`);
  return parts.length ? `Você tem ${parts.join(' e ')}.` : 'Nada pendente para hoje.';
}

// Destaque do início: uma tarefa por vez (a escolha está em spotlight(), todos-view.js).
let spotIndex = 0;

function renderSpot() {
  const box = $('#spot');
  box.hidden = !todoData;
  if (!todoData) return;
  const items = spotlight(todoData.todos, todoData.today);
  if (!items.length) {
    box.replaceChildren(el('button', { type: 'button', class: 'spot-card card spot-empty', onclick: () => showTab('todos') },
      el('span', { class: 'v-icon ok', html: icon('check') }),
      el('span', { class: 'spot-text' }, el('strong', { text: 'Tudo em dia' }), el('small', { text: 'Anotar uma nova tarefa' }))));
    return;
  }
  spotIndex %= items.length;
  const { t, lead } = items[spotIndex];
  const p = projectOf(t);
  box.replaceChildren(
    el('div', { class: 'spot-card card' },
      el('button', { type: 'button', class: 'spot-main', onclick: () => todoSheet(t) },
        p ? projectBadge(p) : el('span', { class: 'v-icon', html: icon('sparkles') }),
        el('span', { class: 'spot-text' },
          el('small', { class: 'spot-lead', text: lead }),
          el('strong', { text: t.title }),
          p && el('small', { text: p.name }))),
      el('button', { type: 'button', class: 'primary compact spot-view', 'aria-label': `Visualizar: ${t.title}`, text: 'Visualizar', onclick: () => todoSheet(t) })),
    items.length > 1 ? el('div', { class: 'spot-dots' }, ...items.map((_, i) => el('button', {
      type: 'button', 'aria-label': `Sugestão ${i + 1} de ${items.length}`, 'aria-current': String(i === spotIndex),
      onclick: () => { spotIndex = i; renderSpot(); },
    }))) : '');
}

// Passa para a próxima a cada 7 s; para com o mouse ou o foco em cima, e com "reduzir movimento".
const stillMotion = matchMedia('(prefers-reduced-motion: reduce)');
setInterval(() => {
  const box = $('#spot');
  if (!todoData || stillMotion.matches || document.hidden || !box.offsetParent || !$('#sheet').hidden || box.matches(':hover, :focus-within')) return;
  spotIndex += 1;
  renderSpot();
}, 7000);

async function loadTodos() {
  await loadProjects(); // nomes e ícones dos projetos para agrupar (todos-view.js)
  try {
    todoData = await api.invoke('todos:get');
  } catch (e) {
    todoData = null;
    toast(`Não consegui ler suas tarefas:${errText(e)}`);
  }
  const s = todoData && summarize(todoData.todos, todoData.today);
  const n = s ? s.overdue.length + s.today.length : 0;
  $('#badge').hidden = !n;
  $('#badge').textContent = n;
}

api.on('todos:changed', async () => {
  await loadTodos();
  if ($('#sheet').hidden && state?.config && !$(`#${tab}`).hidden) showTab(tab);
});

// ---------------- conversa ----------------

function setStatus(text) { $('#status').textContent = text; }
function setOrb(m) { document.body.dataset.orb = m; }

function setTalking(on) {
  document.body.classList.toggle('talking', on);
  $('#new-chat').hidden = !on;
  paintSize();
  paintTabs();
}

// Sai da resposta ao vivo sem pará-la: ela segue em segundo plano e vira uma aba "trabalhando".
function leaveTurn() {
  turn = null;
  busy = false;
  queued = null;
  paintQueued();
  $('#ask').classList.remove('busy');
  setOrb('idle');
}

// ---------------- abas: várias conversas em andamento ----------------
async function paintTabs() {
  const box = $('#chat-tabs');
  const list = await api.invoke('chats:tabs').catch(() => []);
  const talking = document.body.classList.contains('talking');
  box.hidden = !list.length && !talking;
  box.replaceChildren(...[
    talking && el('button', { type: 'button', class: 'chat-tab chat-tab-home', title: 'Voltar ao início (a conversa fica aberta numa aba)', html: `${icon('home')} Início`, onclick: newChat }),
    ...list.map((c) => el('span', { class: `chat-tab${c.current && talking ? ' on' : ''}${c.working ? ' working' : ''}` },
      el('button', {
        type: 'button', class: 'chat-tab-open', title: c.working ? `${c.title} · trabalhando nisso` : c.title,
        'aria-current': c.current && talking ? 'true' : null, onclick: () => (c.current && talking ? null : openChat(c.id)),
      }, el('span', { class: 'chat-tab-dot', 'aria-hidden': 'true' }), el('span', { class: 'chat-tab-title', text: c.title })),
      el('button', { type: 'button', class: 'chat-tab-x', title: 'Encerrar conversa', 'aria-label': `Encerrar: ${c.title}`, html: icon('x'), onclick: () => closeTab(c) }))),
    list.length > 1 && el('button', { type: 'button', class: 'link chat-tab-clean', text: 'Limpar', title: 'Encerrar as conversas paradas', onclick: cleanTabs }),
  ].filter(Boolean));
}
api.on('chats:tabs', () => state?.config && paintTabs());

// Encerrar tira das abas (fica nas conversas anteriores). Se ela ainda trabalhava, para.
async function closeTab(c) {
  try { await api.invoke('chats:close', c.id); } catch (e) { return toast(errText(e)); }
  if (c.current) newChat();
  toast('Conversa encerrada. Ela continua nas conversas anteriores.');
}

async function cleanTabs() {
  const n = await api.invoke('chats:close-idle').catch((e) => { toast(errText(e)); return null; });
  if (n != null) toast(n ? `${n} ${n === 1 ? 'conversa parada encerrada' : 'conversas paradas encerradas'}.` : 'Nenhuma conversa parada para encerrar.');
}

function newChat() {
  leaveTurn();
  api.invoke('chat:reset');
  queued = null; // sobra da fila (ex.: parou no limite de uso) não vai para a conversa nova
  paintQueued();
  chatCtx = 0;
  setCarry(null);
  $('#feed').replaceChildren();
  setTalking(false);
  setOrb('idle');
  renderHome();
  $('#msg').focus();
}
$('#new-chat').onclick = newChat;

// files: [{ name, path }] anexados; voice: a mensagem foi falada (a resposta vem curta, para ler em voz alta).
// Devolve false se não deu para mandar agora (já tem resposta chegando ou nada para mandar).
function send(text, { files = [], voice = false } = {}) {
  text = text.trim() || (files.length ? 'Dê uma olhada no que eu anexei.' : '');
  if (busy || !text) return false;
  busy = true;
  $('#ask').classList.add('busy');
  setTalking(true);
  setOrb('thinking');
  const item = turnEl(text, files.map((f) => f.name), voice);
  $('#feed').append(item);
  item.scrollIntoView({ behavior: 'smooth', block: 'end' });
  for (const b of $$('.turn-action')) b.remove(); // botões só valem no último turno
  $('#resume').hidden = true;
  turn = { el: item, text: '', steps: [], mode: chatMode };
  paintSend();
  api.invoke('chat:send', text, { files: files.map((f) => f.path), voice, carry: carry?.id }).catch((err) => finish(errText(err)));
  setCarry(null);
  return true;
}

// ---------------- tamanho da conversa ----------------
// A cada mensagem o modelo relê a conversa inteira: quanto maior, mais gasta até um pedido simples.
// Igual a SIZES em src/chats.js: a partir de quanto o Claude resume a conversa sozinho.
const SIZES = { short: 100000, medium: 200000, long: 400000, off: null };
const SIZE_INFO = {
  short: ['Curta', 'Resumo cedo. Gasta menos e lembra menos detalhes antigos.'],
  medium: ['Média', 'O equilíbrio para o dia a dia.'],
  long: ['Longa', 'Lembra mais da conversa, e cada mensagem gasta mais.'],
  off: ['Sem limite', 'Não resumo nem aviso nada. A conversa cresce até o máximo do modelo.'],
};
const WEIGHT = { light: 'leve', mid: 'média', heavy: 'pesada' };
let chatCtx = 0; // tokens que a próxima mensagem relê (vem a cada resposta)
let carry = null; // { id, title }: resumo de outra conversa que vai junto na próxima mensagem

const tokensText = (n) => (n >= 1000 ? `${Math.round(n / 1000)} mil tokens` : `${n} tokens`);
const sizeLimit = () => SIZES[state.chatSize] || SIZES.medium; // "sem limite" mede pela média
function weight(n) {
  const r = n / sizeLimit();
  return r < 0.5 ? 'light' : r < 0.8 ? 'mid' : 'heavy';
}

function paintSize() {
  const b = $('#size-btn');
  b.hidden = !chatCtx || !document.body.classList.contains('talking');
  if (b.hidden) return;
  const w = weight(chatCtx);
  b.dataset.weight = w;
  b.innerHTML = `<span class="size-bars" aria-hidden="true"><i></i><i></i><i></i></span><span>Conversa ${WEIGHT[w]}</span>`;
  b.title = `Cada mensagem relê cerca de ${tokensText(chatCtx)}.${w === 'heavy' ? ' Assunto novo? Vale começar um chat novo.' : ''}`;
  b.setAttribute('aria-label', `Conversa ${WEIGHT[w]}. ${b.title} Toque para ver as opções.`);
}

function setCarry(c) {
  carry = c;
  const box = $('#carry');
  box.hidden = !c;
  box.replaceChildren(...(c ? [el('span', { class: 'attach-chip', title: `Levo o essencial de "${c.title}" junto com a próxima mensagem` },
    el('span', { class: 'attach-name', html: `${icon('sparkles')} Resumo de: ${esc(c.title)}` }),
    el('button', { type: 'button', 'aria-label': 'Não levar o resumo', html: icon('x'), onclick: () => { setCarry(null); msg.focus(); } }))] : []));
}

// Chat novo levando o essencial deste: a próxima mensagem vai com o resumo, sem reler a conversa antiga.
async function carryToNew() {
  if (busy) return toast('Espere eu terminar esta resposta.');
  const info = await api.invoke('chat:info').catch(() => null);
  closeSheet();
  newChat();
  if (info) setCarry(info);
  toast('Chat novo. Escreva o próximo pedido e eu levo o resumo junto.');
}

function sizeSheet() {
  const box = el('div', { class: 'size-sheet' });
  const paint = () => {
    const lim = SIZES[state.chatSize];
    const w = weight(chatCtx);
    const bar = el('span', { class: 'usage-bar', 'aria-hidden': 'true' }, el('i'));
    bar.firstChild.style.setProperty('--pct', `${Math.min(100, Math.round((chatCtx / sizeLimit()) * 100))}%`);
    const seg = segmented(Object.entries(SIZE_INFO).map(([k, [label]]) => [k, label]), () => state.chatSize, async (v) => {
      if (busy) return toast('Espere eu terminar esta resposta.'); // trocar reinicia o processo
      try { state.chatSize = await api.invoke('chat:size', v); } catch (e) { toast(errText(e)); }
      paint();
      paintSize();
    });
    seg.setAttribute('aria-label', 'Quando resumir a conversa');
    box.replaceChildren(
      el('p', { class: 'hint', text: 'A cada mensagem eu releio a conversa inteira. Quanto maior ela fica, mais cada pedido gasta, até um pedido simples.' }),
      chatCtx ? el('section', { class: 'sheet-sec' },
        el('div', { class: 'meter', 'data-weight': w },
          el('div', {}, el('strong', { text: 'Esta conversa' }), ` · ${WEIGHT[w]}`),
          bar,
          el('small', { text: `Cerca de ${tokensText(chatCtx)} por mensagem${lim ? `. Resumo sozinho perto de ${tokensText(lim)}.` : '.'}` })),
        el('button', { type: 'button', class: 'primary', html: `${icon('sparkles')} Continuar em chat novo com resumo`, onclick: carryToNew })) : null,
      el('section', { class: 'sheet-sec' },
        el('h3', { text: 'Quando resumir a conversa' }),
        seg,
        el('p', { class: 'hint', text: SIZE_INFO[state.chatSize][1] })),
      el('p', { class: 'tip', html: `${icon('lightbulb')} ${esc('Assunto novo, chat novo. E evite retomar uma conversa longa depois de 1 hora parada: nessa hora ela é relida inteira pelo preço cheio.')}` }));
  };
  paint();
  openSheet('Tamanho da conversa', box);
}
$('#size-btn').onclick = sizeSheet;

const idleText = (m) => (m < 60 ? 'quase 1 hora' : m < 1440 ? `${Math.floor(m / 60)} h` : `${Math.floor(m / 1440)} ${m < 2880 ? 'dia' : 'dias'}`);

// Antes de mandar: se seguir nesta conversa vai reler tudo sem desconto (parada há 1 h ou outro modelo), pergunta o caminho.
async function sendBox() {
  const talking = document.body.classList.contains('talking');
  const info = talking && !carry ? await api.invoke('chat:info').catch(() => null) : null;
  if (info?.ask) return askCost(info);
  if (send(msg.value, { files: attachments })) clearBox();
}

function askCost(info) {
  const box = $('#mode-ask');
  const size = tokensText(info.ctx);
  const why = info.ask.why === 'model'
    ? `Você trocou o nível de esforço, e o novo modelo precisa ler esta conversa inteira do zero (${size}).`
    : `Esta conversa está parada há ${idleText(info.ask.minutes)}. Para seguir nela, eu releio tudo do zero (${size}).`;
  const go = (how) => {
    box.hidden = true;
    if (how !== 'here') {
      newChat();
      if (how === 'recap') setCarry(info);
    }
    if (send(msg.value, { files: attachments })) clearBox();
  };
  box.replaceChildren(
    el('span', { class: 'mode-ask-q', html: `${icon('alert')} ${esc('Seguir aqui vai gastar bem mais que o normal')}` }),
    el('small', { class: 'mode-ask-why', text: why }),
    el('div', { class: 'mode-ask-row' },
      el('button', { type: 'button', class: 'primary compact', html: `${icon('sparkles')} Chat novo com resumo`, title: 'Levo só o essencial desta conversa', onclick: () => go('recap') }),
      el('button', { type: 'button', class: 'ghost-btn compact', html: `${icon('plus')} Chat novo, só este pedido`, title: 'Para um pedido que não depende desta conversa', onclick: () => go('fresh') }),
      el('button', { type: 'button', class: 'ghost-btn compact', html: `${icon('chat')} Seguir aqui`, onclick: () => go('here') })));
  box.hidden = false;
  $('button', box).focus();
}

// Respondendo e caixa vazia: o botão vira "Parar"; com texto, a mensagem vai para a fila.
function paintSend() {
  const stop = busy && !$('#msg').value.trim() && !attachments.length;
  const b = $('.send');
  b.innerHTML = icon(stop ? 'stop' : 'send');
  b.title = stop ? 'Parar a resposta (Esc)' : busy ? 'Mando assim que eu terminar' : '';
  b.setAttribute('aria-label', stop ? 'Parar' : 'Enviar');
}

// Mensagem escrita enquanto a resposta chega: vai sozinha quando ela termina (ou quando a pessoa para).
let queued = null; // { text, files }
function paintQueued() {
  const keep = queued || leftQueue; // a que sobrou da última vez fica até ser retomada ou dispensada
  store.set('queued', keep ? JSON.stringify(keep) : '');
  const box = $('#queued');
  box.hidden = !queued;
  box.replaceChildren(...(queued ? [el('span', { class: 'attach-chip', title: queued.text },
    el('span', { class: 'attach-name', html: `${icon('clock')} Em seguida: ${esc(queued.text || 'arquivos anexados')}` }),
    el('button', { type: 'button', 'aria-label': 'Tirar da fila', html: icon('x'), onclick: () => { queued = null; paintQueued(); $('#msg').focus(); } }))] : []));
}

const readQueue = () => { try { return JSON.parse(store.get('queued') || 'null'); } catch { return null; } };
let leftQueue = null;

const CONTINUE = 'Continue de onde paramos. Antes, confira o que já foi feito e não repita; faça só o que falta.';
async function resumeTurn(mode) {
  if (busy) return toast('Espere eu terminar esta resposta.');
  await setChatMode(mode || 'chat');
  send(CONTINUE);
}
function continueButton(item, t) {
  if (t.limit?.tooBig) return;
  $('.answer', item).append(el('button', { type: 'button', class: 'primary compact turn-action', text: 'Continuar de onde parei', onclick: () => resumeTurn(t.mode) }));
}

// Marco de parada: só depois de planejar ou implementar (conversa não ganha). action false: sem botão.
const MARKS = {
  build: ['flag', 'Ponto de controle', 'Implementação concluída'],
  plan: ['map', 'Parada para revisão', 'Plano pronto'],
};
function addMark(item, t, action = true) {
  if (!MARKS[t.mode]) return;
  const [ic, lead, title] = MARKS[t.mode];
  // depois de implementar num projeto, o próximo passo é conferir e enviar a mudança (na página do projeto); fora de projeto, nada a fazer
  const inProject = projects.some((p) => p.path === state.workdir);
  const go = t.mode === 'plan'
    ? ['Implementar', async () => { if (busy) return toast('Espere eu terminar esta resposta.'); await setChatMode('build'); send('pode implementar'); }]
    : inProject && ['Conferir e enviar a mudança', () => { projectOpen = state.workdir; showTab('projects'); }];
  $('.answer', item).append(el('div', { class: `mark mark-${t.mode}`, role: 'status' },
    el('span', { class: 'mark-icon', html: icon(ic) }),
    el('div', { class: 'mark-text' }, el('small', { text: `${lead} · ${when(t.at || new Date().toISOString())}` }), el('strong', { text: title })),
    action && go && el('button', { type: 'button', class: 'primary compact turn-action', text: go[0], title: t.mode === 'build' ? 'Abre o projeto: lá você vê o que mudou e envia' : '', onclick: go[1] }),
    // terminou de implementar numa conversa que já pesa: é a melhor hora de trocar de chat
    action && t.mode === 'build' && chatCtx > 0 && weight(chatCtx) !== 'light'
      && el('button', { type: 'button', class: 'ghost-btn compact turn-action', html: `${icon('plus')} Próximo assunto em chat novo`, title: 'Esta conversa já está grande: num chat novo, o próximo pedido gasta bem menos', onclick: newChat })));
}

// Cartão no início: conversa que ficou pela metade e mensagem que ficou na fila.
async function renderResume() {
  const box = $('#resume');
  const c = await api.invoke('chats:pending').catch(() => null);
  const q = leftQueue;
  box.hidden = document.body.classList.contains('talking') || (!c && !q);
  if (box.hidden) return box.replaceChildren();
  const why = { interrupted: 'O app fechou no meio da resposta.', limit: 'Paramos no limite de uso.', error: 'Algo deu errado no meio.' };
  const dropQueue = () => { leftQueue = null; store.set('queued', ''); };
  const go = async () => {
    if (!c) { // só a mensagem: volta para a caixa, quem envia é a pessoa
      msg.value = q.text;
      attachments = q.files || [];
      dropQueue(); paintAttachments(); fitMsg(); renderResume(); return msg.focus();
    }
    const last = await openChat(c.id);
    if (!last) return;
    if (q) { queued = q; leftQueue = null; paintQueued(); }
    await resumeTurn(last.mode);
  };
  box.replaceChildren(el('div', { class: 'spot-card card resume-card' },
    el('span', { class: 'v-icon', html: icon('clock') }),
    el('span', { class: 'spot-text' },
      el('small', { class: 'spot-lead', text: c ? why[c.resume] : 'Ficou uma mensagem na fila.' }),
      el('strong', { text: c ? c.title : q.text }),
      c && q && el('small', { text: `Depois: ${q.text}` })),
    el('button', { type: 'button', class: 'primary compact', text: c ? 'Continuar de onde paramos' : 'Retomar', onclick: go }),
    el('button', { type: 'button', class: 'link', text: 'Dispensar', onclick: async () => { if (c) await api.invoke('chats:dismiss', c.id).catch((e) => toast(errText(e))); dropQueue(); renderResume(); } })));
}

function turnEl(q, files = [], voice = false) {
  const name = state.config?.assistantName || 'Agent Staff';
  return el('article', { class: 'turn' },
    el('p', { class: voice ? 'q spoken' : 'q', text: q, title: voice ? 'Dito por voz' : null }),
    files.length > 0 && el('div', { class: 'q-files' }, ...files.map((n) => el('span', { class: 'attach-chip', html: `${icon('clip')} ${esc(n)}` }))),
    // quem responde, como num grupo: foto e nome do assistente
    el('div', { class: 'who' },
      state.avatar ? el('img', { class: 'who-pic', src: state.avatar, alt: '' }) : el('span', { class: 'who-pic who-letter', text: name.trim()[0]?.toUpperCase() || '?' }),
      el('strong', { text: name })),
    el('div', { class: 'answer' },
      el('ol', { class: 'tl' }),
      el('div', { class: 'doing', role: 'status' },
        el('span', { class: 'typing', 'aria-hidden': 'true', html: '<i></i><i></i><i></i>' }),
        el('span', { class: 'doing-text', text: 'Pensando…' }))));
}

// Igual a addStep em src/chats.js (a conversa salva monta a mesma linha do tempo).
function addStep(steps, e) {
  const last = steps.at(-1);
  if (e.type === 'delta') {
    if (last && 'text' in last) last.text += e.text; else steps.push({ text: e.text });
  } else if (last?.tool === e.label) last.n += 1;
  else steps.push({ tool: e.label, icon: e.icon, n: 1, ...(e.color && { color: e.color }), ...(e.agent && { agent: e.agent, name: e.name }) });
}

// Um trecho longo vira vários balões, um por parágrafo. Não corta no meio de ``` ou :::,
// e mantém título com o parágrafo seguinte e itens de lista juntos.
const LIST = /^\s*([-*]|\d+\.)\s/;
function bubbles(text) {
  const out = [];
  let open = false;
  for (const part of text.split(/\n{2,}/)) {
    const prev = out.at(-1);
    const glue = prev != null && (open || /^#{1,6} [^\n]*$/.test(prev.trim()) || (LIST.test(part) && LIST.test(prev.split('\n').at(-1))));
    if (glue) out[out.length - 1] += `\n\n${part}`; else out.push(part);
    if ((part.match(/^(```|:::)/gm) || []).length % 2) open = !open;
  }
  return out.filter((c) => c.trim());
}

const HEX = /^#[0-9a-f]{6}$/i;

// Barrinha "3 de 5 · 60%" quando o assistente monta a lista de passos (opção nas Configurações).
function paintProgress(item, { done, total }) {
  let bar = $('.tl-progress', item);
  if (!bar) {
    bar = el('div', { class: 'tl-progress', role: 'progressbar', 'aria-label': 'Progresso estimado', 'aria-valuemin': '0', 'aria-valuemax': '100' });
    $('.answer', item).prepend(bar);
  }
  const pct = Math.round((done / total) * 100);
  bar.setAttribute('aria-valuenow', String(pct));
  bar.innerHTML = `<span>${done} de ${total} · ${pct}%</span><span class="tl-progress-track"><i></i></span>`;
  $('.tl-progress-track i', bar).style.width = `${pct}%`; // style="" é bloqueado pela janela (CSP)
}

// Desenha a linha do tempo reaproveitando os itens que não mudaram (o streaming não pisca).
function paintSteps(item, steps) {
  item.steps = steps; // loadPersonas redesenha quando a ficha chega ou muda
  const box = $('.tl', item);
  const times = (s) => (s.n > 1 ? ` <small>· ${s.n}×</small>` : '');
  const rows = steps.flatMap((s) => {
    if (!s.tool) return bubbles(s.text ?? '').map((c) => ['tl-text md', md(c)]);
    if (!HEX.test(s.color)) return [['tl-tool', `<span class="tl-dot">${icon(s.icon)}</span><span>${esc(s.tool)}${times(s)}</span>`]];
    // ajudante: entra na conversa com foto e nome, como alguém num grupo (conversas antigas não têm a chave: rosto pela cor)
    const p = { avatar: s.icon, color: s.color, name: s.name, ...personaMap[s.agent] };
    const name = s.name && s.tool.startsWith(s.name) ? p.name || s.name : '';
    const rest = name ? s.tool.slice(s.name.length) : s.tool;
    return [['tl-tool tl-agent', `<img class="tl-pic" src="${esc(agentPic(p))}" alt=""><span>${name ? `<b class="tl-name">${esc(name)}</b>` : ''}${esc(rest)}${times(s)}</span>`, p.color]];
  });
  rows.forEach(([cls, html, color], i) => {
    let li = box.children[i];
    if (!li || li.className !== cls) {
      const n = el('li', { class: cls });
      if (li) li.replaceWith(n); else box.append(n);
      li = n;
    }
    if (li.html !== html) { li.innerHTML = html; li.html = html; }
    if (color) li.style.setProperty('--c', color);
  });
  while (box.children.length > rows.length) box.lastChild.remove();
  for (const b of $$('.v-add', box)) {
    if (added.has(`${b.dataset.title}|${b.dataset.due}`)) markAdded(b);
  }
}

function markAdded(b) {
  b.disabled = true;
  b.innerHTML = `${icon('check')} Anotado`;
}

api.on('chat:event', (e) => {
  if (e.type === 'ctx') { chatCtx = e.tokens; return paintSize(); }
  if (!turn) return;
  if (e.type === 'ask') return askCard(turn.el, e);
  if (e.type === 'delta' || e.type === 'tool') {
    addStep(turn.steps, e);
    paintSteps(turn.el, turn.steps);
    if (e.progress?.total && state.config.showProgress) paintProgress(turn.el, e.progress);
    $('#feed').scrollTop = $('#feed').scrollHeight;
  }
  if (e.type === 'delta') {
    turn.text += e.text;
    $('.doing', turn.el).hidden = true;
    setOrb('talking');
  } else if (e.type === 'tool') {
    setOrb('thinking');
    $('.doing', turn.el).hidden = false; // a ação já está na linha do tempo; aqui só "pensando"
    if (turn.text) turn.text += '\n\n';
  } else {
    finish(e.error || (e.type !== 'done' ? e.text || 'O cérebro parou de responder.' : null), e.limit, e.stopped);
  }
});

function finish(error, limit, stopped) {
  const t = turn;
  if (t) endTurn(t.el, error, limit);
  turn = null;
  busy = false;
  $('#ask').classList.remove('busy');
  setOrb('idle');
  if (t && !stopped) {
    if (error || limit) continueButton(t.el, { mode: t.mode, limit });
    else addMark(t.el, t, !t.onDone); // "Gerar plano" já põe o próprio botão
  }
  if (!error && !limit) t?.onDone?.(t.text, t.el);
  window.dispatchEvent(new CustomEvent('turn-end', { detail: { error, limit } })); // a conversa por voz escuta
  // no limite de uso a fila espera; se a voz já mandou outra coisa, também (send devolve false)
  if (queued && !limit && send(queued.text, { files: queued.files })) { queued = null; paintQueued(); }
  paintSend();
  paintTabs();
}

// Pedido de permissão no meio da resposta: ela fica parada até a pessoa escolher, e segue sozinha se permitir.
function askCard(item, e) {
  const card = el('div', { class: 'v-card ask-card', role: 'alert' });
  const pick = async (allow) => {
    $$('button', card).forEach((b) => { b.disabled = true; });
    const ok = await api.invoke('chat:answer', e.id, allow).catch(() => false);
    card.classList.add('answered');
    card.replaceChildren(el('small', { html: ok ? `${icon(allow ? 'check' : 'x')} ${allow ? 'Você permitiu. Sigo daqui.' : 'Você não permitiu. Sigo sem isso.'}` : 'Esse pedido já tinha encerrado.' }));
  };
  card.append(el('span', { class: 'v-icon', html: icon('lock') }),
    el('div', {},
      el('strong', { class: 'v-title', text: 'Preciso da sua permissão' }),
      el('p', { text: e.label }),
      e.detail && el('code', { class: 'ask-detail', text: e.detail }),
      el('div', { class: 'mode-ask-row' },
        el('button', { type: 'button', class: 'primary compact', html: `${icon('check')} Permitir`, onclick: () => pick(true) }),
        el('button', { type: 'button', class: 'ghost-btn compact', text: 'Não permitir', onclick: () => pick(false) }))));
  $('.answer', item).append(card);
  setOrb('idle');
  $('button', card).focus();
  $('#feed').scrollTop = $('#feed').scrollHeight;
}

// Fecha o cartão da resposta: tira o "pensando" e mostra o aviso de limite ou de erro, se houver.
function endTurn(item, error, limit) {
  $('.doing', item)?.remove();
  $$('.ask-card:not(.answered)', item).forEach((c) => c.remove()); // a resposta acabou (ex.: parada): o pedido não vale mais
  if (limit) {
    const why = limit.tooBig
      ? 'O que eu preciso enviar não cabe no limite desta conta. Comece uma conversa nova ou troque de cérebro.'
      : `Chegamos ao limite de uso por agora. ${limit.resets ? `Volto a responder por volta das ${limit.resets}.` : 'Volto a responder quando a cota renovar.'} Suas tarefas continuam funcionando normalmente.`;
    $('.answer', item).append(el('div', { class: 'v-card limit', role: 'alert' },
      el('span', { class: 'v-icon', html: icon('clock') }),
      el('div', {},
        el('strong', { class: 'v-title', text: limit.tooBig ? 'Pedido grande demais' : 'Preciso de uma pausa' }),
        el('p', { text: why }),
        el('button', { type: 'button', class: 'link', text: limit.tooBig ? 'Trocar de cérebro' : 'Trocar de cérebro enquanto isso', onclick: openBrainSettings }),
        el('details', {}, el('summary', { text: 'Detalhes' }), el('pre', { text: error })))));
  } else if (error) {
    $('.answer', item).append(el('div', { class: 'oops' },
      el('p', { text: 'Hmm, não consegui terminar isso agora. Pode tentar de novo?' }),
      el('details', {}, el('summary', { text: 'Detalhes' }), el('pre', { text: error }))));
  }
}

// ---------------- conversas anteriores ----------------

const when = (iso) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
// Nas conversas: "Hoje, 14:30", "Ontem, 09:10" ou a data
const whenDay = (iso) => `${dayWords(localDay(new Date(iso)))}, ${new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
const HISTORY_PAGE = 10;

// As 10 mais recentes, "Ver mais" de 10 em 10 e a busca (título, última pergunta e pasta) em todas.
async function historySheet() {
  let list = [];
  try { list = await api.invoke('chats:list'); } catch (e) { return toast(errText(e)); }
  if (!list.length) return openSheet('Conversas anteriores', empty('list', 'Nenhuma conversa ainda', 'O que a gente conversar fica guardado aqui para você retomar depois.'));
  let shown = HISTORY_PAGE;
  const box = el('ul', { class: 'history' });
  const search = el('input', { type: 'search', class: 'history-search', placeholder: 'Buscar nas conversas…', 'aria-label': 'Buscar nas conversas', oninput: () => { shown = HISTORY_PAGE; paint(); } });
  const more = el('button', { type: 'button', class: 'ghost-btn history-more', onclick: () => { shown += HISTORY_PAGE; paint(); } });
  const remove = (c) => el('button', {
    type: 'button', class: 'remove', title: 'Apagar conversa', 'aria-label': `Apagar: ${c.title}`, html: icon('trash'),
    onclick: async (e) => {
      const b = e.currentTarget;
      if (!b.dataset.armed) { // dois toques, como nos outros botões de excluir
        b.dataset.armed = '1';
        b.title = 'Toque de novo para apagar';
        setTimeout(() => { delete b.dataset.armed; b.title = 'Apagar conversa'; }, 3500);
        return;
      }
      try {
        await api.invoke('chats:remove', c.id);
        list = list.filter((x) => x.id !== c.id);
        paint();
      } catch (err) { toast(errText(err)); }
    },
  });
  const card = (c) => el('li', {},
    el('button', { type: 'button', class: 'history-main', onclick: () => openChat(c.id) },
      el('span', { class: 'history-icon', html: icon(c.auto ? 'wrench' : 'chat') }),
      el('span', { class: 'history-text' },
        el('strong', { text: c.title }, c.closed && el('span', { class: 'history-closed', text: ' · encerrada' })),
        c.last &&el('span', { class: 'history-last', text: c.last }),
        el('small', {}, `${whenDay(c.updated)} ·${c.turns} ${c.turns > 1 ? 'mensagens' : 'mensagem'}`,
          c.workdir !== state.globalDir && el('span', { class: 'history-place', html: ` · ${icon('folder')} ${esc(base(c.workdir))}` })))),
    remove(c));
  function paint() {
    const q = norm(search.value);
    const found = q ? list.filter((c) => norm(`${c.title} ${c.last} ${base(c.workdir)}`).includes(q)) : list;
    box.replaceChildren(...found.slice(0, shown).map(card));
    if (!found.length) box.append(el('li', { class: 'history-none', text: list.length ? 'Nenhuma conversa com essas palavras.' : 'Nenhuma conversa ainda.' }));
    more.hidden = found.length <= shown;
    more.innerHTML = `${icon('plus')} Ver mais (${found.length - shown} restantes)`;
  }
  paint();
  openSheet('Conversas anteriores', search, box, more);
}
$('#history').onclick = historySheet;

// Reabre uma conversa: mostra o que foi dito e a próxima mensagem continua de onde parou.
async function openChat(id) {
  let r;
  try { r = await api.invoke('chat:open', id); } catch (e) { return toast(errText(e)); }
  leaveTurn(); // a que respondia agora segue em segundo plano
  state.workdir = r.workdir;
  chatCtx = r.chat.ctx || 0;
  setCarry(null);
  $('#feed').replaceChildren(...r.chat.turns.map((t, n) => {
    const item = turnEl(t.q, t.files, t.voice);
    // conversas antigas, de antes da linha do tempo: as fontes no começo e o texto todo depois
    const steps = t.steps || [...(t.sources || []).map(([s, ic]) => ({ tool: s, icon: ic, n: 1 })), { text: t.a }];
    paintSteps(item, steps);
    const last = n === r.chat.turns.length - 1;
    if (last && r.live) { // ainda respondendo: volta a acompanhar ao vivo
      turn = { el: item, text: t.a, steps, mode: t.mode || r.mode };
      if (r.ask) queueMicrotask(() => askCard(item, r.ask)); // pedido feito enquanto a conversa estava em segundo plano
      return item;
    }
    endTurn(item, t.error, t.limit);
    if (t.end && !t.error && !t.stopped) addMark(item, t, last);
    else if (last && !t.stopped) continueButton(item, t);
    return item;
  }));
  if (r.live) {
    busy = true;
    $('#ask').classList.add('busy');
    setOrb('thinking');
    chatMode = r.mode;
    if (modePref !== 'auto') modePref = chatMode;
    paintChatMode();
  }
  paintSend();
  setTalking(true);
  showTab('home');
  $('#resume').hidden = true;
  $('#feed').scrollTop = $('#feed').scrollHeight;
  msg.focus();
  return r.chat.turns.at(-1); // quem retoma precisa do modo do último turno
}
api.on('chat:show', (id) => state?.config && openChat(id));

// Sugestão "Lembrar" dentro da resposta → vira lembrete de verdade.
$('#feed').onclick = async (e) => {
  const b = e.target.closest('.v-add');
  if (!b || b.disabled) return;
  if (b.dataset.id) {
    const t = (await api.invoke('todos:get')).todos.find((x) => x.id === b.dataset.id);
    if (!t) return toast('Não achei essa tarefa.');
    if (t.status === 'done') return toast('Essa tarefa já está concluída.');
    return doTask(t, projectOf(t)?.path || '');
  }
  try {
    const project = state.workdir !== state.globalDir ? base(state.workdir) : '';
    todoData = await api.invoke('todos:upsert', { title: b.dataset.title, due: b.dataset.due || null, project });
    added.add(`${b.dataset.title}|${b.dataset.due}`);
    markAdded(b);
    await loadTodos();
    toast('Anotado nas suas tarefas.');
  } catch (err) {
    toast(errText(err));
  }
};

// Caixa de mensagem: Enter envia, Shift+Enter quebra a linha, cresce com o texto.
const msg = $('#msg');
const fitMsg = () => { msg.style.height = 'auto'; msg.style.height = `${msg.scrollHeight}px`; };
msg.oninput = () => { fitMsg(); paintSend(); $('#mode-ask').hidden = true; };
msg.onkeydown = (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('#ask').requestSubmit(); }
  if (e.key === 'Escape' && busy) api.invoke('chat:stop');
};
// Só o clique para: Enter com a caixa vazia não interrompe nada.
$('.send').onclick = (e) => {
  if (busy && !msg.value.trim() && !attachments.length) { e.preventDefault(); api.invoke('chat:stop'); }
};
$('#ask').onsubmit = async (e) => {
  e.preventDefault();
  if (busy) {
    if (!msg.value.trim() && !attachments.length) return;
    // várias mensagens na fila viram uma só, na ordem em que foram escritas
    queued = { text: [queued?.text, msg.value.trim()].filter(Boolean).join('\n\n'), files: [...(queued?.files || []), ...attachments] };
    paintQueued();
    return clearBox();
  }
  if (!msg.value.trim() && !attachments.length) return;
  if (modePref === 'auto') {
    const g = guessMode(msg.value, chatMode);
    if (!g.sure && g.mode !== chatMode) return askMode(g.mode);
    await setChatMode(g.mode);
  }
  sendBox();
};
function clearBox() {
  msg.value = '';
  attachments = [];
  $('#mode-ask').hidden = true;
  paintAttachments();
  fitMsg();
}

// ---------------- anexos ----------------
// Vão só os caminhos: o Claude abre cada arquivo (texto, PDF, imagem) com a ferramenta de leitura.
let attachments = []; // [{ name, path }]
const MAX_ATTACH = 10; // o mesmo limite do processo principal

function paintAttachments() {
  const box = $('#attachments');
  box.hidden = !attachments.length;
  box.replaceChildren(...attachments.map((a, i) => el('span', { class: 'attach-chip', title: a.path },
    el('span', { class: 'attach-name', html: `${icon('clip')} ${esc(a.name)}` }),
    el('button', { type: 'button', 'aria-label': `Tirar ${a.name}`, html: icon('x'), onclick: () => { attachments.splice(i, 1); paintAttachments(); msg.focus(); } }))));
  paintSend();
}

function attach(files) {
  for (const f of files) {
    const p = api.filePath(f);
    if (!p) { toast('Esse arquivo não tem um lugar no computador. Salve ele antes e anexe de novo.'); continue; }
    if (!attachments.some((a) => a.path === p)) attachments.push({ name: f.name, path: p });
  }
  if (attachments.length > MAX_ATTACH) toast(`Dá para anexar até ${MAX_ATTACH} arquivos por mensagem.`);
  attachments = attachments.slice(0, MAX_ATTACH);
  paintAttachments();
  msg.focus();
}
$('#attach').innerHTML = icon('clip');
$('#attach').onclick = () => $('#attach-file').click();
$('#attach-file').onchange = (e) => { attach(e.target.files); e.target.value = ''; };
// Arrastar um arquivo para a caixa anexa; solto em qualquer outro lugar, não faz nada
// (sem isso a janela abriria o arquivo no lugar do app).
for (const ev of ['dragover', 'drop']) document.addEventListener(ev, (e) => e.preventDefault());
$('#ask').addEventListener('dragover', () => $('#ask').classList.add('drop'));
$('#ask').addEventListener('dragleave', () => $('#ask').classList.remove('drop'));
$('#ask').addEventListener('drop', (e) => { $('#ask').classList.remove('drop'); if (e.dataTransfer.files.length) attach(e.dataTransfer.files); });

// Conversar / Planejar / Implementar: o processo do Claude troca de modo sem perder a conversa.
// modePref é o escolhido no botão de enviar: 'auto' (padrão: guessMode, em intent.js, decide a cada mensagem) ou um modo fixo.
// chatMode é o modo de verdade agora, no processo principal.
const MODE_INFO = { auto: ['sparkles', 'Automático'], chat: ['chat', 'Conversar'], plan: ['map', 'Planejar'], build: ['wrench', 'Implementar'] };
const PLACEHOLDERS = { auto: 'Pergunte ou peça qualquer coisa…', chat: 'Pergunte qualquer coisa…', plan: 'O que vamos planejar?', build: 'O que devo fazer?' };
let chatMode = 'chat';
let modePref = 'auto'; // lido em loadModePref, depois que todos os scripts carregam
async function setChatMode(mode) {
  chatMode = await api.invoke('chat:mode', mode);
  if (modePref !== 'auto') modePref = chatMode; // "Implementar" de uma tarefa vira o fixo de quem não usa o automático
  paintChatMode();
}
function paintChatMode() {
  const [ic, label] = MODE_INFO[modePref];
  const b = $('#mode-btn');
  b.dataset.mode = modePref;
  b.innerHTML = `${icon(ic)}${icon('chevronUp', 'caret')}`;
  b.title = modePref === 'auto' ? `Automático (agora: ${MODE_INFO[chatMode][1]}). Toque para escolher outro modo.` : `${label}. Toque para trocar o modo.`;
  b.setAttribute('aria-label', `Modo: ${label}`);
  for (const i of $$('#mode-menu [data-value]')) i.setAttribute('aria-checked', String(i.dataset.value === modePref));
  $('#ask').dataset.mode = chatMode;
  msg.placeholder = PLACEHOLDERS[modePref];
}
popMenu($('#mode-btn'), $('#mode-menu'), async (m) => {
  if (m === modePref) return;
  if (m !== 'auto' && busy) return toast('Espere eu terminar esta resposta.'); // trocar pode reiniciar o processo
  modePref = m;
  store.set('chat:mode', m);
  if (m === 'auto') paintChatMode(); else await setChatMode(m);
  msg.focus();
});
async function loadModePref() {
  const m = store.get('chat:mode');
  modePref = Object.hasOwn(MODE_INFO, m) ? m : 'auto';
  if (modePref !== 'auto') await setChatMode(modePref).catch(() => {}); else paintChatMode();
}

// Automático em dúvida: o palpite vem primeiro e com destaque; a mensagem só vai depois da escolha.
const ASK_TEXT = { build: 'Quer que eu já faça as mudanças?', plan: 'Quer um plano antes de mudar algo?', chat: 'Só conversamos sobre isso?' };
function askMode(guess) {
  const box = $('#mode-ask');
  const order = [guess, ...['build', 'plan', 'chat'].filter((m) => m !== guess)];
  const pick = async (m) => {
    box.hidden = true;
    await setChatMode(m);
    sendBox();
  };
  box.replaceChildren(
    el('span', { class: 'mode-ask-q', html: `${icon('lightbulb')} ${esc(ASK_TEXT[guess])}` }),
    el('div', { class: 'mode-ask-row' }, ...order.map((m, i) => el('button', {
      type: 'button', class: i ? 'ghost-btn compact' : 'primary compact', 'data-mode': m,
      html: `${icon(MODE_INFO[m][0])} ${m === 'chat' ? 'Só conversar' : MODE_INFO[m][1]}`, onclick: () => pick(m),
    }))));
  box.hidden = false;
  $('button', box).focus();
}

// ---------------- nível de esforço e consumo da sessão ----------------
// A tabela de níveis vem do processo principal (src/brain.js): state.brain = { levels, models, efforts, current }.

const lvl = (n) => state.brain.levels[n - 1];
const COST = ['', 'muito baixo', 'baixo', 'médio', 'alto', 'muito alto'];
const MODEL_COST = { haiku: 1, sonnet: 3, opus: 4, fable: 5 };
const omniOn = () => state.brain.source === 'omniroute';
const AUTO_MAIN = 5; // igual a src/brain.js: no automático, a conversa roda neste nível (ou no teto, se menor)
const mainLevel = (b) => (b.auto ? Math.min(b.level, AUTO_MAIN) : b.level);
const currentModel = () => (state.brain.current.custom ? state.brain.current.model : lvl(mainLevel(state.brain.current)).model);
const omniModel = (id) => state.omni?.models.find((m) => m.id === id);

// Consumo que vale agora ({ pct usado, resetsAt em s }): no Claude, a sessão de 5h;
// no OmniRoute, a cota do modelo do nível escolhido (a de outras famílias não importa para ele).
function usageFor(id) {
  if (!omniOn()) return state.usage?.session;
  const m = omniModel(id);
  return m?.left == null ? null : toMeter(m);
}
const usageNow = () => usageFor(currentModel());

// Só as janelas com dados; sem nenhuma, a folha mostra uma frase no lugar.
const usageMeters = () => (omniOn()
  ? (state.omni?.windows || []).map((w) => (w.balance ? quotaRow(w) : meter(w.label, toMeter(w))))
  : [['Sessão atual', state.usage?.session], ['Semana', state.usage?.week]].filter(([, w]) => w).map(([label, w]) => meter(label, w)));

// Ícone de cada nível (1–10) na caixa de mensagem; a cor vem da faixa (leve, médio, forte, máximo) no CSS.
const LEVEL_ICONS = ['feather', 'pencil', 'list', 'chat', 'scale', 'search', 'wrench', 'lightbulb', 'rocket', 'gem'];
const levelBand = (n) => (n <= 3 ? 'light' : n <= 6 ? 'mid' : n <= 9 ? 'strong' : 'max');

// Botão discreto na caixa de mensagem: ícone colorido do nível + anel com o consumo.
function paintBrain() {
  const b = state.brain.current;
  const w = usageNow();
  const p = livePct(w);
  const level = b.custom ? 'Do seu jeito' : b.auto ? `Automático, até o nível ${b.level} (${lvl(b.level).name})` : `Nível ${b.level} · ${lvl(b.level).name}`;
  const used = p == null ? (renewed(w) ? RENEWED : 'O consumo aparece depois da primeira resposta.') : `${p}% ${omniOn() ? 'da cota deste modelo' : 'da sessão do seu plano'} já foi usado. ${resetsText(w)}`;
  const cash = omniOn() && state.omni?.windows.find((x) => x.balance);
  const info = cash ? `Saldo: ${cash.balance}.` : (omniOn() && state.omni?.note) || used;
  const btn = $('#brain-btn');
  btn.dataset.usage = usageLevel(p);
  btn.title = `${level}. ${info}`;
  btn.setAttribute('aria-label', `Esforço e consumo. ${btn.title}`);
  const face = $('#brain-emoji');
  face.innerHTML = icon(b.custom ? 'gear' : b.auto ? 'sparkles' : LEVEL_ICONS[b.level - 1]);
  face.dataset.band = b.custom ? 'custom' : b.auto ? 'auto' : levelBand(b.level);
  $('.ring', btn).style.setProperty('--pct', `${p ?? 0}%`);
  $('#usage-text').textContent = p == null ? '' : `${p}%`;
}

// % da janela. null: ainda sem dados, ou a janela já renovou. Renovada NÃO é 0%: o Claude usado em outros lugares
// (terminal, site) também conta, e o número novo só chega com a próxima resposta.
const renewed = (w) => !!w?.resetsAt && w.resetsAt * 1000 <= Date.now();
const livePct = (w) => (!w || renewed(w) ? null : w.pct);
const RENEWED = 'Renovou. O consumo atual aparece na próxima resposta.';
const usageLevel = (p) => (p == null ? '' : p >= 80 ? 'high' : p >= 50 ? 'mid' : 'low');

function resetsText(w) {
  if (!w?.resetsAt) return '';
  const d = new Date(w.resetsAt * 1000);
  const time = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? `Renova hoje às ${time}` : `Renova ${d.toLocaleDateString('pt-BR', { weekday: 'long' })} às ${time}`;
}

api.on('usage', (u) => { if (!state) return; state.usage = u; paintBrain(); });
api.on('omni:usage', (o) => { if (!state) return; state.omni = o; paintBrain(); });
setInterval(() => state?.config && paintBrain(), 60 * 1000); // a janela renova sozinha no horário

function meter(label, w) {
  const p = livePct(w);
  const bar = el('span', { class: 'usage-bar', 'aria-hidden': 'true' }, el('i'));
  bar.firstChild.style.setProperty('--pct', `${p ?? 0}%`);
  return el('div', { class: 'meter', 'data-usage': usageLevel(p), role: 'meter', 'aria-label': label, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': p ?? 0 },
    el('div', {}, el('strong', { text: label }), p == null ? (renewed(w) ? ' · renovou' : ' · ainda sem dados') : ` · ${p}% usado`),
    bar,
    el('small', { text: p == null ? (renewed(w) ? RENEWED : 'Aparece depois da primeira resposta.') : resetsText(w) }));
}

// Folha "Quanto eu me esforço", enxuta: Automático ou nível fixo, o cartão do nível com a régua,
// o consumo e, escondida, a escolha avançada de modelo.
function brainSheet() {
  if (busy) return toast('Espere eu terminar esta resposta.'); // trocar reinicia o processo
  const t = state.brain;
  const b = { ...t.current };
  const omniOff = (m) => omniModel(m)?.available === false;
  const card = el('div', { class: 'lvl-card' });
  const range = el('input', { type: 'range', class: 'lvl-range', min: 1, max: 10, step: 1, value: b.level });
  const opts = (o) => Object.entries(o).map(([k, v]) => el('option', { value: k, text: v }));
  const model = el('select', {}, ...opts(t.models));
  const effort = el('select', {}, ...opts(t.efforts));
  const custom = el('input', { type: 'checkbox', role: 'switch', checked: !!b.custom });
  const endL = el('span');
  const endR = el('span');
  const tip = el('p', { class: 'tip' });
  // Automático: a régua vira o teto ("até onde posso ir") e cada parte do pedido ganha o seu nível.
  const howBox = el('div');
  const paintHow = () => {
    const seg = segmented([['auto', 'Automático'], ['fixed', 'Eu escolho']], () => (b.custom ? null : b.auto ? 'auto' : 'fixed'), (v) => {
      Object.assign(b, { auto: v === 'auto', custom: false });
      custom.checked = false;
      paint();
      save();
    });
    seg.setAttribute('aria-label', 'Como escolho o esforço');
    howBox.replaceChildren(seg);
  };

  function paint() {
    const l = lvl(b.level);
    const m = b.custom ? b.model : l.model;
    const combo = comboText(m, b.custom ? b.effort : l.effort);
    // no OmniRoute o modelo avançado gasta como o primeiro nível da régua que usa ele
    const c = b.custom ? (MODEL_COST[b.model] ?? t.levels.find((x) => x.model === b.model)?.cost ?? 3) : l.cost;
    const [title, use] = b.custom ? ['Do seu jeito', 'Modelo escolhido em "Avançado".']
      : b.auto ? [`Até ${l.name}`, b.level > AUTO_MAIN
        ? `Converso no nível ${mainLevel(b)} (${lvl(mainLevel(b)).name}) e subo até ${b.level} quando precisa.`
        : 'Escolho o esforço de cada pedido, sem passar deste nível.']
        : [l.name, l.use];
    card.dataset.band = b.custom ? 'custom' : levelBand(b.level);
    card.replaceChildren(
      el('span', { class: 'lvl-icon', html: icon(b.custom ? 'gear' : LEVEL_ICONS[b.level - 1]) }),
      el('div', { class: 'lvl-info' },
        el('div', { class: 'lvl-title' }, el('strong', { text: title }), !b.custom && el('span', { class: 'lvl-num', text: `${b.level}/10` })),
        el('p', { text: use }),
        el('p', { class: 'lvl-meta' },
          el('span', { class: 'lvl-model' }, logo(m) || el('span', { html: icon('sparkles') }), `${combo}${omniOff(m) ? ' · sem cota agora' : ''}`),
          el('span', { class: 'lvl-cost', role: 'img', title: `Gasto ${COST[c]}`, 'aria-label': `Gasto ${COST[c]}` },
            ...[1, 2, 3, 4, 5].map((i) => el('i', { class: i <= c ? 'on' : null }))))));
    range.disabled = b.custom;
    range.setAttribute('aria-label', b.auto ? 'Até onde posso ir, de 1 a 10' : 'Nível de esforço, de 1 a 10');
    range.setAttribute('aria-valuetext', b.custom ? 'Do seu jeito' : `${b.auto ? 'Até o nível' : 'Nível'} ${b.level}, ${l.name}: ${combo}`);
    endL.textContent = b.auto ? 'Economizar' : 'Mais rápido';
    endR.textContent = b.auto ? 'Sem limite' : 'Mais caprichado';
    model.value = m;
    effort.value = (b.custom ? b.effort : l.effort) ?? '';
    const p = livePct(usageFor(m));
    tip.hidden = !(p >= 70 && c >= 3);
    tip.innerHTML = `${icon('lightbulb')} ${esc(omniOn()
      ? `A cota deste modelo está em ${p}%. Um nível mais baixo faz ela render.`
      : `Sua sessão está em ${p}%. Um nível mais baixo faz ela render até renovar.`)}`;
    paintHow();
  }
  async function save() {
    try { state.brain.current = await api.invoke('brain:set', b); paintBrain(); } catch (e) { toast(errText(e)); }
  }
  const hasEfforts = Object.keys(t.efforts).length > 0; // no OmniRoute o esforço já vem no modelo
  // automático e "escolher eu mesmo" não andam juntos: ligar um desliga o outro
  const pickAdvanced = () => { Object.assign(b, { custom: true, auto: false, model: model.value, effort: hasEfforts ? effort.value : undefined }); custom.checked = true; paint(); save(); };
  range.oninput = () => { b.level = Number(range.value); paint(); };
  range.onchange = save; // grava ao soltar
  model.onchange = pickAdvanced;
  effort.onchange = pickAdvanced;
  custom.onchange = () => {
    if (custom.checked) return pickAdvanced();
    b.custom = false;
    paint();
    save();
  };
  paint();
  const effortField = field('Esforço', effort);
  effortField.hidden = !hasEfforts;
  const meters = usageMeters();
  openSheet('Quanto eu me esforço',
    howBox,
    card,
    el('div', { class: 'lvl-slider' }, range, el('div', { class: 'lvl-ends', 'aria-hidden': 'true' }, endL, endR)),
    tip,
    el('section', { class: 'sheet-sec' },
      el('h3', { text: omniOn() ? `Cota · ${t.providerName}` : 'Seu consumo' }),
      ...(meters.length ? meters : [el('p', { class: 'hint', text: omniOn() ? state.omni?.note || 'O OmniRoute ainda não informou a cota deste provedor.' : 'Aparece depois da primeira resposta.' })])),
    el('div', { class: 'brain-source' },
      el('span', { class: 'lvl-model' }, logo(omniOn() ? t.provider : 'claude'), `Pensando com ${omniOn() ? t.providerName : 'o Claude'}`),
      el('button', { type: 'button', class: 'link', text: 'Trocar', onclick: openBrainSettings })),
    el('details', { class: 'more', open: b.custom || null },
      el('summary', { text: 'Avançado' }),
      el('label', { class: 'toggle-row' },
        el('span', {}, el('strong', { text: 'Escolher o modelo eu mesmo' }), el('small', { text: 'Ignora a régua e usa o que estiver abaixo.' })),
        custom),
      field('Modelo', model),
      effortField));
}
$('#brain-btn').onclick = brainSheet;

// "Gerar plano": conversa nova em modo Planejar (não altera nada); quando a resposta termina, o app grava o plano na tarefa.
async function planTask(t, folder) {
  if (busy) return toast('Espere eu terminar esta resposta.');
  closeSheet();
  newChat();
  await setChatMode('plan');
  showTab('home');
  send([
    `Monte o plano desta tarefa: "${t.title}"`,
    t.notes && `Notas: ${t.notes}`,
    t.plan && `Plano atual, para melhorar:\n${t.plan}`,
    folder && `Pasta do projeto: ${folder}`,
    'Escreva o plano completo na própria resposta, começando com uma linha "## Plano". Depois dela, só o plano.',
  ].filter(Boolean).join('\n'));
  if (turn) turn.onDone = (answer, item) => savePlan(t.id, answer, item);
}

async function savePlan(id, answer, item) {
  try {
    const t = (await api.invoke('todos:get')).todos.find((x) => x.id === id); // relê: pode ter mudado enquanto eu planejava
    const plan = planText(answer);
    if (!t || !plan) return;
    await api.invoke('todos:upsert', { ...t, plan });
    await loadTodos();
    $('.answer', item).append(el('button', {
      type: 'button', class: 'primary compact', text: 'Ver tarefa e implementar',
      onclick: () => { const now = todoData?.todos.find((x) => x.id === id); if (now) todoSheet(now); },
    }));
    toast('Plano salvo na tarefa.');
  } catch (e) {
    toast(errText(e));
  }
}

// "Implementar" uma tarefa: conversa nova, modo Implementar, e o pedido já enviado.
async function doTask(t, folder) {
  if (busy) return toast('Espere eu terminar esta resposta.');
  closeSheet();
  newChat();
  await setChatMode('build');
  showTab('home');
  try { await api.invoke('todos:upsert', { ...t, status: 'doing' }); loadTodos(); } catch { /* segue mesmo assim */ }
  send([
    `Faça esta tarefa: "${t.title}"`,
    t.notes && `Notas: ${t.notes}`,
    t.plan && `Siga este plano:\n${t.plan}`,
    folder && `Pasta do projeto: ${folder}`,
    'Quando terminar, marque a tarefa como concluída.',
  ].filter(Boolean).join('\n'));
}

$('#hide').onclick = () => api.invoke('ui:hide');
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (!$('#sheet').hidden) closeSheet(); else api.invoke('ui:hide');
});

api.on('ui:setup', () => onboarding(1, !!state?.config));
api.on('nav', (name) => state?.config && showTab(name));
api.on('dir:changed', (dir) => {
  state.workdir = dir;
  busy = false;
  turn = null;
  if (state.config) { newChat(); loadTodos().then(() => showTab('home')); }
});
