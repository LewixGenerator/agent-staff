// Markdown mínimo e seguro para as respostas: escapa TUDO primeiro, depois aplica a formatação.
// Além do markdown, entende o "vocabulário visual" que a persona ensina ao Claude:
//   :calendar:                        → ícone SVG
//   ::: card icon=alert title="X" … ::: → cartão de destaque
//   ::: steps … :::                    → passo a passo numerado
//   ::: stats … :::  ("3 | atrasadas") → números grandes
//   ::: todo due=AAAA-MM-DD … :::      → sugestão com botão "Adicionar aos lembretes"
//   ::: implement id=<tarefa> … :::    → botão "Implementar" para a tarefa cujo plano foi salvo
const { ICONS: ICONSET, icon: svgIcon } = typeof module === 'object' ? require('./icons') : { ICONS, icon };

const localDay = (d = new Date()) => d.toLocaleDateString('sv');

function friendlyDue(due, day = localDay()) {
  if (!due) return '';
  const at = new Date(`${due}T12:00:00`);
  const diff = Math.round((at - new Date(`${day}T12:00:00`)) / 864e5);
  if (diff === 0) return 'hoje';
  if (diff === 1) return 'amanhã';
  if (diff === -1) return 'ontem';
  if (diff < 0) return `${-diff} dias atrás`;
  if (diff < 7) return at.toLocaleDateString('pt-BR', { weekday: 'long' });
  return at.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' }).replace('.', '');
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// `key=valor` ou `key="valor com espaço"`
const attrs = (s) => Object.fromEntries([...s.matchAll(/(\w+)=(?:"([^"]*)"|(\S+))/g)].map((m) => [m[1], m[2] ?? m[3]]));

function inline(s) {
  return esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[\s(])\*([^*\s][^*]*?)\*(?=[\s).,!?:;]|$)/g, '$1<em>$2</em>')
    .replace(/:([a-z]+):/gi, (all, name) => (ICONSET[name] ? svgIcon(name, 'inline') : all));
}

function block(name, a, lines) {
  const inner = lines.join('\n');
  if (name === 'card') {
    return `<div class="v-card"><span class="v-icon">${svgIcon(ICONSET[a.icon] ? a.icon : 'lightbulb')}</span><div>${a.title ? `<strong class="v-title">${esc(a.title)}</strong>` : ''}${md(inner)}</div></div>`;
  }
  if (name === 'steps') {
    const items = lines.map((l) => l.replace(/^\s*(?:\d+[.)]|[-*•])\s+/, '').trim()).filter(Boolean);
    return `<ol class="v-steps">${items.map((i) => `<li>${inline(i)}</li>`).join('')}</ol>`;
  }
  if (name === 'stats') {
    const stats = lines.map((l) => l.split('|').map((x) => x.trim())).filter(([n, label]) => n && label);
    return `<div class="v-stats">${stats.map(([n, label]) => `<div class="v-stat"><b>${esc(n)}</b><span>${inline(label)}</span></div>`).join('')}</div>`;
  }
  if (name === 'todo') {
    const title = lines.map((l) => l.trim()).filter(Boolean).join(' ');
    if (!title) return '';
    const due = /^\d{4}-\d{2}-\d{2}$/.test(a.due || '') ? a.due : '';
    return `<div class="v-todo"><span class="v-icon">${svgIcon('bell')}</span><div class="v-todo-text"><strong>${esc(title)}</strong>${due ? `<small>${esc(friendlyDue(due))}</small>` : ''}</div>`
      + `<button type="button" class="v-add" data-title="${esc(title)}" data-due="${esc(due)}">${svgIcon('plus')} Adicionar às tarefas</button></div>`;
  }
  if (name === 'implement') {
    const title = lines.map((l) => l.trim()).filter(Boolean).join(' ');
    if (!a.id) return '';
    return `<div class="v-todo"><span class="v-icon">${svgIcon('rocket')}</span><div class="v-todo-text"><strong>${esc(title || 'Plano pronto')}</strong><small>Plano salvo na tarefa</small></div>`
      + `<button type="button" class="v-add v-build" data-id="${esc(a.id)}">${svgIcon('check')} Implementar</button></div>`;
  }
  return md(inner);
}

function md(src) {
  const html = [];
  let list = null;
  let table = null;
  let fence = null; // bloco ::: aberto (pode chegar incompleto durante o streaming)
  const flush = () => {
    if (list) html.push(`<${list.tag}>${list.items.map((i) => `<li>${inline(i.replace(/^\[ \]\s*/, '○ ').replace(/^\[[xX]\]\s*/, '✓ '))}</li>`).join('')}</${list.tag}>`);
    if (table) {
      const rows = table.map((r, n) => `<tr>${r.map((c) => (n ? `<td>${inline(c)}</td>` : `<th>${inline(c)}</th>`)).join('')}</tr>`);
      html.push(`<div class="table"><table>${rows.join('')}</table></div>`);
    }
    list = null;
    table = null;
  };
  for (const line of String(src ?? '').split('\n')) {
    if (fence) {
      if (/^\s*:::\s*$/.test(line)) { html.push(block(fence.name, fence.attrs, fence.lines)); fence = null; } else fence.lines.push(line);
      continue;
    }
    const open = line.match(/^\s*:::\s*(\w+)\s*(.*)$/);
    if (open) { flush(); fence = { name: open[1].toLowerCase(), attrs: attrs(open[2]), lines: [] }; continue; }
    if (/^\s*\|.*\|\s*$/.test(line)) {
      if (list) flush();
      if (!/^\s*\|[\s:|-]+\|\s*$/.test(line)) (table ??= []).push(line.trim().slice(1, -1).split('|').map((c) => c.trim()));
      continue;
    }
    const item = line.match(/^\s*(?:([-*•])|\d+[.)])\s+(.*)/);
    if (item) {
      const tag = item[1] ? 'ul' : 'ol';
      if (table || (list && list.tag !== tag)) flush();
      (list ??= { tag, items: [] }).items.push(item[2]);
      continue;
    }
    flush();
    if (!line.trim()) continue;
    if (/^\s*([-*_])\1{2,}\s*$/.test(line)) { html.push('<hr>'); continue; }
    const h = line.match(/^#{1,6}\s+(.*)/);
    html.push(h ? `<h4>${inline(h[1])}</h4>` : `<p>${inline(line)}</p>`);
  }
  flush();
  if (fence) html.push(block(fence.name, fence.attrs, fence.lines));
  return html.join('');
}

// Texto para ler em voz alta: tira blocos visuais (:::), código, links, ícones, emojis e marcação.
const speakable = (s) => String(s)
  .replace(/```[\s\S]*?(```|$)/g, ' ')
  .split('\n').filter((l) => !/^\s*:::/.test(l)).join('\n')
  .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
  .replace(/https?:\/\/\S+/g, '')
  .replace(/:[a-z]+:/g, '')
  .replace(/^\s*(#+|[-*•]|\d+[.)])\s+/gm, '')
  .replace(/[*_`~>|#]/g, '')
  .replace(/\p{Extended_Pictographic}️?/gu, '')
  .replace(/\s+/g, ' ')
  .trim();

// Onde termina a última frase completa de um texto que ainda está chegando (0: nenhuma ainda).
// Fim de frase = . ! ? … : ; seguido de espaço, ou uma quebra de linha.
function sentenceEnd(s) {
  let end = 0;
  for (const m of String(s).matchAll(/[.!?…:;](?=\s)|\n/g)) end = m.index + m[0].length;
  return end;
}

if (typeof module === 'object') module.exports = { md, friendlyDue, localDay, speakable, sentenceEnd };
