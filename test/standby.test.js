const test = require('node:test');
const assert = require('node:assert');
const { shouldRest, REST_AFTER } = require('../ui/standby.js');

test('descansa só parado e sem nada em andamento', () => {
  const ok = { idle: REST_AFTER, ready: true, busy: false, voice: false, intro: false };
  assert.ok(shouldRest(ok));
  for (const no of [{ idle: REST_AFTER - 1 }, { ready: false }, { busy: true }, { voice: true }, { intro: true }]) {
    assert.ok(!shouldRest({ ...ok, ...no }), JSON.stringify(no));
  }
});
