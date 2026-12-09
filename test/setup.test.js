const test = require('node:test');
const assert = require('node:assert');
const { nodeOk } = require('../src/setup');

test('nodeOk segue o que o OmniRoute pede (22.22.2+ na linha 22, ou 24 a 26)', () => {
  for (const v of ['v22.22.2', '22.23.0', 'v24.16.0', 'v26.1.0']) assert.ok(nodeOk(v), v);
  for (const v of ['v22.22.1', 'v22.9.0', 'v23.5.0', 'v20.18.0', 'v27.0.0', '', 'abc']) assert.ok(!nodeOk(v), v);
});
