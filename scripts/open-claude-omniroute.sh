#!/bin/bash

# Script para abrir Claude CLI conectado ao Omniroute
# Uso: ./open-claude-omniroute.sh

PROJECT_DIR="$HOME/Documents/github/Lewix/agent-staff"

echo "🚀 Abrindo Claude CLI via Omniroute"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "Base URL: http://localhost:20128"
echo "Model: kiro/claude-sonnet-4.5"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""

cd "$PROJECT_DIR" && \
ANTHROPIC_BASE_URL=http://localhost:20128 \
ANTHROPIC_AUTH_TOKEN=local \
ANTHROPIC_DEFAULT_HAIKU_MODEL=kiro/claude-haiku-4.5 \
claude --model kiro/claude-sonnet-4.5
