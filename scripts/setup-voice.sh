#!/bin/bash
# Instala a voz local grátis do Agent Staff (macOS Intel ou Apple Silicon): whisper.cpp para entender
# e Piper para falar, com vozes pt-BR. Pode rodar de novo: pula o que já está pronto.
# Precisa de: git, cmake (brew install cmake), curl, python3 e as ferramentas de linha de comando da Apple.
# Uso: scripts/setup-voice.sh [--small]   (--small também baixa o modelo mais preciso do whisper, 190 MB)
set -euo pipefail

D="$HOME/Library/Application Support/Agent Staff"
M="$D/models"
WHISPER_TAG=v1.8.2
PIPER_TAG=2023.11.14-2
PHONEMIZE_TAG=2023.11.14-4
HF=https://huggingface.co
VOICES=(faber cadu jeff) # vozes pt-BR do Piper (medium)

mkdir -p "$M"
for tool in git cmake curl python3; do command -v $tool >/dev/null || { echo "Falta o $tool. Instale e rode de novo."; exit 1; }; done
case "$(uname -m)" in arm64) ARCH=aarch64 ;; *) ARCH=x64 ;; esac

get() { [ -s "$2" ] || { echo "baixando $(basename "$2")…"; curl -fL --progress-bar -o "$2.part" "$1" && mv "$2.part" "$2"; }; }

# ---- whisper.cpp (compila: o Homebrew não instala no macOS 12) ----
if [ ! -x "$D/whisper-src/build/bin/whisper-server" ]; then
  echo "compilando o whisper.cpp ($WHISPER_TAG)…"
  [ -d "$D/whisper-src" ] || git clone -q --depth 1 --branch $WHISPER_TAG https://github.com/ggml-org/whisper.cpp "$D/whisper-src"
  cmake -S "$D/whisper-src" -B "$D/whisper-src/build" -DCMAKE_BUILD_TYPE=Release -DWHISPER_BUILD_TESTS=OFF -DBUILD_SHARED_LIBS=OFF >/dev/null
  cmake --build "$D/whisper-src/build" -j 8 --target whisper-cli whisper-server >/dev/null
fi
get "$HF/ggerganov/whisper.cpp/resolve/main/ggml-base-q5_1.bin" "$M/ggml-base-q5_1.bin"
[ "${1:-}" = "--small" ] && get "$HF/ggerganov/whisper.cpp/resolve/main/ggml-small-q5_1.bin" "$M/ggml-small-q5_1.bin"

# ---- Piper ----
P="$D/piper"
if [ ! -x "$P/piper" ]; then
  echo "baixando o Piper…"
  curl -fsSL "https://github.com/rhasspy/piper/releases/download/$PIPER_TAG/piper_macos_$ARCH.tar.gz" | tar xz -C "$D"
fi
# O release do Piper para Mac vem sem as bibliotecas: elas estão no piper-phonemize.
if [ ! -s "$P/lib/libonnxruntime.1.14.1.dylib" ] || file "$P/lib/libonnxruntime.1.14.1.dylib" | grep -q dSYM; then
  echo "baixando as bibliotecas do Piper…"
  curl -fsSL "https://github.com/rhasspy/piper-phonemize/releases/download/$PHONEMIZE_TAG/piper-phonemize_macos_$ARCH.tar.gz" | tar xz -C "$P"
  mkdir -p "$P/lib"
  # só bibliotecas de verdade (o pacote traz também arquivos de depuração .dSYM com o mesmo nome)
  find "$P/piper-phonemize" -name '*.dylib' -not -path '*.dSYM*' -exec cp {} "$P/lib/" \;
  # os dados de pronúncia têm que ser da mesma versão das bibliotecas
  rm -rf "$P/espeak-ng-data" && cp -R "$P/piper-phonemize/share/espeak-ng-data" "$P/"
fi

for v in "${VOICES[@]}"; do
  base="$HF/rhasspy/piper-voices/resolve/main/pt/pt_BR/$v/medium/pt_BR-$v-medium"
  get "$base.onnx" "$M/pt_BR-$v-medium.onnx"
  get "$base.onnx.json" "$M/pt_BR-$v-medium.onnx.json"
done

# As vozes novas trazem fonemas de 2 caracteres ("aɪ") que este Piper recusa; o espeak nunca os gera em português.
python3 -I - "$M" <<'PY'
import glob, json, sys
for p in glob.glob(sys.argv[1] + '/*.onnx.json'):
    j = json.load(open(p, encoding='utf-8'))
    m = j.get('phoneme_id_map', {})
    bad = [k for k in m if len(k) != 1]
    if bad:
        for k in bad: m.pop(k)
        json.dump(j, open(p, 'w', encoding='utf-8'), ensure_ascii=False, indent=2)
        print(f'ajustado {p.split("/")[-1]}: {bad}')
PY

echo "Pronto. Abra o Agent Staff › Conversa por voz › engrenagem para escolher as vozes."
