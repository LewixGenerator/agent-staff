// Textos das notificações do app (lembretes do dia e tarefas que o assistente fez sozinho).
// Só monta o texto: quem mostra a notificação é o main.js.

// Lembrete do dia a partir de todos.summary(). null = nada para hoje nem atrasado.
function reminder(s, name) {
  const items = [...s.overdue, ...s.today];
  if (!items.length) return null;
  const parts = [];
  if (s.today.length) parts.push(`${s.today.length} para hoje`);
  if (s.overdue.length) parts.push(`${s.overdue.length} ${s.overdue.length > 1 ? 'atrasadas' : 'atrasada'}`);
  return {
    title: `${name}: você tem tarefas`,
    body: `${parts.join(' e ')}. ${items[0].title}${items.length > 1 ? ' e mais…' : ''}`,
  };
}

// Como terminou uma tarefa agendada. turn: { error, limit }; done: a tarefa ficou concluída
// (null = não dá para saber, ex. cópia para pull request, que não conclui a tarefa);
// again: vai tentar de novo quando a cota renovar; waiting: há outra esperando por esta.
function runEnd({ turn, done, again, waiting, name, title }) {
  const why = turn.limit && (turn.limit.tooBig ? 'O pedido não coube no limite da conta.' : 'Chegou ao limite de uso.');
  let failed = !!turn.error;
  let note = why || (turn.error || '').slice(0, 300);
  if (!failed && done === false) {
    failed = true;
    note = 'Terminei a resposta, mas a tarefa não ficou concluída.';
  }
  const body = again ? `${why} Continuo sozinho quando renovar.`
    : failed ? `${why || 'Toque para ver o que aconteceu.'}${waiting ? ' A sequência ficou pausada.' : ''}`
      : 'Toque para ver o que eu fiz.';
  return { failed, note, title: `${name}: ${again ? 'pausei' : failed ? 'não consegui terminar' : 'terminei'} "${title}"`, body };
}

module.exports = { reminder, runEnd };
