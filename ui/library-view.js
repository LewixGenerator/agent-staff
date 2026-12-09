// Ferramentas: Habilidades, Regras, Agentes e Conectores numa aba só. Por baixo são coisas do Claude Code
// (~/.claude/skills, ~/.claude/rules, ~/.claude/agents e `claude mcp`); aqui parecem um app comum de cadastro.
// Campo: [chave, rótulo, tipo ('input' | 'textarea' | 'password' | 'select'), dica ou opções, linhas].
const LIB = {
  skills: {
    title: 'Habilidades',
    lead: 'Coisas que eu aprendi a fazer do seu jeito. Ensine uma nova e eu uso quando fizer sentido.',
    icon: 'sparkles',
    one: 'habilidade',
    newLabel: 'Nova habilidade',
    emptyTitle: 'Nenhuma habilidade sua ainda',
    emptyText: 'Ex.: "Responder clientes": quando eu pedir, escreva respostas gentis, curtas e assinadas com meu nome.',
    fields: [
      ['title', 'Nome', 'input', 'Ex.: Responder clientes'],
      ['description', 'Quando devo usar?', 'textarea', 'Ex.: quando eu pedir para responder um cliente por e-mail ou WhatsApp', 3],
      ['body', 'Como fazer', 'textarea', 'Explique o passo a passo, o tom, o que evitar…', 9],
    ],
  },
  rules: {
    title: 'Regras',
    lead: 'Combinados que eu sigo sempre, em qualquer conversa.',
    icon: 'book',
    one: 'regra',
    newLabel: 'Nova regra',
    emptyTitle: 'Nenhuma regra ainda',
    emptyText: 'Ex.: "Sempre responda em português, sem termos técnicos." ou "Nunca marque reuniões às sextas."',
    fields: [
      ['title', 'Nome', 'input', 'Ex.: Falar sem termos técnicos'],
      ['body', 'A regra', 'textarea', 'Escreva como se estivesse combinando comigo…', 8],
    ],
  },
  // Agentes = subagentes do Claude Code: ajudantes especialistas que eu chamo para uma parte do trabalho.
  agents: {
    title: 'Agentes',
    lead: 'Ajudantes especialistas que eu chamo quando uma parte do trabalho combina com eles.',
    icon: 'users',
    one: 'agente',
    male: true,
    newLabel: 'Novo agente',
    installed: 'Da equipe: vindos de pacotes e do Claude',
    emptyTitle: 'Nenhum agente seu ainda',
    emptyText: 'Ex.: "Revisor de textos": quando eu escrever algo importante, revise ortografia e tom antes de entregar.',
    fields: [
      ['title', 'Nome', 'input', 'Ex.: Revisor de textos'],
      ['description', 'Quando devo chamar?', 'textarea', 'Ex.: quando um texto for para clientes, antes de entregar', 3],
      ['model', 'Cérebro dele', 'select', [['inherit', 'Igual ao meu'], ['haiku', '⚡ Rápido e econômico'], ['sonnet', '⚖️ Equilibrado'], ['opus', '🧠 Mais caprichado']]],
      ['body', 'Como ele trabalha', 'textarea', 'Quem ele é, o que olha, o que entrega e o que evita…', 9],
    ],
  },
  // Conectores: os do Claude Code (claude mcp). Editar = trocar por um novo (a chave em branco mantém a atual).
  connectors: {
    title: 'Conectores',
    lead: 'Apps e serviços que eu posso usar por você: GitHub, bancos de dados, Notion e outros.',
    icon: 'plug',
    one: 'conector',
    male: true,
    newLabel: 'Novo conector',
    installed: 'Vindos da sua conta ou de apps',
    emptyTitle: 'Nenhum conector seu ainda',
    emptyText: 'Quem oferece um conector costuma dar um endereço (começa com https://). É só colar aqui.',
    fields: [
      ['title', 'Nome', 'input', 'Ex.: github'],
      ['description', 'Endereço ou comando', 'input', 'Ex.: https://api.githubcopilot.com/mcp/'],
      ['body', 'Chave de acesso (se o serviço pediu)', 'password', 'Opcional. Fica guardada só neste computador.'],
    ],
  },
};
const TOOL_KINDS = ['skills', 'rules', 'agents', 'connectors'];
let toolsKind = TOOL_KINDS.includes(store.get('tools:kind')) ? store.get('tools:kind') : 'skills';

// Aba Ferramentas: os quatro tipos num seletor no topo; a lista do escolhido embaixo.
function renderTools() {
  $('#tools').replaceChildren(
    el('div', { class: 'tools-nav', role: 'tablist', 'aria-label': 'Ferramentas' }, ...TOOL_KINDS.map((k) => el('button', {
      type: 'button', role: 'tab', 'aria-selected': String(k === toolsKind), html: `${icon(LIB[k].icon)}<span>${LIB[k].title}</span>`,
      onclick: () => { toolsKind = k; store.set('tools:kind', k); renderTools(); },
    }))),
    el('div', { id: 'tools-body', class: 'tools-body' }, el('p', { class: 'hint', text: 'Um instante, estou verificando…' })));
  renderLibrary(toolsKind);
}

