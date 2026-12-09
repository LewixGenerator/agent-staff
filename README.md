# Agent Staff

Agent Staff: assistente para macOS (janela flutuante, barra lateral ou janela comum) que usa o **Claude Code CLI**
como cérebro. Abre ao ligar o Mac, diz "Bom dia" com os lembretes atrasados e do dia, e conversa com o Claude: tudo o que você já tem
configurado no Claude Code (conectores, skills, memória, CLAUDE.md) vale aqui também.

## Rodar

```bash
npm install
npm start                 # pasta global (~/Agent Staff)
npm start -- --dir=$PWD   # apontando para um projeto
npm test
```

Atalho **⌥ Espaço** mostra/esconde. **Esc** esconde. O ícone na barra de menu troca de pasta,
reabre a configuração ou encerra o app.

## Duas formas de instalar

| | Como | Uso |
|---|---|---|
| **App de Mac** | `npm run dist` → `.dmg` em `dist/` | Arrasta para Aplicativos; abre no login |
| **npm** | `npm i -g .` (ou do registry quando publicado) | `agent-staff` (global) ou `agent-staff .` (projeto) |

As duas convergem: se o app já estiver aberto, `agent-staff <pasta>` só troca a pasta da janela.

## Como funciona

```
janela (ui/) ──IPC──▶ main.js ──stdin/stdout JSON──▶ claude -p --input-format stream-json
                         │                              (1 processo vivo por sessão)
                         ├── ~/Agent Staff/todos.json   (lembretes: a janela e o Claude editam; antigas em concluidas.json)
                         └── ~/.claude/skills e rules  (Habilidades e Regras na janela)
```

- `src/claude.js`: o adaptador da CLI. Outra CLI (Codex, Gemini) = um arquivo irmão com a mesma interface.
- `src/shell.js`: pega o PATH do shell de login (apps abertos pelo Finder não herdam o do terminal).
- `src/setup.js`: instalação guiada do cérebro (ver "Instalação guiada" abaixo).
- Configuração em `~/Library/Application Support/Agent Staff/config.json` (nome, avatar, ferramentas liberadas).
- A persona vai para o Claude via `--append-system-prompt`: ele se apresenta pelo nome escolhido e fala sem jargão técnico.
- `src/todos.js`: lembretes em JSON (gravação atômica; arquivo corrompido gera erro em vez de ser sobrescrito). Um `semana.md` antigo é migrado uma vez. O `todos.json` guarda as abertas e as 10 concluídas mais recentes; as mais antigas vão para `concluidas.json` (para o Claude gastar menos tokens). A janela e o Resumo mostram as duas.
- `src/projects.js`: acha os projetos nas pastas liberadas (até 2 níveis), com nome (`productName` → título do README → pasta) e ícone (favicon/icon). Os lembretes são agrupados por projeto: o campo `project` ou, se vazio, o projeto citado no título/notas.
- `src/library.js`: Habilidades (`~/.claude/skills/<id>/SKILL.md`) e Regras (`~/.claude/rules/*.md`). As do ai-memory e as sincronizadas da conta Claude aparecem só para leitura. Excluir manda para a Lixeira do Mac.
- `ui/markdown.js`: markdown mínimo e seguro (escapa tudo antes de formatar) + blocos visuais.
- `src/connectors.js`: Conectores (servidores MCP) pelo próprio `claude mcp list/add-json/remove` (escopo do usuário). O `~/.claude.json` só é lido. Editar = remover e adicionar de novo (se falhar, o antigo volta; chave em branco mantém a anterior). Login (OAuth) abre o Claude interativo no `/mcp` numa janela do Terminal. Os conectores adicionados por aqui entram liberados (`mcp__<nome>`) nas próximas conversas; os da conta Claude e de plugins aparecem só para leitura.
- `src/library.js` também cuida dos Agentes (subagentes em `~/.claude/agents/<id>.md`: `name`, `description`, `model`).
- `src/project-map.js` + `ui/project-view.js`: aba Projetos. Para cada projeto: descrição, tecnologias, tarefas e o mapa de recursos de IA (CLAUDE.md/AGENTS.md…, `.claude/rules|skills|agents|commands`, `.mcp.json`, hooks/permissões, README e `docs/`). Só lê; a janela só abre arquivos que estão no mapa.
- `ui/todos-view.js`, `ui/library-view.js`: as abas Tarefas e Ferramentas (Habilidades, Regras, Agentes e Conectores).
- `ui/report-view.js`: aba Resumo (produtividade da semana/mês por projeto, índice de impacto por tipo, destaques, exportar PDF/e-mail/WhatsApp). Usa `doneAt` e o campo `type` das tarefas (`feature`, `improvement`, `bug`, `chore`, `research`).
- A persona pede ao Claude para registrar como tarefa concluída (com tópicos em `notes`) todo trabalho feito direto na conversa, para aparecer no Resumo.

## Menus

