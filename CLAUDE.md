# Agent Staff

Agent Staff: assistente para macOS (Electron, JavaScript puro) que usa o Claude Code CLI como cérebro.
É feito para pessoas leigas: todo texto da tela é em português do Brasil, simples, sem jargão.
Comentários no código também são em português.

## Rodar e testar

```bash
npm install
npm test        # node --test, não abre o app
npm start       # abre com os seus dados reais
```

Modo de teste, com pastas descartáveis:

```bash
AGENT_STAFF_HOME=/tmp/x AGENT_STAFF_CLAUDE_DIR=/tmp/y npm start -- --user-data-dir=/tmp/z
```

- `AGENT_STAFF_HOME`: tarefas e anotações. `AGENT_STAFF_CLAUDE_DIR`: habilidades, regras e agentes.
- `--user-data-dir`: configurações, conversas e agendamentos. Sem ele, o teste usa os reais.
- O isolamento não é total: o `claude` conversa com a conta real, os conectores vêm do `~/.claude.json`
  e a instalação guiada grava em `~/.local`.

## Onde fica cada parte

- `src/`: processo principal (começa em `main.js`). `ui/`: a janela. `test/`: testes.
- `native/`: reconhecimento de fala do Mac (Swift). `scripts/setup-voice.sh`: instala a voz local.
- `templates/CLAUDE.md`: modelo entregue a quem instala o app. Não é este arquivo.
- O funcionamento de cada área está no `README.md`. Se ele divergir do código, vale o código.

## Cuidados

- Pastas "só olhar" nunca podem ser alteradas, nem por comando (`SANDBOX` e `BUILD_DENY` em `src/main.js`).
  Não afrouxe essas regras nem `DEFAULT_TOOLS` sem pedido explícito.
- Tudo que publica ou apaga fora do computador pede confirmação.
- `todos.json`: gravação atômica; arquivo corrompido gera erro, nunca é sobrescrito. Preserve `issue` e `pr`.
- Agendamentos ficam fora das pastas que o Claude edita (`src/runs.js`). Mantenha assim.
- Não suba o Electron para a 44 ou mais: exige macOS 13 e não abre no macOS 12.
- A pasta não tem histórico de versões (git): não há como desfazer por ali.

## Ao terminar um trabalho

1. Rode `npm test`.
2. Se o comportamento mudou, atualize o `README.md`.
