// Reconhecimento de fala do próprio macOS (grátis). Uso: Transcrever <entrada.wav> <saida.txt> [palavras.txt]
// Roda como .app aberto pelo `open` (src/stt-mac.js): assim o pedido de permissão é dele, com o Info.plist dele.
// Saída: o texto, ou "ERRO: motivo".
import Foundation
import Speech

let args = CommandLine.arguments
guard args.count >= 3 else { exit(2) }
let out = URL(fileURLWithPath: args[2])
func finish(_ s: String) -> Never {
  try? s.write(to: out, atomically: true, encoding: .utf8)
  exit(0)
}

SFSpeechRecognizer.requestAuthorization { st in
  guard st == .authorized else { finish("ERRO: sem permissão de reconhecimento de fala (Ajustes do Sistema › Privacidade › Reconhecimento de Fala)") }
  guard let rec = SFSpeechRecognizer(locale: Locale(identifier: "pt-BR")), rec.isAvailable else { finish("ERRO: reconhecimento de fala indisponível agora") }
  let req = SFSpeechURLRecognitionRequest(url: URL(fileURLWithPath: args[1]))
  req.shouldReportPartialResults = false
  // Servidor da Apple (grátis, precisa de internet): erra bem menos que o modelo offline de pt-BR do macOS 12.
  req.requiresOnDeviceRecognition = false
  req.taskHint = .dictation
  // nomes e termos que a pessoa usa: um por linha
  if args.count > 3, let words = try? String(contentsOfFile: args[3], encoding: .utf8) {
    req.contextualStrings = words.split(separator: "\n").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
  }
  rec.recognitionTask(with: req) { r, e in
    if let r = r, r.isFinal { finish(r.bestTranscription.formattedString) }
    if let e = e as NSError? {
      // 1110 = não ouviu fala nenhuma: texto vazio, não erro
      if e.code == 1110 { finish("") }
      // o reconhecimento da Apple só funciona com o Ditado ligado
      if e.localizedDescription.contains("Siri and Dictation") { finish("ERRO: o Ditado do Mac está desligado. Ligue em Preferências do Sistema › Teclado › Ditado (e baixe o português) e tente de novo.") }
      finish("ERRO: \(e.localizedDescription)")
    }
  }
}
DispatchQueue.main.asyncAfter(deadline: .now() + 60) { finish("ERRO: demorou demais") }
RunLoop.main.run()