async function renderLibrary(kind) {
  const cfg = LIB[kind];
  let items;
  try {
    items = await api.invoke('lib:list', kind);
  } catch (e) {
    if (tab === 'tools' && toolsKind === kind) $('#tools-body').replaceChildren(empty('alert', 'Não consegui abrir agora', errText(e)));
    return;
  }
  if (tab !== 'tools' || toolsKind !== kind) return; // a pessoa trocou de aba enquanto carregava
  const mine = items.filter((i) => !i.readOnly);
  const installed = items.filter((i) => i.readOnly);
  $('#tools-body').replaceChildren(
    el('div', { class: 'view-head' },
      el('div', {}, el('h1', { text: cfg.title }), el('p', { class: 'lead', text: cfg.lead })),
      el('button', { type: 'button', class: 'primary small', html: `${icon('plus')} ${cfg.male ? 'Novo' : 'Nova'}`, onclick: () => libSheet(kind, null) })),
    mine.length
      ? el('div', { class: 'lib-list' }, ...mine.map((i) => libCard(kind, i)))
      : empty(cfg.icon, cfg.emptyTitle, cfg.emptyText),
    installed.length ? el('details', { class: 'lib-installed' },
      el('summary', { html: `${icon('star')} ${cfg.installed || 'Instaladas automaticamente'} <b>${installed.length}</b>` }),
      el('p', { class: 'hint', text: 'Vieram com apps ou com a sua conta. Dá para ver, mas não editar aqui.' }),
      el('div', { class: 'lib-list' }, ...installed.map((i) => libCard(kind, i)))) : '',
  );
}

function libCard(kind, item) {
  const p = item.persona; // agentes: cada ajudante tem nome, cor e avatar
  const sub = p ? [p.role, p.phrase].filter(Boolean).join(' · ') : '';
  return el('button', { type: 'button', class: `lib-card${item.readOnly ? ' ro' : ''}`, onclick: () => libSheet(kind, item) },
    p ? avatarChip(p) : el('span', { class: 'v-icon', html: icon(LIB[kind].icon) }),
    el('span', { class: 'lib-text' },
      el('strong', { text: p ? p.name : item.title }),
      (sub || item.description || item.body) && el('small', { text: sub || item.description || item.body.slice(0, 140) })),
    item.status && el('span', { class: `tag st-${item.status.key}`, text: item.status.label }),
    item.source && !item.status && el('span', { class: 'tag', html: `${item.readOnly && p ? `${icon('lock')} ` : ''}${esc(item.source)}` }));
}

// Foto do ajudante (a que a pessoa pôs ou o rosto desenhado na cor dele), como a de alguém num grupo.
const avatarChip = (p) => el('img', { class: 'ag-av', src: agentPic(p), alt: '' });

// "Aparência" do ajudante: nome, frase, cor, rosto ou foto. Vale também para os de só leitura (muda só a cara, não o jeito de trabalhar).
function lookBox(item) {
  const p = item.persona;
  const look = { name: p.name, phrase: p.phrase, color: p.color, avatar: p.avatar };
  let photo = p.photo; // undefined ao salvar = mantém; null = tira
  let photoChanged = false;
  const preview = avatarChip(p);
  const pick = (list, key, draw) => {
    const btns = list.map((v) => el('button', {
      type: 'button', class: 'pick', 'aria-label': key === 'color' ? `Cor ${v}` : `Rosto ${v.slice(1)}`,
      onclick: () => { look[key] = v; if (key === 'avatar' && photo) { photo = null; photoChanged = true; } sync(); }, ...draw(v),
    }));
    return { btns, row: el('div', { class: 'pick-row' }, ...btns), list };
  };
  const colors = pick(p.colors, 'color', (c) => ({ style: `--c:${c}`, class: 'pick sw' }));
  const avatars = pick(p.avatars, 'avatar', () => ({ class: 'pick face' }));
  const file = el('input', { type: 'file', accept: 'image/*', hidden: true, onchange: async () => {
    const f = file.files[0];
    file.value = '';
    if (!f) return;
    try { photo = await cropCircle(f); photoChanged = true; sync(); } catch { toast('Não consegui abrir essa imagem.'); }
  } });
  const dropPhoto = el('button', { type: 'button', class: 'link', text: 'Tirar a foto', onclick: () => { photo = null; photoChanged = true; sync(); } });
  const sync = () => {
    preview.src = agentPic({ ...look, photo });
    dropPhoto.hidden = !photo;
    colors.btns.forEach((b, i) => b.setAttribute('aria-pressed', String(colors.list[i] === look.color)));
    avatars.btns.forEach((b, i) => {
      b.replaceChildren(el('img', { src: faceUrl(avatars.list[i], look.color), alt: '' })); // os rostos acompanham a cor escolhida
      b.setAttribute('aria-pressed', String(!photo && avatars.list[i] === look.avatar));
    });
  };
  sync();
  const name = el('input', { class: 'big-input', type: 'text', value: look.name, maxlength: 30, placeholder: 'Ex.: Rafa' });
  const phrase = el('input', { class: 'big-input', type: 'text', value: look.phrase, maxlength: 80, placeholder: 'Ex.: Não deixo passar nada.' });
  const save = async (data, pic, msg) => {
    try { await api.invoke('persona:save', item.key, data, pic); closeSheet(); renderTools(); loadPersonas(); toast(msg); } catch (e) { toast(errText(e)); }
  };
  return el('div', { class: 'look-box' },
    el('div', { class: 'look-head' }, preview, el('strong', { text: 'Aparência' })),
    field('Nome', name), field('Frase', phrase),
    field('Cor', colors.row), field('Rosto', avatars.row),
    el('div', { class: 'assist-row' },
      el('button', { type: 'button', class: 'ghost-btn compact', html: `${icon('upload')} Usar uma foto`, onclick: () => file.click() }), dropPhoto, file),
    el('div', { class: 'assist-row' },
      el('button', { type: 'button', class: 'primary compact', text: 'Salvar aparência', onclick: () => save({ ...look, name: name.value, phrase: phrase.value }, photoChanged ? photo : undefined, 'Aparência salva.') }),
      p.custom && el('button', { type: 'button', class: 'link', text: 'Voltar ao original', onclick: () => save({}, null, 'Voltou ao original.') })));
}

