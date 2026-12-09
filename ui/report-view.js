// Resumo de produtividade: o que foi entregue na semana ou no mês, por projeto, com gráfico e exportação.
// As funções de cálculo são puras (testadas em test/report.test.js); a tela fica em renderReport().
const { localDay: dayOf } = typeof module === 'object' ? require('./markdown') : { localDay };

// Tipos de tarefa (os mesmos de src/todos.js TYPES). weight = quanto a entrega "pesa" no índice de impacto.
const TYPE_INFO = {
  feature: { label: 'Novidade', emoji: '✨', weight: 3, color: '#8b5cf6' },
  improvement: { label: 'Melhoria', emoji: '🔧', weight: 2, color: '#3b82f6' },
  bug: { label: 'Correção', emoji: '🐞', weight: 2, color: '#ef4b6c' },
  research: { label: 'Pesquisa', emoji: '🔎', weight: 1, color: '#14b8a6' },
  chore: { label: 'Manutenção', emoji: '🧹', weight: 1, color: '#94a3b8' },
  '': { label: 'Outros', emoji: '•', weight: 1, color: '#cbd5e1' },
};
const typeOf = (t) => (Object.hasOwn(TYPE_INFO, t.type || '') ? t.type || '' : '');
const typeLabel = (k) => (k ? `${TYPE_INFO[k].emoji} ${TYPE_INFO[k].label}` : '');

const plusDays = (day, n) => { const d = new Date(`${day}T12:00:00`); d.setDate(d.getDate() + n); return dayOf(d); };
const dayLabel = (day) => new Date(`${day}T12:00:00`).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' }).replace('.', '');

// Semana de segunda a domingo, ou mês do calendário; offset -1 = o anterior.
function reportPeriod(kind, today, offset = 0) {
  if (kind === 'month') {
    const d = new Date(`${today}T12:00:00`);
    const first = new Date(d.getFullYear(), d.getMonth() + offset, 1, 12);
    const last = new Date(first.getFullYear(), first.getMonth() + 1, 0, 12);
    const label = first.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
    return { kind, from: dayOf(first), to: dayOf(last), label: offset === 0 ? `Este mês (${label})` : label, unit: 'mês' };
  }
  const dow = (new Date(`${today}T12:00:00`).getDay() + 6) % 7; // segunda = 0
  const from = plusDays(today, -dow + offset * 7);
  const to = plusDays(from, 6);
  const range = `${dayLabel(from)} a ${dayLabel(to)}`;
  return { kind, from, to, label: offset === 0 ? `Esta semana (${range})` : offset === -1 ? `Semana passada (${range})` : `Semana de ${range}`, unit: 'semana' };
}

// Dia em que ficou pronta (doneAt; tarefas antigas sem ele usam a data de criação).
const doneDay = (t) => (t.status === 'done' && (t.doneAt || t.created) ? dayOf(new Date(t.doneAt || t.created)) : null);
const notesTopics = (t) => String(t.notes || '').split('\n').map((l) => l.match(/^\s*[-*•]\s+(.*)/)?.[1]?.trim()).filter(Boolean);

