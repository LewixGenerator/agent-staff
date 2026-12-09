const { contextBridge, ipcRenderer, webUtils } = require('electron');

const INVOKE = ['config:get', 'setup:status', 'setup:install', 'setup:login', 'setup:save',
  'memory:status', 'memory:install', 'dirs:pick', 'chat:send', 'chat:reset', 'chat:info', 'chat:size', 'chat:mode', 'chat:stop', 'chat:answer','voice:status', 'voice:listen', 'voice:dictation','voice:voices', 'voice:speak', 'voice:usage', 'voice:piper-voices', 'voice:piper-speak', 'voice:warm', 'voice:ptt-key','brain:set', 'omniroute:overview', 'omniroute:ladder',
  'setup:reopen', 'map:list', 'map:get', 'map:build', 'map:remove', 'omniroute:google', 'omniroute:dashboard',
  'chats:list', 'chats:remove', 'chats:pending', 'chats:dismiss', 'chats:tabs', 'chats:close', 'chats:close-idle', 'projects:pending', 'chat:open', 'runs:schedule', 'runs:cancel', 'runs:retry',
  'todos:get', 'todos:upsert', 'todos:remove', 'sprints:upsert', 'sprints:remove', 'projects:list', 'github:create', 'github:mirror', 'github:sync', 'github:status', 'github:install', 'github:login', 'github:work', 'github:deliver', 'github:prs', 'github:review', 'github:approve', 'github:merge', 'github:stats', 'github:project', 'github:flow', 'github:release', 'github:accounts', 'github:reuse', 'github:publish', 'github:line', 'github:save', 'github:auto', 'github:switch', 'github:commit', 'github:push', 'github:suggest', 'github:repos', 'github:clone', 'expo:build', 'expo:has', 'scripts:list', 'scripts:run', 'scripts:stop',
  'lib:list', 'persona:save', 'personas:all','lib:save', 'lib:remove', 'report:pdf', 'report:share', 'connectors:login', 'project:map', 'project:file', 'project:reveal', 'ui:mode', 'ui:hide', 'theme:giphy', 'theme:giphy-pick'];
const EVENTS = ['github:code', 'voice:ptt', 'chat:event', 'chat:show', 'todos:changed', 'dir:changed', 'ui:setup', 'nav', 'usage', 'omni:usage', 'setup:progress', 'scripts:changed', 'chats:tabs'];

contextBridge.exposeInMainWorld('api', {
  invoke: (ch, ...args) => (INVOKE.includes(ch) ? ipcRenderer.invoke(ch, ...args) : Promise.reject(new Error(`canal ${ch}`))),
  on: (ch, fn) => EVENTS.includes(ch) && ipcRenderer.on(ch, (_e, data) => fn(data)),
  // caminho real de um arquivo escolhido ou arrastado (File.path não existe mais no Electron 32+)
  filePath: (file) => webUtils.getPathForFile(file),
});