| Aba | Para o leigo | Para quem conhece kanban |
|---|---|---|
| Início | painel: data e saudação, 4 números (hoje, atrasadas, projetos a revisar, pedidos), destaque e pendências do GitHub | |
| Lembretes | "Entregar PDF" + Hoje/Amanhã/Sexta | modo **Quadro**: sprints, backlog, A fazer → Fazendo → Feito |
| Habilidades | "Quando devo usar?" + "Como fazer" | é um `SKILL.md` |
| Regras | "A regra" | é um `.md` em `~/.claude/rules` |
| Resumo | entregas da semana/mês por projeto, gráfico e destaques | índice: novidade 3, melhoria/correção 2, resto 1 |
| Projetos | o que é o projeto, tarefas e recursos de IA dele | mapa de `.claude/`, `.mcp.json`, `docs/` |
| Ferramentas → Agentes | "Quando devo chamar?" + "Como ele trabalha" + cérebro | é um `.md` em `~/.claude/agents` |
| Ferramentas → Conectores | nome + endereço (+ chave), editar e entrar | `claude mcp add-json --scope user` |

A barra de baixo tem 5 abas (Início, Tarefas, Resumo, Projetos, **Mais**), numa linha só mesmo na janela estreita.
**Mais** abre um menu com GitHub e Ferramentas; enquanto uma delas está aberta, a aba mostra o ícone e o nome dela.
O mesmo menu (`popMenu` em `ui/app.js`) serve o modo da conversa: setas andam, Esc e clique fora fecham.

Notificação do macOS 1×/dia para lembretes atrasados ou do dia. Mudanças em Habilidades e Regras valem a partir da próxima conversa.

## Formatos de janela

Configurações → "Como prefere me ver?" ou menu da barra de cima: **Flutuante** (400px no canto, sempre por cima),
**Barra lateral** (altura toda, à direita) e **Janela** (app comum com Dock, 1000×720).

## Conversar / Planejar / Implementar

O modo mora no botão de enviar (Enter envia, Shift+Enter quebra a linha): o ícone ao lado da seta mostra o escolhido
e abre um menu com **Automático** (padrão), Conversar, Planejar e Implementar. A escolha fica salva na janela.
Assim o rodapé da caixa cabe na barra lateral e na flutuante (anexar, voz, esforço, modo e enviar).
O contorno da caixa muda de cor em Planejar e Implementar.

**Automático** (`ui/intent.js`, `guessMode`): antes de cada mensagem, palavras-chave em português decidem o modo.
"Ajusta", "cria", "corrige", "pode implementar" → Implementar; "plano", "planeje" → Planejar; perguntas → Conversar.
Sem pistas ("obrigado", "continua"), segue no modo atual; pergunta no meio de um Implementar fica nele (sair reinicia
o processo). Na dúvida ("ajusta o menu?", ou "sim" logo depois de um plano) aparece em cima da caixa a pergunta com
os três caminhos, o palpite primeiro; a mensagem só vai depois da escolha. Na voz não dá para perguntar: vai no palpite.
O Planejar termina dizendo para responder "pode implementar", que o Automático entende.
Mensagens escritas enquanto a resposta chega (fila) vão no modo em que a conversa estiver.

Na caixa os ícones são desenhados (`ui/icons.js`), não emojis, cada um com a sua cor: Automático rosa, Conversar
azul, Planejar violeta, Implementar laranja. O botão do nível usa `LEVEL_ICONS` (`ui/app.js`), colorido pela faixa:
1–3 verde, 4–6 azul, 7–9 violeta, 10 e Automático rosa, configuração avançada cinza.

| Modo | Como é aplicado |
|---|---|
| 💬 Conversar | `acceptEdits`, como sempre |
| 🗺️ Planejar | `--permission-mode plan`: o CLI não deixa editar nada; responde com um plano em passos |
| 🛠️ Implementar | `acceptEdits` + terminal liberado **dentro do sandbox** do Claude Code (`--settings`) |

Implementar: os comandos só escrevem na pasta de trabalho e nas pastas "pode organizar". As "só olhar" entram
explícitas em `sandbox.filesystem.denyWrite` (testado: só a regra de Edit negado **não** bloqueia comandos, e
`--add-dir` deixa a pasta gravável). `allowUnsandboxedCommands: false` impede rodar fora do sandbox; rede só para
npm, PyPI e GitHub (`strictAllowlist`: outro site é negado na hora); `git push`, `gh api`, `gh pr merge` etc. negados.
`gh` roda fora do sandbox (Go falha no TLS dentro dele no macOS), mas preso às regras: só os comandos de consulta passam.
Se o pedido mexe numa pasta "só olhar", o Claude só planeja e explica.

Conversar ↔ Planejar troca no processo vivo (`control_request set_permission_mode`). Entrar ou sair de
Implementar reinicia o processo com `--resume <sessão>` (o sandbox só liga na partida); a conversa continua.
Limite de uso do Claude (`rate_limit`, 429, "hit your limit") vira um cartão "Preciso de uma pausa" com o horário de volta.