// projectOf(t) → { key, name } | null. selected: Set de chaves ('-' = sem projeto); vazio = todos.
function buildReport(todos, period, projectOf, selected = new Set(), today = dayOf()) {
  const keyOf = (t) => projectOf(t)?.key || '-';
  const nameOf = (t) => projectOf(t)?.name || 'Sem projeto';
  const inSel = (t) => !selected.size || selected.has(keyOf(t));
  const within = (day, a, b) => day && day >= a && day <= b;
  const prevTo = plusDays(period.from, -1);
  const prevFrom = reportPeriod(period.kind, period.from, -1).from;

  const all = todos.filter((t) => within(doneDay(t), period.from, period.to));
  const done = all.filter(inSel).sort((a, b) => doneDay(a).localeCompare(doneDay(b)));
  const prev = todos.filter((t) => inSel(t) && within(doneDay(t), prevFrom, prevTo)).length;

  const map = new Map();
  for (const t of done) {
    const k = keyOf(t);
    const g = map.get(k) || { key: k, name: nameOf(t), items: [], score: 0, types: {} };
    const ty = typeOf(t);
    g.items.push(t);
    g.score += TYPE_INFO[ty].weight;
    g.types[ty] = (g.types[ty] || 0) + 1;
    map.set(k, g);
  }
  const total = [...map.values()].reduce((s, g) => s + g.score, 0);
  const groups = [...map.values()].sort((a, b) => b.score - a.score || b.items.length - a.items.length)
    .map((g) => ({ ...g, share: total ? Math.round((g.score / total) * 100) : 0 }));

  const dated = done.filter((t) => t.due);
  const onTime = dated.length ? Math.round((dated.filter((t) => doneDay(t) <= t.due).length / dated.length) * 100) : null;
  const overdue = period.from <= today && today <= period.to
    ? todos.filter((t) => inSel(t) && t.status !== 'done' && t.due && t.due < today).length : 0;

  const insights = [];
  const top = groups[0];
  if (top && groups.length > 1) insights.push(['rocket', `${top.name} foi o projeto mais movimentado: ${top.items.length} ${top.items.length === 1 ? 'entrega' : 'entregas'}, ${top.share}% do impacto.`]);
  const diff = done.length - prev;
  if (done.length || prev) {
    const before = period.kind === 'month' ? ['no mês anterior', 'do mês anterior'] : ['na semana anterior', 'da semana anterior'];
    insights.push(['chart', diff > 0 ? `Ritmo em alta: ${diff} ${diff === 1 ? 'entrega' : 'entregas'} a mais que ${before[0]}.`
      : diff < 0 ? `${-diff} ${diff === -1 ? 'entrega' : 'entregas'} a menos que ${before[0]}. Tudo bem: qualidade também conta.`
        : `Mesmo ritmo ${before[1]}.`]);
  }
  if (onTime !== null) insights.push(['target', `${onTime}% das entregas com prazo saíram em dia.`]);
  const bugs = done.filter((t) => typeOf(t) === 'bug').length;
  const news = done.filter((t) => typeOf(t) === 'feature').length;
  if (done.length >= 3 && bugs / done.length >= 0.4) insights.push(['alert', `Muitas correções (${bugs} de ${done.length}): vale reservar um tempo para estabilizar antes de novidades.`]);
  else if (done.length >= 3 && news / done.length >= 0.5) insights.push(['sparkles', `Foco em novidades: ${news} de ${done.length} entregas foram coisas novas.`]);
  if (overdue) insights.push(['clock', `${overdue} ${overdue === 1 ? 'tarefa atrasada pede' : 'tarefas atrasadas pedem'} atenção.`]);
  if (period.kind === 'week' && done.length >= 3) {
    const days = {};
    for (const t of done) days[doneDay(t)] = (days[doneDay(t)] || 0) + 1;
    const [best, n] = Object.entries(days).sort((a, b) => b[1] - a[1])[0];
    if (n > 1) insights.push(['star', `Seu dia mais produtivo foi ${new Date(`${best}T12:00:00`).toLocaleDateString('pt-BR', { weekday: 'long' })}, com ${n} entregas.`]);
  }

  // Projetos com entrega no período (para escolher o que exportar), mesmo fora da seleção.
  const available = [...new Map(all.map((t) => [keyOf(t), { key: keyOf(t), name: nameOf(t) }])).values()];
  return { done, groups, prev, onTime, insights: insights.slice(0, 4), available };
}

// Texto para WhatsApp e e-mail (WhatsApp entende *negrito*).
function reportText(r, period, who = '') {
  const lines = [`📊 *Resumo de produtividade*${who ? ` · ${who}` : ''}`, period.label, ''];
  if (!r.done.length) return [...lines, 'Nenhuma entrega registrada neste período.'].join('\n');
  lines.push(`✅ ${r.done.length} ${r.done.length === 1 ? 'entrega' : 'entregas'} em ${r.groups.length} ${r.groups.length === 1 ? 'projeto' : 'projetos'}`, '');
  for (const g of r.groups) {
    lines.push(`*${g.name}* (${g.items.length})`);
    for (const t of g.items) lines.push(`• ${typeOf(t) ? `${TYPE_INFO[typeOf(t)].emoji} ` : ''}${t.title}`);
    lines.push('');
  }
  if (r.insights.length) lines.push('💡 Destaques', ...r.insights.map(([, s]) => `• ${s}`));
  return lines.join('\n').trim();
}

