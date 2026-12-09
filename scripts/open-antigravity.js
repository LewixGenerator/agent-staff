#!/usr/bin/env node

// Script para abrir terminal Antigravity com Claude via Omniroute
// Uso: node open-antigravity.js

const { spawn } = require('child_process');
const os = require('os');

// Configuração do Omniroute
const OMNIROUTE_URL = 'http://localhost:20128/v1';
const PROVIDER = 'anthropic'; // ou 'openai', 'google', etc
const MODEL = 'claude-3-5-sonnet-20241022';

// Detecta o terminal disponível
function getTerminalCommand() {
  const platform = os.platform();

  if (platform === 'darwin') {
    // macOS
    return {
      cmd: 'open',
      args: ['-a', 'Terminal', '.'],
      env: {
        OPENAI_API_BASE: OMNIROUTE_URL,
        OPENAI_API_KEY: process.env.OMNIROUTE_API_KEY || 'sk-local',
        ANTIGRAVITY_MODEL: MODEL,
      }
    };
  } else if (platform === 'linux') {
    // Linux
    return {
      cmd: 'x-terminal-emulator',
      args: ['-e', 'bash'],
      env: {
        OPENAI_API_BASE: OMNIROUTE_URL,
        OPENAI_API_KEY: process.env.OMNIROUTE_API_KEY || 'sk-local',
        ANTIGRAVITY_MODEL: MODEL,
      }
    };
  } else {
    throw new Error('Sistema operacional não suportado');
  }
}

// Cria script temporário para configurar o terminal
function createSetupScript() {
  const script = `
#!/bin/bash

# Configuração do Antigravity com Omniroute
export OPENAI_API_BASE="${OMNIROUTE_URL}"
export OPENAI_API_KEY="${process.env.OMNIROUTE_API_KEY || 'sk-local'}"

echo "🚀 Antigravity Terminal - Powered by Omniroute"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "Provider: ${PROVIDER}"
echo "Model: ${MODEL}"
echo "API Base: ${OMNIROUTE_URL}"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""

# Verifica se antigravity está instalado
if ! command -v agg &> /dev/null; then
    echo "⚠️  Antigravity não está instalado."
    echo ""
    echo "Instale com:"
    echo "  npm install -g @antigravity/cli"
    echo "  # ou"
    echo "  cargo install antigravity"
    echo ""
    read -p "Pressione Enter para fechar..."
    exit 1
fi

# Inicia antigravity
echo "Iniciando Antigravity..."
agg --provider openai --model ${MODEL}

# Mantém o terminal aberto se houver erro
if [ $? -ne 0 ]; then
    echo ""
    echo "❌ Erro ao iniciar Antigravity"
    read -p "Pressione Enter para fechar..."
fi
`;

  const fs = require('fs');
  const path = require('path');
  const tmpScript = path.join(os.tmpdir(), 'antigravity-setup.sh');

  fs.writeFileSync(tmpScript, script, { mode: 0o755 });
  return tmpScript;
}

// Função principal
async function main() {
  console.log('🚀 Abrindo terminal Antigravity com Claude via Omniroute...\n');

  // Verifica se OMNIROUTE_API_KEY está configurada
  if (!process.env.OMNIROUTE_API_KEY) {
    console.log('⚠️  OMNIROUTE_API_KEY não está configurada.');
    console.log('');
    console.log('Configure com:');
    console.log('  export OMNIROUTE_API_KEY="sua-api-key"');
    console.log('');
    console.log('Ou use uma chave local padrão (pode não funcionar):');
    console.log('  export OMNIROUTE_API_KEY="sk-local"');
    console.log('');
    process.exit(1);
  }

  const platform = os.platform();

  if (platform === 'darwin') {
    // macOS: Usa osascript para abrir Terminal.app com o script
    const setupScript = createSetupScript();

    const appleScript = `
tell application "Terminal"
    activate
    do script "bash ${setupScript}"
end tell
`;

    const proc = spawn('osascript', ['-e', appleScript]);

    proc.on('error', (err) => {
      console.error('❌ Erro ao abrir terminal:', err.message);
      process.exit(1);
    });

    proc.on('exit', (code) => {
      if (code === 0) {
        console.log('✅ Terminal aberto com sucesso!');
      } else {
        console.error('❌ Falha ao abrir terminal');
        process.exit(1);
      }
    });

  } else if (platform === 'linux') {
    // Linux: Abre terminal padrão
    const setupScript = createSetupScript();

    const proc = spawn('x-terminal-emulator', ['-e', `bash ${setupScript}`], {
      detached: true,
      stdio: 'ignore'
    });

    proc.unref();
    console.log('✅ Terminal aberto!');

  } else {
    console.error('❌ Sistema operacional não suportado');
    process.exit(1);
  }
}

// Executa
main().catch(err => {
  console.error('❌ Erro:', err.message);
  process.exit(1);
});