## Nível de esforço e consumo da sessão

Na caixa de mensagem: o ícone do nível com um anel do consumo da sessão. Tocar abre a folha **Quanto eu me esforço**,
enxuta e só com ícones: Automático / Eu escolho, o cartão do nível (ícone na cor da faixa, para que serve, modelo e
gasto em 5 bolinhas), a régua de 1 a 10, os medidores de sessão (5h) e semana, quem está pensando e **Avançado**.
`src/brain.js` mapeia o nível para `--model` + `--effort` (1–3 Haiku, 4–6 Sonnet, 7–9 Opus, 10 Fable; o effort sobe
antes de trocar de modelo, porque é o jeito mais barato de ganhar qualidade). "Configuração avançada" escolhe
modelo e effort livremente. Trocar reinicia o processo com `--resume` (vale também para as tarefas agendadas).
**Automático** (no topo da folha): a régua vira o teto ("até onde posso ir"). A conversa roda no nível 5
(ou no teto, se menor) e coordena; cada parte do pedido vai para um subagente (`Agent`) com o `model` + `effort` que
a parte pede, só entre os níveis até o teto (`brain.auto`, instrução no `--append-system-prompt`). No OmniRoute o
subagente só aceita haiku/sonnet/opus: cada um aponta por `ANTHROPIC_DEFAULT_*_MODEL` para o modelo dos níveis 2/5/8
da régua, cortado no teto, então ali o teto é garantido; no Claude ele vale pela instrução. A conversa mostra
"Chamando um ajudante rápido/equilibrado/caprichado". Automático e "Escolher o modelo eu mesmo" se desligam um ao outro.
O consumo vem do `rate_limit_event` do CLI (`unifiedWindows.five_hour/seven_day`), fica salvo em `<userData>/usage.json`
e zera sozinho quando passa o horário de renovação.

## Tamanho da conversa (gastar menos em chats longos)

A cada etapa o modelo relê a conversa inteira. O Claude dá desconto nessa releitura (cache de **1 hora**, por modelo);
quando a conversa fica parada mais de 1 hora, ou o nível de esforço troca de modelo, ela é relida inteira pelo preço
cheio. Numa conversa de 260 mil tokens, um pedido simples assim chegou a gastar mais de 10% da sessão. O OmniRoute não
tem desconto nenhum: cada etapa paga a conversa toda. Um chat novo e vazio já começa com cerca de 38 mil tokens
(regras, ferramentas, mapas e conectores).

- **Medidor**: na caixa de mensagem, "Conversa leve/média/pesada" com três barrinhas (proporção do tamanho escolhido).
  O número vem do `usage` de cada resposta (`contextSize` em `src/claude.js`, gravado em `chat.ctx`).
- **Pergunta antes de enviar** (`chats.costlyResume`): conversa com 60 mil tokens ou mais, no Claude, parada há 55 minutos
  ou mais, ou com outro modelo desde a última mensagem. Oferece **Chat novo com resumo**, **Chat novo, só este pedido**
  ou **Seguir aqui**. A voz não pergunta.
- **Resumo para o chat novo** (`chats.recap`): montado pelo app, sem gastar nada. Leva os pedidos e o fim da última
  resposta, e vai junto com a próxima mensagem (aparece como um chip na caixa, que dá para tirar).
- **Quando resumir** (folha do medidor): Curta, Média (padrão), Longa ou Sem limite = 100, 200 e 400 mil tokens, ou nada.
  Vira `CLAUDE_CODE_AUTO_COMPACT_WINDOW` (o CLI não aceita menos de 100 mil): passou disso, o próprio Claude resume a conversa
  e a linha do tempo mostra "Resumi a conversa para gastar menos". Trocar reinicia o processo com `--resume`.
- Ao fim de uma implementação numa conversa média ou pesada, o marco oferece **Próximo assunto em chat novo**.

## Mapa do projeto (economia de leitura)