// Página do PDF: HTML completo, sem script (a janela que imprime roda sem JavaScript).
function reportHtml(r, period, who = '') {
  const e = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const max = Math.max(1, ...r.groups.map((g) => g.score));
  const bars = r.groups.map((g) => `<div class="bar"><span class="n">${e(g.name)}</span><span class="track">${Object.entries(g.types)
    .map(([k, n]) => `<i style="width:${(TYPE_INFO[k].weight * n * 100) / max}%;background:${TYPE_INFO[k].color}"></i>`).join('')}</span><b>${g.share}%</b></div>`).join('');
  const projects = r.groups.map((g) => `<section><h2>${e(g.name)} <small>${g.items.length}</small></h2><ul>${g.items.map((t) => `<li>${typeOf(t) ? `<span class="t" style="color:${TYPE_INFO[typeOf(t)].color}">${e(typeLabel(typeOf(t)))}</span> ` : ''}<strong>${e(t.title)}</strong>${
    notesTopics(t).length ? `<ul class="sub">${notesTopics(t).slice(0, 4).map((n) => `<li>${e(n)}</li>`).join('')}</ul>` : ''}</li>`).join('')}</ul></section>`).join('');
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><style>
body{font:13px -apple-system,Helvetica,sans-serif;color:#1e1b3a;margin:36px}h1{margin:0;font-size:22px}.p{color:#6b6889;margin:2px 0 18px}
.stats{display:flex;gap:10px;margin-bottom:18px}.stats div{flex:1;border-radius:12px;background:#f3f1fd;padding:10px 12px}.stats b{display:block;font-size:22px;color:#6d4aff}
.bar{display:flex;align-items:center;gap:8px;margin:5px 0}.bar .n{width:130px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.track{flex:1;display:flex;height:12px;border-radius:6px;background:#eeecf8;overflow:hidden}
.ins li{margin:3px 0}section{break-inside:avoid;margin-top:14px}h2{font-size:15px;margin:0 0 4px;border-bottom:1px solid #e6e3f5;padding-bottom:3px}h2 small{color:#6b6889;font-weight:400}
ul{margin:4px 0;padding-left:18px}.sub{color:#6b6889;font-size:12px}.t{font-size:11px;font-weight:600}</style></head><body>
<h1>Resumo de produtividade</h1><p class="p">${e(period.label)}${who ? ` · ${e(who)}` : ''}</p>
<div class="stats"><div><b>${r.done.length}</b>entregas</div><div><b>${r.groups.length}</b>projetos</div>${r.onTime !== null ? `<div><b>${r.onTime}%</b>no prazo</div>` : ''}</div>
${r.groups.length ? `<h2>Onde o trabalho rendeu</h2>${bars}` : '<p>Nenhuma entrega registrada neste período.</p>'}
${r.insights.length ? `<h2 style="margin-top:14px">Destaques</h2><ul class="ins">${r.insights.map(([, s]) => `<li>${e(s)}</li>`).join('')}</ul>` : ''}
${projects}</body></html>`;
}

// ---------------- tela ----------------

let reportKind = 'week';
let reportOffset = 0;
const reportSel = new Set();

function renderReport() {
  const root = $('#report');
  if (!todoData) { root.replaceChildren(empty('alert', 'Não consegui ler suas tarefas', 'O arquivo de tarefas parece estar com problema. Nada foi apagado.')); return; }
  const period = reportPeriod(reportKind, todoData.today, reportOffset);
  const r = buildReport(todoData.todos, period, projectOf, reportSel, todoData.today);
  for (const k of reportSel) if (!r.available.some((p) => p.key === k)) reportSel.delete(k);
  const again = () => renderReport();

  const head = el('div', { class: 'view-head' },
    el('div', {}, el('h1', { text: 'Resumo' }), el('p', { class: 'lead', text: 'Tudo o que você entregou, sem planilha.' })),
    segmented([['week', 'Semana'], ['month', 'Mês']], () => reportKind, (v) => { reportKind = v; reportOffset = 0; again(); }));
  const nav = el('div', { class: 'report-nav' },
    el('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Período anterior', html: icon('chevronLeft'), onclick: () => { reportOffset--; again(); } }),
    el('strong', { text: period.label }),
    el('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Próximo período', html: icon('chevronRight'), disabled: reportOffset >= 0, onclick: () => { reportOffset++; again(); } }));

  const toggle = (k) => { if (!k) reportSel.clear(); else if (reportSel.has(k)) reportSel.delete(k); else reportSel.add(k); again(); };
  const chips = r.available.length > 1 && el('div', { class: 'chips small', role: 'group', 'aria-label': 'Projetos no resumo' },
    el('button', { type: 'button', 'aria-pressed': String(!reportSel.size), text: 'Todos', onclick: () => toggle('') }),
    ...r.available.map((p) => el('button', { type: 'button', 'aria-pressed': String(reportSel.has(p.key)), text: p.name, onclick: () => toggle(p.key) })));

  if (!r.done.length) {
    root.replaceChildren(head, nav, chips || '', empty('chart', 'Nenhuma entrega neste período', 'Quando você concluir tarefas (ou eu concluir por você), elas aparecem aqui, organizadas por projeto.'), githubStatsCard(period, reportSel));
    return;
  }

  const diff = r.done.length - r.prev;
  const stats = el('div', { class: 'v-stats' },
    ...[[r.done.length, 'entregas'], [r.groups.length, r.groups.length === 1 ? 'projeto' : 'projetos'],
      r.onTime !== null && [`${r.onTime}%`, 'no prazo'], [`${diff > 0 ? '+' : ''}${diff}`, `vs ${period.unit} anterior`]]
      .filter(Boolean).map(([n, label]) => el('div', { class: 'v-stat' }, el('b', { text: String(n) }), el('span', { text: label }))));

  const max = Math.max(...r.groups.map((g) => g.score));
  // A janela proíbe style="" (CSP): a cor e a largura entram pelo .style, que é permitido.
  const paint = (width, color) => { const i = el('i'); if (width != null) i.style.width = `${width}%`; i.style.background = color; return i; };
  const used = new Set(r.groups.flatMap((g) => Object.keys(g.types)));
  const chart = el('section', { class: 'report-card' },
    el('h3', { html: `${icon('chart')} Onde o trabalho rendeu` }),
    ...r.groups.map((g) => el('div', { class: 'r-bar', title: `${g.items.length} entregas · índice ${g.score}` },
      el('span', { class: 'r-name', text: g.name }),
      el('span', { class: 'r-track' }, ...Object.entries(g.types).map(([k, n]) => paint((TYPE_INFO[k].weight * n * 100) / max, TYPE_INFO[k].color))),
      el('b', { text: `${g.share}%` }))),
    el('div', { class: 'r-legend' }, ...Object.keys(TYPE_INFO).filter((k) => used.has(k)).map((k) => el('span', {}, paint(null, TYPE_INFO[k].color), TYPE_INFO[k].label))),
    el('small', { class: 'hint', text: 'Impacto: novidade vale 3, melhoria e correção 2, o resto 1.' }));

  const insights = r.insights.length && el('section', { class: 'report-card' },
    el('h3', { html: `${icon('lightbulb')} Destaques` }),
    ...r.insights.map(([ic, s]) => el('p', { class: 'r-insight', html: `${icon(ic)} ${esc(s)}` })));

  const deliveries = r.groups.map((g) => el('section', { class: 'report-card' },
    el('h3', { html: `${icon('folder')} ${esc(g.name)} <b>${g.items.length}</b>` }),
    el('ul', { class: 'r-list' }, ...g.items.map((t) => el('li', {},
      el('button', { type: 'button', class: 'r-item', onclick: () => todoSheet(t) },
        typeOf(t) && el('span', { class: `tag type-${typeOf(t)}`, text: typeLabel(typeOf(t)) }),
        el('span', { text: t.title }),
        el('small', { text: dayLabel(doneDay(t)) })),
      notesTopics(t).length > 0 && el('ul', { class: 'r-sub' }, ...notesTopics(t).slice(0, 4).map((n) => el('li', { text: n }))))))));

  const who = state.config.userName;
  const share = (via) => async () => {
    try { await api.invoke('report:share', via, reportText(r, period, who)); } catch (e) { toast(errText(e)); }
  };
  const exportBar = el('div', { class: 'report-export' },
    el('span', { class: 'bar-label', text: reportSel.size ? 'Exportar os projetos escolhidos:' : 'Exportar:' }),
    el('button', { type: 'button', class: 'ghost-btn compact', html: `${icon('file')} PDF`, onclick: async () => {
      try { if (await api.invoke('report:pdf', reportHtml(r, period, who), `Resumo ${period.from}`)) toast('PDF salvo e aberto.'); } catch (e) { toast(errText(e)); }
    } }),
    el('button', { type: 'button', class: 'ghost-btn compact', html: `${icon('mail')} E-mail`, onclick: share('email') }),
    el('button', { type: 'button', class: 'ghost-btn compact', html: `${icon('send')} WhatsApp`, onclick: share('whatsapp') }));

  root.replaceChildren(...[head, nav, chips, stats, chart, insights, githubStatsCard(period, reportSel), ...deliveries, exportBar].filter(Boolean));
}

if (typeof module === 'object') module.exports = { TYPE_INFO, reportPeriod, buildReport, reportText, reportHtml, notesTopics };
