const test = require('node:test');
const assert = require('node:assert/strict');
const { md, speakable, sentenceEnd } = require('../ui/markdown');

test('speakable: só o que dá para falar', () => {
  assert.equal(speakable('## Hoje\n- **Entregar** o PDF :calendar: 🚀\n::: card icon=alert title="Atenção"\nVeja [o site](https://x.com).\n:::'),
    'Hoje Entregar o PDF Veja o site.');
  assert.equal(speakable('1. Primeiro\n2. Segundo às 10:30'), 'Primeiro Segundo às 10:30');
  assert.equal(speakable('Rode isto:\n```sh\nnpm i\n```\nPronto.'), 'Rode isto: Pronto.');
});

test('sentenceEnd: corta só em frase completa', () => {
  assert.equal(sentenceEnd('Olá! Tudo bem? Estou ver'), 'Olá! Tudo bem?'.length);
  assert.equal(sentenceEnd('Sem fim ainda'), 0);
  assert.equal(sentenceEnd('Versão 2.5 chegou'), 0); // ponto sem espaço depois não é fim
  assert.equal(sentenceEnd('Linha\nmais'), 6);
});

test('md escapa HTML antes de formatar', () => {
  assert.equal(md('<img src=x onerror=alert(1)> **oi**'), '<p>&lt;img src=x onerror=alert(1)&gt; <strong>oi</strong></p>');
  assert.equal(md('`<b>`'), '<p><code>&lt;b&gt;</code></p>');
});

test('md: listas, checklist, títulos, linha e tabela', () => {
  assert.equal(md('## Hoje\n- a\n- [ ] b\n- [x] c'), '<h4>Hoje</h4><ul><li>a</li><li>○ b</li><li>✓ c</li></ul>');
  assert.equal(md('1. um\n2. dois\n\nfim'), '<ol><li>um</li><li>dois</li></ol><p>fim</p>');
  assert.equal(md('---'), '<hr>');
  assert.equal(md('| A | B |\n|---|---|\n| 1 | **2** |'), '<div class="table"><table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td><strong>2</strong></td></tr></table></div>');
  assert.equal(md('um *destaque* aqui'), '<p>um <em>destaque</em> aqui</p>');
  assert.equal(md('2 * 3 * 4'), '<p>2 * 3 * 4</p>');
});

const { friendlyDue } = require('../ui/markdown');

test('md: ícones conhecidos viram SVG, desconhecidos ficam como texto', () => {
  assert.match(md(':calendar: Reunião'), /^<p><svg class="i inline"[^>]*>.*<\/svg> Reunião<\/p>$/);
  assert.equal(md('às 10:30: fim :naoexiste:'), '<p>às 10:30: fim :naoexiste:</p>');
});

test('md: blocos visuais', () => {
  const card = md('::: card icon=alert title="Atenção <b>"\nPrazo **amanhã**\n:::');
  assert.match(card, /^<div class="v-card"><span class="v-icon"><svg/);
  assert.match(card, /<strong class="v-title">Atenção &lt;b&gt;<\/strong><p>Prazo <strong>amanhã<\/strong><\/p>/);
  assert.equal(md('::: steps\n1. Abrir\n2. **Salvar**\n:::'), '<ol class="v-steps"><li>Abrir</li><li><strong>Salvar</strong></li></ol>');
  assert.equal(md('::: stats\n3 | atrasadas\n10 | feitas\n:::'), '<div class="v-stats"><div class="v-stat"><b>3</b><span>atrasadas</span></div><div class="v-stat"><b>10</b><span>feitas</span></div></div>');
});

test('md: sugestão de lembrete escapa atributos e ignora data inválida', () => {
  const html = md('::: todo due=2099-01-02\nEntregar "PDF" <já>\n:::');
  assert.match(html, /data-title="Entregar &quot;PDF&quot; &lt;já&gt;" data-due="2099-01-02"/);
  assert.match(md('::: todo due=amanha\nX\n:::'), /data-due=""/);
  assert.equal(md('::: todo\n\n:::'), '');
});

test('md: botão Implementar só com id, e escapa', () => {
  assert.match(md('::: implement id="a<b"\nPlano X\n:::'), /class="v-add v-build" data-id="a&lt;b"/);
  assert.equal(md('::: implement\nX\n:::'), '');
});

test('md: bloco ainda aberto (streaming) já aparece', () => {
  assert.match(md('Oi\n::: steps\n1. Um'), /^<p>Oi<\/p><ol class="v-steps"><li>Um<\/li><\/ol>$/);
});

test('friendlyDue fala como gente', () => {
  assert.equal(friendlyDue('2026-11-25', '2026-11-25'), 'hoje');
  assert.equal(friendlyDue('2026-11-26', '2026-11-25'), 'amanhã');
  assert.equal(friendlyDue('2026-11-24', '2026-11-25'), 'ontem');
  assert.equal(friendlyDue('2026-11-20', '2026-11-25'), '5 dias atrás');
  assert.equal(friendlyDue('2026-11-28', '2026-11-25'), 'sábado');
  assert.equal(friendlyDue('2026-12-20', '2026-11-25'), '20 de dez');
});