function libSheet(kind, item) {
  const cfg = LIB[kind];
  const controls = {};
  const locked = item?.readOnly;
  const fields = cfg.fields.map(([key, label, type, extra, rows]) => {
    if (locked && type === 'password') return null; // chave guardada nunca volta para a tela
    const value = item?.[key] ?? '';
    if (type === 'select') {
      // Valor fora da lista (ex.: um modelo com nome completo) aparece como opção, para não ser trocado ao salvar.
      const opts = value && !extra.some(([v]) => v === value) ? [...extra, [value, value]] : extra;
      controls[key] = el('select', { disabled: locked }, ...opts.map(([v, text]) => el('option', { value: v, text })));
      controls[key].value = value || extra[0][0];
    } else if (type === 'textarea') {
      controls[key] = el('textarea', { value, placeholder: extra, rows, readonly: locked });
    } else {
      const placeholder = type === 'password' && item?.hasKey ? 'Já tem uma chave guardada. Deixe em branco para manter.' : extra;
      controls[key] = el('input', { class: 'big-input', type: type === 'password' ? 'password' : 'text', value, placeholder, maxlength: key === 'title' ? 80 : null, readonly: locked });
    }
    return field(label, controls[key]);
  });
  const notes = [
    item?.status?.key === 'auth' && item.source !== 'sua conta Claude' && el('div', { class: 'login-box' },
      el('p', { text: 'Esse conector precisa de login. Vou abrir uma janelinha do Claude já na lista de conectores: escolha este, toque Enter e entre pelo navegador. Depois é só fechar a janelinha.' }),
      el('div', { class: 'assist-row' },
        el('button', { type: 'button', class: 'primary compact', html: `${icon('plug')} Entrar`, onclick: async () => {
          try { await api.invoke('connectors:login'); toast('Abri a janelinha do Claude. Se a lista não aparecer, digite /mcp e Enter.'); } catch (e) { toast(errText(e)); }
        } }),
        el('button', { type: 'button', class: 'link', text: 'Já entrei, verificar de novo', onclick: () => { closeSheet(); renderTools(); } }))),
    item?.status?.key === 'fail' && el('p', { class: 'hint', text: 'Não consegui conectar agora. Confira o endereço ou tente mais tarde.' }),
    item?.source === 'sua conta Claude' && el('p', { class: 'hint', text: 'Para ligar ou desligar, use a página de conectores do site do Claude.' }),
  ];
  const actions = locked
    ? [el('p', { class: 'hint', text: `Vem de ${item.source}. Para mudar, crie ${cfg.male ? `um ${cfg.one} seu` : `uma ${cfg.one} sua`} com o comportamento que você quer.` })]
    : [
      item && dangerButton('Excluir', async () => {
        try {
          await api.invoke('lib:remove', kind, item.id);
          closeSheet();
          renderTools();
          toast(kind === 'connectors' ? 'Conector removido.' : 'Foi para a Lixeira. Dá para recuperar de lá.');
        } catch (e) { toast(errText(e)); }
      }),
      el('button', {
        type: 'button', class: 'primary', text: item ? 'Salvar' : kind === 'connectors' ? 'Adicionar conector' : `Criar ${cfg.one}`,
        onclick: async (e) => {
          const data = { id: item?.id };
          for (const [key] of cfg.fields) data[key] = controls[key].value;
          e.target.disabled = true; // conectores levam alguns segundos: evita salvar duas vezes
          try {
            await api.invoke('lib:save', kind, data);
            closeSheet();
            renderTools();
            toast('Pronto! Vale a partir da próxima conversa.');
          } catch (err) { toast(errText(err)); e.target.disabled = false; }
        },
      }),
    ];
  openSheet(item ? (item.persona?.name || item.title) : cfg.newLabel, ...(item?.persona ? [lookBox(item)] : []), ...fields, ...notes, el('div', { class: 'sheet-actions' }, ...actions));
}
