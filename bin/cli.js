#!/usr/bin/env node
// `agent-staff`        → abre na pasta global (~/Agent Staff)
// `agent-staff <pasta>` → abre apontando para um projeto (ex.: `agent-staff .`)
// Se o app já estiver aberto, ele só troca de pasta (single instance em src/main.js).
const { spawn } = require('node:child_process');
const path = require('node:path');

const appDir = path.join(__dirname, '..');
const args = [appDir, ...(process.argv[2] ? [`--dir=${path.resolve(process.argv[2])}`] : [])];

let cmd = 'npx';
let cmdArgs = ['--yes', 'electron@43', ...args];
try {
  cmd = require('electron'); // em node, require('electron') devolve o caminho do binário
  cmdArgs = args;
} catch {
  // shortcut: `npm i -g` não instala devDependencies (o electron fica lá por causa do electron-builder),
  // então baixamos via npx na 1ª execução; trocar por um postinstall se o download incomodar.
}

spawn(cmd, cmdArgs, { stdio: 'ignore', detached: true }).unref();
