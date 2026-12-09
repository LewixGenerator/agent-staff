#!/bin/bash

# Script para abrir Antigravity com Claude via Omniroute
# Uso: ./open-antigravity.sh [API_KEY]

OMNIROUTE_URL="http://localhost:20128/v1"
MODEL="claude-3-5-sonnet-20241022"

# Pega API key do argumento ou variável de ambiente
API_KEY="${1:-$OMNIROUTE_API_KEY}"

if [ -z "$API_KEY" ]; then
    echo "❌ API Key não fornecida"
    echo ""
    echo "Uso:"
    echo "  ./open-antigravity.sh sua-api-key"
    echo "  # ou"
    echo "  export OMNIROUTE_API_KEY='sua-api-key'"
    echo "  ./open-antigravity.sh"
    exit 1
fi

# Configura variáveis de ambiente para o Antigravity
export OPENAI_API_BASE="$OMNIROUTE_URL"
export OPENAI_API_KEY="$API_KEY"

echo "🚀 Iniciando Antigravity com Claude via Omniroute"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "URL: $OMNIROUTE_URL"
echo "Model: $MODEL"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""

# Verifica se Antigravity está instalado
if ! command -v agg &> /dev/null; then
    echo "⚠️  Antigravity não está instalado."
    echo ""
    echo "Instale com:"
    echo "  npm install -g @antigravity/cli"
    echo ""
    exit 1
fi

# Inicia Antigravity com o modelo Claude
agg --provider openai --model "$MODEL"