Na página de cada projeto, **Criar o mapa** gera um índice do código: arquivos, funções (com a linha) e quem usa quem.
É a ideia do [Graphify](https://github.com/Graphify-Labs/graphify) refeita em JavaScript puro (`src/code-map.js`): sem IA,
sem Python, sem permissão nova e sem gravar nada dentro do projeto (vale para pastas "só olhar").

- **Onde fica.** O índice em texto vai para `~/Agent Staff/mapas/<projeto>.txt`; o cache, para `<userData>/mapas/`
  (fora do alcance do Claude, porque é ele que diz quais pastas o app relê).
- **Como o assistente usa.** Ao começar uma conversa, o app atualiza os mapas das pastas liberadas (só relê arquivo com
  data ou tamanho diferente) e acrescenta às instruções: buscar no índice (Grep) e ler só o trecho. No meio de uma conversa
  o índice não é refeito. Cópias de trabalho (pull request) não recebem o mapa.
- **Tela** (`ui/map-view.js`): desenho interativo (cores por pasta, busca, filtro por área, detalhes de cada arquivo),
  vista em lista para teclado, comparação de leitura e "peças centrais". Respeita "reduzir movimento".
- **Limites.** As funções são achadas por expressões regulares (formas incomuns ficam de fora); as ligações existem só em
  JavaScript/TypeScript, Python e HTML (`<script>`/`<link>`; funções globais entre arquivos não viram linha). Entram até
  3.000 arquivos de código de até 400 KB; `node_modules`, `dist`, `build`, pastas ocultas e atalhos ficam de fora, e o
  `.gitignore` não é lido. O desenho mostra até 300 arquivos.
- **Quanto economiza (medido em 29/11/2026).** Neste projeto, com Sonnet, 3 perguntas, 2 vezes com e sem o mapa, em ordem
  alternada: leitura total quase igual (34,1 mil contra 34,9 mil tokens), leitura nova (fora do cache) 20% menor e custo
  estimado 12% menor, com mais idas e voltas (5,2 contra 4,3). Variou muito por pergunta. É uma amostra pequena, num
  projeto pequeno; não prova economia em geral.
  Num projeto grande (2.853 arquivos, 6 perguntas, 2 vezes cada): custo estimado 22% menor, leitura nova 28% menor, texto
  devolvido pelas buscas e leituras 32% menor, idas e voltas de 10,2 para 8,7; leitura total e tempo iguais. A média de
  custo caiu nas 6 perguntas (de 5% a 39%). Numa pergunta aberta (isolamento entre instituições), só as respostas sem o
  mapa apontaram uma falha de acesso a mais: consultar menos código pode deixar passar o que não foi perguntado.

## Cérebro: Claude ou OmniRoute

Em Configurações → "Agora, meu cérebro", dá para trocar o Claude por um provedor conectado no
[OmniRoute](https://github.com/diegosouzapw/OmniRoute) deste computador (Antigravity/Gemini, Kiro, a própria conta do
Claude etc.). A tela lista cada provedor com quanto já foi usado de cada cota (sessão, semana, créditos); a esgotada aparece em
destaque, com quando renova. Ao lado fica o consumo do Claude: é só escolher um que ainda tem cota.

- **Só o modelo muda.** O Claude Code continua sendo o "corpo": ferramentas, pastas liberadas, sandbox do Implementar,
  conversas anteriores e tarefas agendadas funcionam igual. O app inicia o `claude` com `ANTHROPIC_BASE_URL` apontando
  para o OmniRoute e `--model <provedor>/<modelo>` (`src/omniroute.js`, `env`). Testado: Gemini pelo OmniRoute criou e
  leu arquivos de verdade.
- **Régua automática.** Ao escolher o provedor, um modelo dele com cota (o primeiro terço da escala, para gastar pouco)
  ordena os modelos do mais leve ao mais potente; os 10 níveis se espalham por essa ordem (`brain.ladder`). Fica salvo em
  `<userData>/omniroute.json` e só é refeito se a lista de modelos mudar ou em "Reordenar". Se nenhum modelo responder,
  a ordem sai de uma estimativa pelo nome (família, geração, low/medium/high). Não há `--effort`: o esforço já vem no
  modelo (`gemini-…-low`/`-high`). Modelos que não conversam (imagem, voz, transcrição, busca) ficam fora (`NOT_CHAT`).
- **Pedido grande demais.** Se o provedor recusa pelo tamanho ("request too large", "context length"), a conversa mostra
  "Pedido grande demais" e o atalho para trocar de cérebro, em vez do aviso de limite de uso.
- **Cota.** Lida de `/api/usage/provider-limits` do OmniRoute (ele consulta os provedores sozinho). Cada modelo segue a
  sua cota própria, ou a da família pelo nome (`claude_gpt_weekly` → Claude e GPT), ou a da conta. O anel do botão de
  esforço mostra a cota do modelo do nível escolhido.
- **Acesso.** As rotas de gestão do OmniRoute pedem o token de máquina que o CLI dele usa; o app lê esse token pelo
  módulo do próprio CLI instalado (`omniroute/bin/cli/utils/cliToken.mjs`). Porta: `http://127.0.0.1:20128`
  (outra só pela variável `OMNIROUTE_URL`).
- **Limites conhecidos.** E-mail e Drive ficam de fora com o OmniRoute (são conectores da conta do Claude). Se o
  OmniRoute passar a exigir chave de API para conversar, o chat falha até isso ser configurado no app (ainda não há
  campo para a chave).

## Instalação guiada

Na etapa "Agora, meu cérebro", o app confere o que falta e resolve com um botão ("Instalar para mim"), sem abrir o
Terminal e sem pedir a senha do computador: tudo vai para a pasta da pessoa (`src/setup.js`).

- **Claude.** Roda o instalador oficial (`claude.ai/install.sh`, que confere o checksum e instala em `~/.local/bin`) e
  emenda o login: `claude auth login` abre o navegador e recebe a resposta sozinho. Um link "Abrir o navegador de novo"
  reabre a página se ela não abriu.
- **OmniRoute.** Instala o que faltar: o Claude Code (é ele que mexe nas pastas), o Node.js (só se não houver um que
  sirva: 22.22.2+ ou 24–26; o oficial do nodejs.org, conferido pelo `SHASUMS256`, em `~/.local/share/agent-staff/node`,
  sem trocar o Node de quem já programa) e o OmniRoute (`npm install -g --prefix ~/.local/share/agent-staff/omniroute`,
  com um atalho `omniroute` em `~/.local/bin`). Depois liga o OmniRoute em segundo plano (`omniroute serve --daemon`); o
  chat também liga sozinho se ele estiver desligado (ex.: depois de reiniciar o computador).
- **Conta no OmniRoute.** "Conectar minha conta Google" faz o login do Antigravity sem passar pelo painel do OmniRoute:
  o app pede a URL de autorização com um endereço de retorno local (`127.0.0.1:<porta>`), recebe o código e entrega ao
  OmniRoute (`/api/oauth/antigravity/exchange`). Outros provedores (Kiro, Codex…) ficam pelo painel do OmniRoute.
- **Senha do painel do OmniRoute.** O painel abre numa janela do próprio app, já logado: o app entra com
  `/api/auth/login` e põe o cookie da sessão nessa janela (o navegador comum não recebe esse cookie). A senha fica
  cifrada pelo Keychain (`safeStorage`, em `<userData>/omniroute-senha`). Numa instalação nova, o app cria a senha na
  primeira partida do OmniRoute (`INITIAL_PASSWORD`, que só vale enquanto ele não tem senha guardada), então a pessoa
  nunca vê a tela de senha. Com um OmniRoute que já tinha senha, o app pergunta uma vez; "Não lembro a senha" cria
  uma nova (`omniroute reset-password --password-stdin`). Logins de provedores e links de fora do painel abrem no
  navegador comum.
- As tarefas rodam no processo principal, uma de cada vez; sair e voltar para a tela retoma a espera. Em erro, a tela
  mostra uma frase simples e os detalhes técnicos num "Ver detalhes".
- **Logos.** `ui/logos/` tem os logos dos provedores e das famílias de modelo (copiados do OmniRoute, licença MIT; ver
  `ui/logos/NOTICE.md`). A tela escolhe pelo nome do provedor ou do modelo (`logo()` em `ui/app.js`).

## Tarefas ligadas a issues do GitHub

`src/github.js` (usa o `gh` já conectado). A tarefa é a principal; a issue é o espelho.

- **Criar issue** (na tarefa): publica título e notas no repositório `origin` do projeto e guarda número e link.
- Concluir ou reabrir a tarefa pergunta se a issue fecha ou reabre. Fechar ou reabrir no GitHub atualiza a tarefa
  (ao abrir o app, a cada 10 minutos e no botão **Sincronizar com o GitHub**).
- O mesmo botão importa as issues abertas dos projetos. Etiquetas definem o tipo (`bug`, `enhancement`, `feature`…)
  e o prazo (`prazo: 2026-12-01`).
- Tudo que publica pede confirmação. Mudanças de título e notas não são reenviadas.

### Pull requests, conexão e avisos (`src/github-pr.js`, `ui/github-view.js`)

- **Conectar** (Mais › GitHub): instala o `gh` oficial (checksum conferido) e faz o login pelo navegador.
- **Página GitHub em dois níveis**: primeiro as contas (cartão com situação em ícone + palavra, quantos projetos há no
  Mac e as donas de repositórios dela: a conta pessoal e cada organização). Tocar numa dona abre os repositórios dela
  (`gh repo list`, até 300), com busca e o filtro Todos / Para baixar. Os que já estão no Mac têm **Abrir** (vai para
  a página do projeto); os outros têm **Baixar**.
- **Baixar** (`github:clone` em `src/main.js`): vai para a pasta onde já estão os projetos da mesma dona, ou para a
  primeira pasta "pode organizar"; nunca para "só olhar" nem por cima de uma pasta que já existe. Pede confirmação
  mostrando onde fica. Clona por https com o acesso da conta dona emprestado só para o comando
  (`credential.helper=!gh auth git-credential` + `GH_TOKEN`); depois, se a conta tem chave SSH com apelido, o endereço
  passa a usar o apelido (como "Trocar conta").
- **Implementar em pull request** (na tarefa): o Claude trabalha numa cópia (`git worktree` em `~/Agent Staff/copias/`),
  com as suas pastas só para leitura. **Abrir pull request** mostra os arquivos e pede confirmação. Incorporado = tarefa concluída.
- A página GitHub lista também os pedidos para juntar (pull requests) abertos, com a situação da revisão e das verificações
  (GitHub Actions: ok, verificando, falhou), linha, arquivos e +/−: revisão por IA (sem ferramentas), aprovar e juntar, sempre com confirmação.
- **Início › Pendências no GitHub** (`renderGitHome` em `ui/app.js`): um projeto por linha, com a linha aberta, arquivos,
  +/− e quantas mudanças faltam enviar, e até 3 pedidos para juntar (tocar abre o pedido). Arquivos com cara de senha
  não contam como pendência. Tocar num projeto abre a folha de revisão (abaixo); nada é salvo nem enviado direto do início.
- O Resumo mostra mudanças salvas, pull requests juntados e issues fechadas por projeto (não vai para PDF/e-mail).
- A cada 10 minutos avisa revisões nos seus pull requests e verificações do GitHub Actions que falharam.
- **Várias contas** (`src/github-accounts.js`, Mais › GitHub › Suas contas):
  - Cada comando `gh` com repositório usa o `GH_TOKEN` da conta dona dele: a própria conta ou uma organização da qual ela faz parte.
    Se duas contas servem, vale a principal; repositório de terceiros também usa a principal.
  - Acha as contas do Mac em todos os lugares comuns e junta por conta:
    - contas do `gh`, inclusive as de acesso vencido;
    - chaves SSH: apelidos do `~/.ssh/config`, `~/.ssh/id_*` e o `core.sshCommand` das identidades;
    - identidades do git por pasta (`includeIf` no `~/.gitconfig`).
  - `ssh -T` em modo sem senha descobre de quem é cada chave. Os projetos de cada conta vêm do apelido no endereço ou da pasta.
  - **Usar o login salvo no Mac**: aparece quando há login salvo no Chaveiro, de um `gh` antigo ou do git.
    O app só confere se ele existe; ao tocar, lê o login, e o macOS pode pedir licença. Depois faz
    `gh auth login --with-token` e confere a conta. Sem login salvo, fica **Conectar pelo navegador**.
  - Conectar outra conta devolve a principal para a de antes (`gh auth switch`).
  - O `git` (envio e busca) segue com a chave SSH do apelido do projeto. A IA, no chat, usa só a conta principal.
- **Trilha da tarefa**: Ideia → Em obra → Em revisão → Aprovado → Juntado, calculada de `status`, da cópia e do `pr`.
- **Página do projeto › No GitHub** (painel): blocos com a linha aberta, mudanças para salvar (`git status`), salvas
  para enviar (`HEAD --not --remotes`) e a versão atual. Logo abaixo, as ações:
  - **Revisar** abre a folha de revisão (`changesSheet` em `ui/github-view.js`), a mesma do início:
    - arquivo a arquivo, com o tipo (novo, alterado, apagado, renomeado) e linhas +/− (`git diff HEAD --numstat`);
    - aviso dos arquivos com cara de senha, que ficam de fora; as mudanças já salvas esperando envio;
    - a mensagem, que a IA sugere ao abrir (`github:suggest`, sem ferramentas) no estilo e idioma das mensagens
      recentes do projeto. O conteúdo de arquivos com cara de senha nunca vai para a IA. Dá para editar ou pedir outra;
      se a pessoa já começou a digitar, a sugestão não apaga.
    - **Só salvar**: `git add -A` sem arquivos com cara de senha e `commit` na linha aberta.
    - **Salvar e enviar**: salva e faz `push -u origin HEAD`, com a confirmação do app listando as mudanças.
  - **Lançar versão** e **Trocar conta** (folha com uma conta por botão, no lugar da antiga lista suspensa).
  - Salvar e enviar só valem em pastas "pode organizar" (ou na pasta aberta com `agent-staff <pasta>`).
  - Depois: as 5 últimas mudanças salvas, "Jeito de trabalhar" (recolhido) e o glossário.
- **Jeito de trabalhar** por repositório (`github-flows.json` nos dados do app):
  - Simples (padrão): ramo `tarefa/<id>` saindo da principal, como antes.
  - Organizado (git flow): `feature/`, `bugfix/` ou `chore/<id>` pelo tipo, saindo do `develop`.
    Escolher Organizado cria o `develop` no GitHub, com confirmação.
  - Não tem hotfix nem ramo `release/`: a versão sai direto do `develop`.
- **Lançar versão**: junta os pull requests desde a última versão e monta as notas por tipo.
  - O número sobe o meio se houver novidade (1.2.0 → 1.3.0); senão, sobe o fim. A primeira versão é `v1.0.0`.
  - No Organizado, primeiro abre e junta um pull request `develop` → principal.
  - Tudo depois de uma confirmação. A IA continua bloqueada para push, merge e release (`BUILD_DENY`).

## Conversas anteriores

Botão 🕘 no topo. A folha mostra as 10 mais recentes e **Ver mais** traz mais 10; a busca procura em todas (título,
última pergunta e pasta). Cada cartão tem o título em até 2 linhas, a última pergunta, "Hoje, 14:30" / "Ontem",
o número de mensagens e a pasta. Cada conversa é um JSON em `<userData>/chats/`, gravado pelo processo principal enquanto a
resposta chega (sobrevive à janela fechando). Reabrir mostra o histórico e a próxima mensagem roda com
`--resume <sessionId>` na pasta da conversa (o Claude guarda sessões por pasta). O mesmo `sessionId` faz o
processo retomar a conversa quando reinicia (troca de modo para Implementar, salvar Configurações).

## Anexos

Clipe na caixa de mensagem, ou arrastar arquivos para ela (até 10). Vão só os **caminhos**: o processo principal
confere que são arquivos reais (`cleanFiles`) e põe uma nota antes da mensagem; o Claude abre cada um com a
ferramenta Read (texto, PDF, imagem). O turno guarda os nomes (`files`) para o histórico.

## Conversa por voz

Botão de ondas na caixa de mensagem (`ui/voice-view.js`); some se a voz for desligada em Configurações › Voz. Ciclo:
microfone → detector de fala → WAV 16 kHz → `voice:listen` → `send(texto, { voice: true })`, a MESMA conversa do chat
(o processo principal acrescenta uma nota pedindo resposta curta, sem markdown) → a resposta aparece na linha do tempo
e é lida frase por frase enquanto chega (`sentenceEnd` + `speakable`, em `ui/markdown.js`).

- **Detector de fala:** Silero VAD, uma rede neural local (`ui/vendor/vad`). Se não carregar, vale o detector por volume.
- **Entender a fala (sempre grátis):** reconhecimento do macOS (`src/stt-mac.js` + `native/Transcrever.swift`) ou
  whisper.cpp, offline (`src/local-voice.js`). No "Automático", o da Apple com internet e o whisper sem; se o primeiro
  falhar, tenta o outro. Sem whisper instalado, só o do Mac, que é compilado na primeira vez (precisa do `swiftc`) e
  pede o Ditado ligado (a tela mostra o botão "Ligar o Ditado").
- **Responder:** voz do Mac (padrão), do Piper (grátis, neural, offline) ou do ElevenLabs (Flash v2.5, gasta créditos).
  Se o Piper ou o ElevenLabs falhar numa frase, ela sai na voz do Mac; chave recusada avisa uma vez e para de pedir
  até reabrir a voz. Em "Começar a falar na hora" (ligado de fábrica), a primeira frase de cada resposta sai na voz do Mac.
- **Voz local (opcional):** `scripts/setup-voice.sh` instala o whisper.cpp (modelo rápido; `--small` baixa também o
  mais preciso) e o Piper com três vozes em português, tudo na pasta de dados do app. Precisa de `git`, `cmake`,
  `curl`, `python3` e das ferramentas de linha de comando da Apple.
- **Chave do ElevenLabs (só para as vozes dele):** a colada nas Configurações (guardada no `config.json`) ou, sem ela,
  a do conector que já está no `~/.claude.json` (`ELEVENLABS_API_KEY`, `src/voice.js`). A chave salva não volta para a
  janela. Os créditos do mês aparecem nas configurações da voz.
- **Interromper:** falar por cima pausa a voz; se era fala de verdade (transcrição com texto), para de vez e pede
  `chat:stop` (control_request `interrupt` do CLI; se ele não confirmar em 4 s, o processo é fechado e a próxima
  mensagem retoma com `--resume`). Tocar no círculo também interrompe.
- **Apertar para falar:** segurar espaço ou o círculo grava, soltar envia; o detector de fala fica pausado. Na conversa
  contínua, o espaço pausa o microfone. **Esc** fecha a voz.
- **Atalho em qualquer app** (opcional, escolhido na engrenagem): no "apertar para falar", um toque começa e outro
  envia; na conversa contínua, abre a voz ou pausa o microfone.
- **Preferências:** a engrenagem tem as abas "Minha voz" e "Como eu te ouço". Voz, velocidade, volume, silenciar, modo
  de escuta, reconhecimento e modelo ficam no `localStorage` (`voice:prefs`); o atalho, no `config.json`.
- **Limites conhecidos:** sem cancelamento próprio do eco da caixa de som (só o do navegador e um filtro por volume);
  com fones, interromper falando funciona melhor. O `setup-voice.sh` não vai no `.dmg` nem no pacote npm.

## Tarefas que o assistente faz

Tocar numa tarefa abre a visualização (título, notas, plano); os campos mudam em **Editar**. As ações:

- **Gerar plano** / **Refazer plano**: conversa nova, modo Planejar; ao terminar, o app grava a resposta no campo `plan`.
- **Implementar**: conversa nova, modo Implementar, pedido já enviado (com o plano); a tarefa vai para "Fazendo".
- **Agendar para depois**: dia e hora. A cada minuto o app procura agendamentos vencidos e executa um por vez, num processo
  separado da conversa aberta (modo Implementar, com sandbox), sem perguntas. No fim: notificação do macOS
  ("terminei" / "não consegui") que abre a conversa gerada (marcada com ⏰ no histórico). Limite de 30 min.

Os agendamentos ficam em `<userData>/schedules.json`, **fora** das pastas que o Claude edita: ele pode mexer em
`todos.json`, mas não consegue agendar execuções para si mesmo (só a janela agenda). Horário perdido com o app
fechado roda quando o app abrir; execução interrompida pelo app fechando vira "não consegui" (não repete sozinha).

## Pastas e permissões

Configurações → "Onde posso te ajudar?". Cada pasta tem dois níveis:

| Nível | Como é aplicado |
|---|---|
| 👀 Só olhar | `--add-dir` + `--disallowedTools Edit(//pasta/**) Write(…) NotebookEdit(…)`: o bloqueio vence o `acceptEdits` (testado, inclusive com espaço no nome) |
| ✏️ Pode organizar | `--add-dir` com `acceptEdits`: lê e edita sem perguntar |

`~/Agent Staff` ("Minhas anotações") é sempre "pode organizar". Fora do modo Implementar, comandos de terminal
ficam na lista só leitura de `DEFAULT_TOOLS` (gh/git de consulta); em Implementar, rodam no sandbox (acima).

## Visual

Tema claro de propósito (público leigo), gradiente azul → violeta → rosa (a paleta inteira sai de um tom, `--h`;
Configurações → "Cores" troca o tom e sugere um a partir da cor dominante da foto do assistente), e uma esfera animada que muda
de ritmo: respira parada, pulsa pensando, vibra respondendo. As ações aparecem em linguagem comum
("Consultando o GitHub…", "Olhando seus e-mails…") em vez do nome da ferramenta, e as fontes consultadas
viram selos com ícone no topo da resposta.

**Abertura** (`ui/intro.js`): só quando o app abre (o processo principal manda `?intro=1` na primeira janela; recriar a
janela ao trocar o formato não repete). Em cerca de 2,5 s, poeira de luz no tom do tema converge, a esfera (com a foto
do assistente) surge com duas ondas e uma explosão de faíscas, o nome aparece letra a letra com um brilho, vem a
saudação, e a tela se abre em círculo a partir da esfera, revelando o app. Toque ou tecla pula. Com "reduzir
movimento" ligado no Mac, não aparece.

A persona ensina o Claude a usar blocos visuais (até 2 por resposta), que a janela desenha com ícones SVG:

```
:calendar: atalhos de ícone no meio do texto
::: card icon=alert title="Atenção"      → cartão com ícone
::: steps                                → passos numerados
::: stats                                → números grandes ("3 | atrasados")
::: todo due=2026-11-27                  → sugestão com botão "Lembrar" (vira lembrete)
```

Para testar sem tocar nos arquivos reais: `AGENT_STAFF_HOME=/tmp/x AGENT_STAFF_CLAUDE_DIR=/tmp/y npm start`.

## Memória de longo prazo: ai-memory (opcional)

[ai-memory](https://github.com/akitaonrails/ai-memory) (Fabio Akita, MIT) é um servidor local que captura
o que acontece nas sessões via hooks do Claude Code e gera um wiki em markdown, com "onde paramos"
entre sessões e entre CLIs diferentes.

Integração: **nenhum código no app.** Como o app roda o `claude` de verdade, os hooks e o MCP que o
`ai-memory setup` instala valem automaticamente. A configuração inicial só detecta se está instalado
e oferece instalar (abre o Terminal com o instalador oficial e o `ai-memory setup`, que mostra o plano e
pede confirmação). Tem binário para Mac Intel (`macos-x86_64`).

Ideias para depois: painel "onde paramos" usando a API `/api/v1` do servidor, ou `ai-memory recent --global`
no "Montar meu dia".

## Limites conhecidos (v0.2)

- **macOS 12 trava o Electron na versão 43.** A 44+ exige macOS 13 (falha com `SMAppService`). Testado: 41, 42 e 43 abrem; 44 e 45 não.
- **Permissões:** ainda sem botões de aprovar/negar. Edições só dentro da pasta de trabalho (`acceptEdits`); fora isso, só as ferramentas em `allowedTools` do config. Próximo passo: hook `PreToolUse` → botões na janela (como o [Clui CC](https://github.com/lcoutodemos/clui-cc)).
- `openAtLogin` em modo dev registra o binário do Electron; use o `.app` para isso.
- O ícone do `.app` no Finder é fixo; o avatar aparece na janela e na barra de menu.
- Habilidades que vêm de plugins não aparecem na lista (só `~/.claude/skills`).
- Lembretes não se repetem (sem "toda segunda") e não têm horário, só dia.

## Roadmap

1. Aprovar/negar ferramentas na janela
2. Lembretes recorrentes e com horário
3. Outras CLIs (Codex) como adaptadores
4. Definir o nome e publicar
