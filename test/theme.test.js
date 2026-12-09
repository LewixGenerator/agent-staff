const test = require('node:test');
const assert = require('node:assert/strict');
const { dominantHue } = require('../ui/theme');
const { limited, toUi } = require('../src/claude');

const px = (...colors) => new Uint8ClampedArray(colors.flat());

test('dominantHue acha o tom que mais aparece e ignora cinza e transparente', () => {
  const blue = [40, 90, 230, 255];
  const orange = [240, 140, 30, 255];
  const gray = [128, 128, 128, 255];
  const clear = [255, 0, 0, 0]; // canto transparente do recorte
  const h = dominantHue(px(blue, blue, blue, orange, gray, gray, gray, gray, clear, clear));
  assert.ok(h >= 220 && h <= 230, `azul esperado, veio ${h}`);
  assert.equal(dominantHue(px(gray, gray, [0, 0, 0, 255], [255, 255, 255, 255])), null);
});

test('todo fundo de tema pronto é um fundo conhecido', () => {
  const { PRESETS, cleanTheme } = require('../ui/theme');
  for (const p of PRESETS) assert.equal(cleanTheme(p.theme).bg, p.theme.bg, p.id);
});

test('onGrad usa texto escuro nos tons claros (verde do Hacker) e sempre uma das duas cores', () => {
  const { onGrad } = require('../ui/theme');
  assert.equal(onGrad(145), '#1e1b3a');
  for (let h = 0; h < 360; h += 15) assert.match(onGrad(h), /^#(fff|1e1b3a)$/);
});

test('cleanTheme aceita só valores conhecidos e limita a camada por cima', () => {
  const { cleanTheme, THEME_DEFAULT } = require('../ui/theme');
  assert.deepEqual(cleanTheme(undefined), THEME_DEFAULT);
  const t = cleanTheme({ dark: true, bg: 'matrix', color: 'vermelho', veil: 500, giphyKey: 'abc' });
  assert.deepEqual(t, { ...THEME_DEFAULT, dark: true, bg: 'matrix', veil: 90 });
  assert.equal(cleanTheme({ bg: 'url(http://x)' }).bg, 'none');
  assert.equal(cleanTheme({ color: '#FF00aa' }).color, '#FF00aa');
});

test('todo tema pronto tem um avatar que existe e é SVG válido', () => {
  const { PRESETS } = require('../ui/theme');
  const { AVATARS, PREVIEWS } = require('../ui/avatars');
  const { FX_BASE } = require('../ui/theme');
  for (const p of PRESETS) {
    for (const dark of [false, true]) { // todo tema existe nos dois modos
      const pv = PREVIEWS[p.id]?.(dark), av = AVATARS[p.avatar]?.(dark);
      assert.match(pv ?? '', /^<svg .*<\/svg>$/s, `sem prévia: ${p.id} ${dark}`);
      assert.match(av ?? '', /^<svg [^>]*viewBox="0 0 256 256">.*<\/svg>$/s, `sem avatar: ${p.id} ${dark}`);
      assert.doesNotMatch(pv + av, /undefined|NaN/, `valor quebrado: ${p.id} ${dark}`);
      assert.doesNotMatch(pv + av, /<text[^>]*>[^<]*<(?!\/text>)/, `< solto dentro de texto (SVG inválido): ${p.id} ${dark}`);
    }
    assert.ok(FX_BASE[p.theme.bg].light && FX_BASE[p.theme.bg].dark, `fundo sem os dois modos: ${p.id}`);
  }
});

test('limited reconhece limite de uso e extrai o horário de volta', () => {
  assert.deepEqual(limited("You've hit your limit · resets 3pm (America/Sao_Paulo)"), { limit: { resets: '15h' } });
  assert.deepEqual(limited('resets 12:30am'), {}); // sem palavra de limite: não é aviso
  assert.deepEqual(limited('rate_limit'), { limit: { resets: null } });
  assert.deepEqual(limited('API Error: 429 {"type":"rate_limit_error"}'), { limit: { resets: null } });
  assert.equal(limited('Claude AI usage limit reached|1764000000').limit.resets, `${new Date(1764000000 * 1000).getHours()}h`);
  assert.deepEqual(limited('falhou por outro motivo'), {});
  // Groq: vem com "rate_limit_exceeded", mas é tamanho, não espera
  assert.deepEqual(limited('413 Request too large for model x on tokens per minute (TPM) rate_limit_exceeded'), { limit: { tooBig: true } });
  assert.deepEqual(limited('Prompt is too long'), { limit: { tooBig: true } });
});

test('toUi transforma erro da API em fim de turno com aviso de limite', () => {
  const ev = toUi({ type: 'assistant', error: 'rate_limit', message: { content: [{ type: 'text', text: "You've hit your limit · resets 9am" }] } });
  assert.deepEqual(ev, { type: 'done', error: "You've hit your limit · resets 9am", limit: { resets: '9h' } });
  assert.deepEqual(toUi({ type: 'result', is_error: true, result: 'Claude AI usage limit reached' }).limit, { resets: null });
  assert.equal(toUi({ type: 'result', is_error: true, result: 'falhou' }).limit, undefined);
});

test('sandboxed bloqueia escrita nas pastas "só olhar" e não mexe no resto', () => {
  const { sandboxed } = require('../src/claude');
  const base = { sandbox: { enabled: true, network: { allowedDomains: ['github.com'] } } };
  const out = sandboxed(base, ['/a/ro']);
  assert.deepEqual(out.sandbox.filesystem.denyWrite, ['/a/ro']);
  assert.deepEqual(out.sandbox.network, base.sandbox.network);
  assert.equal(base.sandbox.filesystem, undefined); // não altera o objeto original
  assert.equal(sandboxed(base, []), base);
});
