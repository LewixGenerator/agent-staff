const test = require('node:test');
const assert = require('node:assert/strict');
const { guessMode } = require('../ui/intent');

const g = (text, current) => guessMode(text, current);

test('automático: pedido de fazer vai para Implementar', () => {
  assert.deepEqual(g('Ajusta pra mim o menu do projeto do assistente'), { mode: 'build', sure: true });
  assert.deepEqual(g('pode implementar'), { mode: 'build', sure: true });
  assert.deepEqual(g('Você consegue comprimir os vídeos?'), { mode: 'build', sure: true });
});

test('automático: plano vai para Planejar', () => {
  assert.deepEqual(g('Monte um plano para a viagem'), { mode: 'plan', sure: true });
  assert.deepEqual(g('faça um plano de estudos'), { mode: 'plan', sure: true });
  assert.deepEqual(g('proponha como ajustar o login'), { mode: 'plan', sure: false });
});

test('automático: perguntas ficam na conversa', () => {
  assert.deepEqual(g('o que tenho para fazer hoje?'), { mode: 'chat', sure: true });
  assert.deepEqual(g('Quais são minhas tarefas?'), { mode: 'chat', sure: true });
  assert.deepEqual(g('faz sentido?'), { mode: 'chat', sure: true });
  assert.deepEqual(g('monte meu dia'), { mode: 'chat', sure: true });
});

test('automático: na dúvida pergunta; sem pistas segue no modo atual', () => {
  assert.deepEqual(g('ajusta o menu?'), { mode: 'build', sure: false });
  assert.deepEqual(g('sim', 'plan'), { mode: 'build', sure: false });
  assert.deepEqual(g('obrigado!', 'build'), { mode: 'build', sure: true });
  assert.deepEqual(g('e o botão, como ficou?', 'build'), { mode: 'build', sure: true });
  assert.deepEqual(g('obrigado!'), { mode: 'chat', sure: true });
});
