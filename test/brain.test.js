const test = require('node:test');
const assert = require('node:assert/strict');
const { LEVELS, MODELS, EFFORTS, clean, pick } = require('../src/brain');

test('níveis 1–10 usam modelos e esforços que existem, e o gasto nunca diminui', () => {
  assert.equal(LEVELS.length, 10);
  for (const [i, l] of LEVELS.entries()) {
    assert.ok(Object.hasOwn(MODELS, l.model) && Object.hasOwn(EFFORTS, l.effort), `nível ${i + 1}`);
    if (i) assert.ok(l.cost >= LEVELS[i - 1].cost, `nível ${i + 1} gasta menos que o anterior`);
  }
});

test('clean só aceita valores conhecidos; pick devolve o modelo e o esforço', () => {
  assert.deepEqual(clean(), { level: 5 });
  assert.deepEqual(clean({ level: 99 }), { level: 5 });
  assert.deepEqual(clean({ level: 1, custom: true, model: 'rm -rf', effort: 'low' }), { level: 1 });
  assert.deepEqual(pick({ level: 1 }), { model: 'haiku', effort: 'low' });
  assert.deepEqual(pick({ level: 3, custom: true, model: 'opus', effort: 'max' }), { model: 'opus', effort: 'max' });
  assert.deepEqual(pick(undefined), { model: 'sonnet', effort: 'medium' });
});

test('régua do OmniRoute: espalha os modelos pelos 10 níveis, do mais leve ao mais potente', () => {
  const { ladder } = require('../src/brain');
  const m = (n) => Array.from({ length: n }, (_, i) => ({ id: `p/m${i}`, name: `M${i}` }));
  const three = ladder(m(3));
  assert.deepEqual(three.levels.map((l) => l.model), ['p/m0', 'p/m0', 'p/m0', 'p/m1', 'p/m1', 'p/m1', 'p/m1', 'p/m2', 'p/m2', 'p/m2']);
  assert.equal(three.levels[0].label, 'M0');
  assert.equal(three.levels[0].name, 'Levinho'); // mesmos nomes da régua do Claude
  const many = ladder(m(14)).levels.map((l) => Number(l.model.slice(3)));
  assert.equal(many[0], 0);
  assert.equal(many[9], 13); // pontas sempre entram
  assert.ok(many.every((x, i) => !i || x > many[i - 1])); // sempre sobe
  assert.deepEqual(ladder(m(1)).levels.map((l) => l.model), Array(10).fill('p/m0'));
});

test('automático: o nível vira teto, a conversa coordena no meio e os ajudantes nunca passam do teto', () => {
  const { auto, ladder } = require('../src/brain');
  assert.deepEqual(clean({ level: 9, auto: true, custom: true, model: 'opus', effort: 'max' }), { level: 9, auto: true });
  assert.equal(auto({ level: 9 }), null); // desligado: nada muda
  assert.deepEqual(pick({ level: 9, auto: true }), { model: 'sonnet', effort: 'medium' }); // coordena no nível 5
  assert.deepEqual(pick({ level: 2, auto: true }), { model: 'haiku', effort: 'medium' }); // teto abaixo de 5
  const low = auto({ level: 3, auto: true });
  assert.match(low.note, /"haiku", effort "high"/);
  assert.doesNotMatch(low.note, /sonnet|opus|fable/);
  assert.deepEqual(low.env, {});
  const t = ladder([{ id: 'g/lite', name: 'Lite' }, { id: 'g/flash', name: 'Flash' }, { id: 'g/pro', name: 'Pro' }]);
  const o = auto({ level: 4, auto: true }, t);
  assert.deepEqual(o.env, { ANTHROPIC_DEFAULT_HAIKU_MODEL: 'g/lite', ANTHROPIC_DEFAULT_SONNET_MODEL: 'g/flash', ANTHROPIC_DEFAULT_OPUS_MODEL: 'g/flash' });
  assert.doesNotMatch(o.note, /opus|sonnet/); // só o haiku cabe abaixo do nível 4
  assert.match(auto({ level: 10, auto: true }, t).note, /"opus"/);
});

test('clean/pick com a régua do OmniRoute: modelo avançado só se for da régua, sem --effort', () => {
  const { ladder } = require('../src/brain');
  const t = ladder([{ id: 'ag/lite', name: 'Lite' }, { id: 'ag/pro', name: 'Pro' }]);
  assert.deepEqual(clean({ level: 2, custom: true, model: 'ag/pro', effort: 'max' }, t), { level: 2, custom: true, model: 'ag/pro' });
  assert.deepEqual(clean({ level: 2, custom: true, model: 'opus', effort: 'max' }, t), { level: 2 }); // modelo do Claude não vale aqui
  assert.deepEqual(pick({ level: 1 }, t), { model: 'ag/lite', effort: null });
  assert.deepEqual(pick({ level: 10 }, t), { model: 'ag/pro', effort: null });
  assert.deepEqual(pick({ custom: true, model: 'ag/pro' }, t), { model: 'ag/pro', effort: null });
});
