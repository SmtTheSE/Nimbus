// Nimbus live dictation helper for macOS.
//
// Reads 16 kHz mono 16-bit little-endian PCM on stdin and prints one JSON object per line on stdout:
//   {"type":"ready","onDevice":true}
//   {"type":"partial","text":"open my cal"}      (the whole draft so far, replaced each time)
//   {"type":"final","text":"Open my calendar."}  (after stdin closes)
//   {"type":"error","code":"speech-denied","message":"..."}
// `--status` prints {"type":"status","speech":"authorized|denied|restricted|not-determined","onDevice":bool}
// without asking for anything. `--locale <id>` picks the language (default: the Mac's).
//
// Built once into dist-node/bin by scripts/build-dictation-helper.mjs and shipped inside Nimbus.app,
// so macOS asks for Speech Recognition on behalf of Nimbus, which declares why it needs it.
// Recognition stays on the Mac where the Mac supports it.

import AVFoundation
import Foundation
import Speech

setvbuf(stdout, nil, _IOLBF, 0)

let emitLock = NSLock()
func emit(_ obj: [String: Any]) {
  emitLock.lock()
  defer { emitLock.unlock() }
  if let data = try? JSONSerialization.data(withJSONObject: obj), let line = String(data: data, encoding: .utf8) {
    FileHandle.standardOutput.write((line + "\n").data(using: .utf8)!)
  }
}

func fail(_ code: String, _ message: String) -> Never {
  emit(["type": "error", "code": code, "message": message])
  exit(2)
}

func statusName(_ s: SFSpeechRecognizerAuthorizationStatus) -> String {
  switch s {
  case .authorized: return "authorized"
  case .denied: return "denied"
  case .restricted: return "restricted"
  case .notDetermined: return "not-determined"
  @unknown default: return "unknown"
  }
}

var localeId: String? = nil
var statusOnly = false
var argIndex = 1
let argv = CommandLine.arguments
while argIndex < argv.count {
  let a = argv[argIndex]
  if a == "--status" { statusOnly = true }
  if a == "--locale", argIndex + 1 < argv.count {
    localeId = argv[argIndex + 1]
    argIndex += 1
  }
  argIndex += 1
}

func makeRecognizer() -> SFSpeechRecognizer? {
  if let id = localeId, !id.isEmpty, let r = SFSpeechRecognizer(locale: Locale(identifier: id)) { return r }
  return SFSpeechRecognizer()
}

if statusOnly {
  emit([
    "type": "status",
    "speech": statusName(SFSpeechRecognizer.authorizationStatus()),
    "onDevice": makeRecognizer()?.supportsOnDeviceRecognition ?? false,
  ])
  exit(0)
}

// 1. Permission. The first time, macOS shows its Speech Recognition prompt for Nimbus.
var auth = SFSpeechRecognizer.authorizationStatus()
if auth == .notDetermined {
  let sem = DispatchSemaphore(value: 0)
  SFSpeechRecognizer.requestAuthorization { s in
    auth = s
    sem.signal()
  }
  // Leave the person time to read the prompt; audio keeps queueing in the pipe meanwhile.
  if sem.wait(timeout: .now() + 120) == .timedOut { fail("speech-timeout", "No answer to the Speech Recognition prompt.") }
}
if auth != .authorized {
  fail(auth == .restricted ? "speech-restricted" : "speech-denied", "Speech Recognition is not allowed for Nimbus.")
}

guard let recognizer = makeRecognizer() else { fail("unavailable", "Speech recognition does not support this language.") }
if !recognizer.isAvailable { fail("unavailable", "Speech recognition is not available right now.") }
// Results arrive on the main queue by default, which this tool keeps blocked waiting for the end.
let resultQueue = OperationQueue()
resultQueue.maxConcurrentOperationCount = 1
recognizer.queue = resultQueue

// 2. One streaming request fed from stdin.
let request = SFSpeechAudioBufferRecognitionRequest()
request.shouldReportPartialResults = true
request.taskHint = .dictation
let onDevice = recognizer.supportsOnDeviceRecognition
if onDevice { request.requiresOnDeviceRecognition = true }
if #available(macOS 13.0, *) { request.addsPunctuation = true }

guard let format = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 16000, channels: 1, interleaved: false) else {
  fail("internal", "Could not set up the audio format.")
}

let done = DispatchSemaphore(value: 0)
let stateLock = NSLock()
var lastText = ""
var finished = false

func finish(_ obj: [String: Any]) {
  stateLock.lock()
  if finished {
    stateLock.unlock()
    return
  }
  finished = true
  stateLock.unlock()
  emit(obj)
  done.signal()
}

let task = recognizer.recognitionTask(with: request) { result, error in
  if let result = result {
    let text = result.bestTranscription.formattedString
    stateLock.lock()
    lastText = text
    stateLock.unlock()
    if result.isFinal {
      finish(["type": "final", "text": text])
      return
    }
    emit(["type": "partial", "text": text])
  }
  if let error = error {
    stateLock.lock()
    let text = lastText
    stateLock.unlock()
    // Ending the audio early, or a pause the recognizer treats as the end, still keeps what was heard.
    if !text.isEmpty {
      finish(["type": "final", "text": text])
    } else {
      let ns = error as NSError
      let nothingHeard = ns.code == 1110 || ns.code == 203 || ns.code == 216
      finish(nothingHeard
        ? ["type": "final", "text": ""]
        : ["type": "error", "code": "recognizer", "message": error.localizedDescription])
    }
  }
}

emit(["type": "ready", "onDevice": onDevice])

// 3. Pump stdin into the request until Nimbus closes it.
DispatchQueue.global(qos: .userInitiated).async {
  let input = FileHandle.standardInput
  var carry = Data()
  while true {
    let chunk = input.availableData
    if chunk.isEmpty { break }
    carry.append(chunk)
    let usable = carry.count - (carry.count % 2)
    if usable == 0 { continue }
    let frames = usable / 2
    if let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(frames)),
       let out = buffer.floatChannelData?[0] {
      buffer.frameLength = AVAudioFrameCount(frames)
      carry.withUnsafeBytes { (raw: UnsafeRawBufferPointer) in
        for i in 0..<frames {
          let lo = UInt16(raw[i * 2])
          let hi = UInt16(raw[i * 2 + 1])
          out[i] = Float(Int16(bitPattern: lo | (hi << 8))) / 32768.0
        }
      }
      request.append(buffer)
    }
    carry.removeFirst(usable)
  }
  request.endAudio()
  // The final result normally lands well under a second after the audio ends.
  DispatchQueue.global().asyncAfter(deadline: .now() + 8) {
    stateLock.lock()
    let text = lastText
    stateLock.unlock()
    task.cancel()
    finish(["type": "final", "text": text])
  }
}

done.wait()
exit(0)
