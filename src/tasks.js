// Lê o checklist do antigo semana.md (`- [ ] texto` / `- [x] texto`), agrupado pelo último `##`.
// Hoje só serve para migrar para os lembretes (todos.json).
const TASK = /^(\s*[-*] \[)( |x|X)(\]\s+)(.+)$/;

function parseTasks(md) {
  let section = '';
  return String(md ?? '').split('\n').flatMap((line, i) => {
    const h = line.match(/^#{2,6}\s+(.+)/);
    if (h) section = h[1].trim();
    const m = line.match(TASK);
    return m ? [{ line: i, text: m[4].trim(), done: m[2] !== ' ', section }] : [];
  });
}

module.exports = { parseTasks };
