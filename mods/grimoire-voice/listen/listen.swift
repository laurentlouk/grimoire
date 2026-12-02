// voice-listen: grimoire-voice's ears, hands-free input for a Claude Code session.
//
// Listens on the microphone with the Mac's own speech recognition, on this Mac only (spec D9: a
// locale the Mac cannot recognize itself is refused, never sent to Apple's servers), and, once
// you stop talking for `--pause` seconds (words, never sound), prints what you said as a JSON
// line on stdout: {"type":"utterance","text":"..."}. A sentence left open, its last word a
// conjunction, a preposition, an article or a particle ("like", "as in", "because", "the"), waits
// `--open-pause` seconds instead (spec D6). The plugin reads those lines through a relay
// (hooks/voice.ts, RELAY) and submits each one as your own words.
//
// It also plays Claude's voice (spec D5), so that Apple's voice processing, on for the engine that
// captures, removes the voice's echo from the microphone: it only removes what that same engine
// plays. The mod writes each reply into state/play/<reply>/, a folder whose name sorts newest last:
// `text` (the words said), the sentences as audio files, played in name order as they appear (each
// written under a dot name, then renamed), and `end` once every one is written; `taken` when the
// mod plays it itself instead (this listener ended first). While the voice plays it still listens:
// what lines up with the reply's words is their echo, and words of your own, or a stop word, cut
// the voice at once and empty the queue (talk-over). It says so on stdout, naming the reply:
// {"type":"speaking","on":true,"reply":"…"} when the voice starts, "on":false when it stopped (read
// to its end, or its reply removed), with "cut":true when it was talked over or stopped from the
// menu. A menu-bar
// icon shows what it is doing and holds the emergency Stop (voice off, listening paused) and
// Pause/Resume. Headphones in or out restart the engine; another app's voice-processing capture
// taking the microphone (a call) pauses listening until it lets go, and the listener says so.
//
// It runs as VoiceListen.app, launched with `open` (listen/build.sh), so macOS asks for the
// microphone and speech recognition in its own name. stdout reaches the caller through a named
// pipe, `--owner` ends it when any process it names ends, and SIGTERM cancels it. The last line
// it prints is always {"type":"end","code":N}: 0 sent, 3 Stop or Pause in the menu, 4 permission
// or recognizer failure (an unsupported locale included), 5 cancelled.
//
//   voice-listen [--pause 2.5] [--open-pause 5] [--locale en-US] [--state DIR] [--owner PID]… [--pidfile PATH]
//   voice-listen --once ...          one answer, then exit (the plugin starts one per reply)
//   voice-listen --status            print permissions and recognizer state, no prompt
//   voice-listen --selftest          check the pure rules (the open sentence, the word splitter)
//                                    on tables, no permission; exit 0 when every case passes
//   voice-listen --fake "text" ...   emit these utterances and exit (tests, no microphone)
//   voice-listen --file AUDIO ...    feed a recording instead of the microphone, at its own pace
//                                    (tests the recognition and the pause, without a voice); the
//                                    voice is rendered offline into state/played.wav, never heard;
//                                    --restart-at SECONDS replaces the recognition request then, as
//                                    headphones in or out replace it
//
// Its log is its standard error (the caller's `open --stderr`, state/listen.log): it holds what
// you said, stays on the Mac, and starts over past about 1 MB, as state/levels.log does.
//
// While it runs it writes state/live.json ten times a second for the band:
// {"t": ms, "mode": "starting|listening|hearing|speaking|paused|held|error|off", "level": 0…1, "heard": "…"}
// ("held": another app holds the microphone). state/levels.log records the microphone's level each
// tick while the voice plays.

import AppKit
import AVFoundation
import Darwin
import NaturalLanguage
import Speech

struct Options {
    var pause = 2.5
    var openPause = 5.0
    var locale = "en-US"
    var stateDir = NSString(string: "~/.claude/grimoire-voice/state").expandingTildeInPath
    var fake: [String] = []
    var status = false
    var selftest = false
    var once = false
    // Every process it follows: the plugin's relay (whatever lets go of the relay ends the
    // listener) and Claude Code itself (a crashed session never leaves the microphone on).
    var owners: [pid_t] = []
    var pidfile: String?
    var file: String?
    // --file only: the seconds into the recording at which the recognition request is replaced, as a
    // change of device replaces it (restartRequest), for the tests.
    var restartAt: Double?
}

func parseOptions() -> Options {
    var o = Options()
    var args = Array(CommandLine.arguments.dropFirst())
    func next() -> String? { args.isEmpty ? nil : args.removeFirst() }
    while let a = next() {
        switch a {
        case "--pause": if let v = next(), let d = Double(v), d > 0 { o.pause = d }
        case "--open-pause": if let v = next(), let d = Double(v), d > 0 { o.openPause = d }
        case "--locale": if let v = next() { o.locale = v }
        case "--state": if let v = next() { o.stateDir = v }
        case "--fake": if let v = next() { o.fake.append(v) }
        case "--status": o.status = true
        case "--selftest": o.selftest = true
        case "--once": o.once = true
        case "--owner": if let v = next(), let p = Int32(v), p > 0 { o.owners.append(p) }
        case "--pidfile": if let v = next() { o.pidfile = v }
        case "--file": if let v = next() { o.file = v }
        case "--restart-at": if let v = next(), let d = Double(v), d > 0 { o.restartAt = d }
        default: break
        }
    }
    // An open sentence never waits less than a closed one.
    o.openPause = max(o.openPause, o.pause)
    return o
}

func emit(_ obj: [String: Any]) {
    guard let data = try? JSONSerialization.data(withJSONObject: obj) else { return }
    FileHandle.standardOutput.write(data + Data("\n".utf8))
}

// Every way out says how it ended: 0 sent, 3 Stop or Pause, 4 failure, 5 cancelled. A reader that
// sees no "end" knows the listener died (a crash), not that you said nothing.
var liveFile: String?
func writeLive(_ obj: [String: Any]) {
    guard let liveFile, let data = try? JSONSerialization.data(withJSONObject: obj) else { return }
    try? data.write(to: URL(fileURLWithPath: liveFile), options: .atomic)
}

// The voice rendered offline (--file), closed on the way out so its WAV header holds its length.
var renderOut: AVAudioFile?

func finish(_ code: Int32) -> Never {
    renderOut = nil
    writeLive(["t": Int(Date().timeIntervalSince1970 * 1000), "mode": "off", "level": 0, "heard": ""])
    emit(["type": "end", "code": Int(code)])
    exit(code)
}

func log(_ s: String) {
    FileHandle.standardError.write(Data("voice-listen: \(s)\n".utf8))
}

// The log is standard error, a file every run appends to (state/listen.log): past about 1 MB it
// starts over. It holds what was said, so it is kept small, and only on this Mac.
let logCap: off_t = 1_000_000
func capLog() {
    var st = stat()
    guard fstat(STDERR_FILENO, &st) == 0, (st.st_mode & S_IFMT) == S_IFREG, st.st_size > logCap else { return }
    _ = ftruncate(STDERR_FILENO, 0)
    _ = lseek(STDERR_FILENO, 0, SEEK_SET)
}

// The voice's format on the player: Kokoro's, one channel at 24 kHz. Each sentence file is
// converted to it, whatever it was written in (Kokoro's WAV, the Mac voice's AIFF).
let playFormat = AVAudioFormat(standardFormatWithSampleRate: 24000, channels: 1)!
// The offline render's format (--file): what the tests' recordings are, one channel at 16 kHz.
let renderFormat = AVAudioFormat(standardFormatWithSampleRate: 16000, channels: 1)!
// How long the voice waits for the next sentence before it counts as over when no `end` came
// (a writer that died): longer than Kokoro takes to make a sentence while the one before plays.
let waitForMore = 4.0
// A sentence file, as the voice's writers name them: never a dot name (one still being written).
func isSentence(_ name: String) -> Bool {
    !name.hasPrefix(".") && ["wav", "aiff", "aif", "caf"].contains((name as NSString).pathExtension.lowercased())
}

// One sentence file, read whole and converted to the player's format; nil when it cannot be read.
func loadSentence(_ path: String) -> AVAudioPCMBuffer? {
    guard let file = try? AVAudioFile(forReading: URL(fileURLWithPath: path)), file.length > 0,
          let raw = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: AVAudioFrameCount(file.length)),
          (try? file.read(into: raw)) != nil else { return nil }
    if raw.format == playFormat { return raw }
    guard let converter = AVAudioConverter(from: raw.format, to: playFormat),
          let out = AVAudioPCMBuffer(pcmFormat: playFormat, frameCapacity: AVAudioFrameCount(Double(raw.frameLength) * playFormat.sampleRate / raw.format.sampleRate) + 4096) else { return nil }
    var isGiven = false
    var error: NSError?
    converter.convert(to: out, error: &error) { _, status in
        if isGiven { status.pointee = .endOfStream; return nil }
        isGiven = true
        status.pointee = .haveData
        return raw
    }
    return error == nil && out.frameLength > 0 ? out : nil
}

// Channel 0 of a buffer, alone: with voice processing on, the microphone may come with several
// channels, and the recognizer is handed one.
func firstChannel(_ buffer: AVAudioPCMBuffer) -> AVAudioPCMBuffer {
    guard buffer.format.channelCount > 1, let from = buffer.floatChannelData?[0],
          let format = AVAudioFormat(standardFormatWithSampleRate: buffer.format.sampleRate, channels: 1),
          let mono = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: buffer.frameLength),
          let to = mono.floatChannelData?[0] else { return buffer }
    to.update(from: from, count: Int(buffer.frameLength))
    mono.frameLength = buffer.frameLength
    return mono
}

let fillers: Set<String> = ["um", "uh", "hmm", "mm", "mhm", "ah", "er", "erm", "euh", "oh"]
// The words of a transcript, without punctuation, case or fillers: what the pause rule counts.
func words(_ text: String) -> [String] {
    spokenWords(Substring(text)).filter { !fillers.contains($0) }
}
func isFiller(_ text: String) -> Bool { words(text).isEmpty }
// Spoken words for matching: lowercase, split at anything but letters, digits and apostrophes
// ("ready-built" is two words, as the recognizer writes it), fillers kept.
func spokenWords(_ text: Substring) -> [String] {
    text.lowercased().replacingOccurrences(of: "’", with: "'").split { !($0.isLetter || $0.isNumber || $0 == "'") }.map(String.init)
}
// Words that cut the Mac off on their own.
let stopWords: Set<String> = ["stop", "wait", "hold", "pause"]
// The same spoken word, as a recognizer hears an echo: equal, a word still being said ("show" of
// "shows"), or one or two letters off ("cranky" for "clunky").
func same(_ heard: String, _ said: String) -> Bool {
    if heard == said { return true }
    if heard.count >= 3, said.hasPrefix(heard) { return true }
    guard heard.count >= 4, said.count >= 4 else { return false }
    return distance(Array(heard), Array(said)) <= (max(heard.count, said.count) >= 6 ? 2 : 1)
}
func distance(_ a: [Character], _ b: [Character]) -> Int {
    var row = Array(0...b.count)
    for i in 1...a.count {
        var prev = row[0]
        row[0] = i
        for j in 1...b.count {
            let cur = row[j]
            row[j] = min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] == b[j - 1] ? 0 : 1))
            prev = cur
        }
    }
    return row[b.count]
}

// Whether the recognizer started its transcript over (a new segment after a pause) rather than
// revising the one it had. Both come shorter than before. A revision keeps most of its words in
// order: in the silence after an answer, "I think we should start…" comes back as "Think we
// should start…", and taking that for a new segment would send the answer twice. A new segment
// is new words, or far fewer of them.
func startsOver(_ old: [String], _ new: [String]) -> Bool {
    guard new.count < old.count else { return false }
    return old.count - new.count > old.count / 2 || 2 * kept(new, old) < new.count
}
// How many of `a`'s words come back in `b`, in order, allowing the recognizer's slips.
func kept(_ a: [String], _ b: [String]) -> Int {
    guard !b.isEmpty else { return 0 }
    var row = [Int](repeating: 0, count: b.count + 1)
    for w in a {
        var prev = 0
        for j in 1...b.count {
            let cur = row[j]
            row[j] = same(w, b[j - 1]) || same(b[j - 1], w) ? prev + 1 : max(row[j], row[j - 1])
            prev = cur
        }
    }
    return row[b.count]
}

// A sentence left open (spec D6): its last word, fillers left out, is one Apple's on-device
// language tagger reads as a conjunction, a preposition, an article (a determiner, to the tagger)
// or a particle: "because", "as in", "the", "to". The tagger reads the whole transcript, so a word
// is classed in its sentence. "like" is open too, whatever the tagger says: at the end of a
// sentence it reads it as an interjection, as it reads "thanks", "yeah" and "great", which close
// one. Returns the word that leaves it open, or nil.
let openClasses: Set<NLTag> = [.conjunction, .preposition, .determiner, .particle]
let openWords: Set<String> = ["like"]
func openEnding(_ text: String) -> String? {
    let tagger = NLTagger(tagSchemes: [.lexicalClass])
    tagger.string = text
    var last: (word: String, tag: NLTag?)?
    tagger.enumerateTags(in: text.startIndex..<text.endIndex, unit: .word, scheme: .lexicalClass, options: [.omitWhitespace, .omitPunctuation, .joinContractions]) { tag, range in
        let word = spokenWords(text[range]).joined(separator: " ")
        if !word.isEmpty, !fillers.contains(word) { last = (word, tag) }
        return true
    }
    guard let last else { return nil }
    if openWords.contains(last.word) { return last.word }
    if let tag = last.tag, openClasses.contains(tag) { return last.word }
    return nil
}

// The pure rules, on tables (--selftest): what needs no microphone, no recognizer and no
// permission. Prints one JSON line per case that fails, then the counts; exits 0 when all pass.
func selftest() -> Never {
    var passed = 0
    var failed = 0
    func check(_ name: String, _ input: String, _ got: Any, _ want: Any, _ ok: Bool) {
        if ok { passed += 1; return }
        failed += 1
        emit(["type": "selftest", "case": name, "input": input, "got": "\(got)", "want": "\(want)"])
    }
    // The open sentence: the ending, and whether it waits the long pause.
    let endings: [(String, String?)] = [
        ("I think we should start with the first slice, because it is like", "like"),
        ("It should be, like, um", "like"),
        ("We could do it as in", "in"),
        ("Start with the first one because", "because"),
        ("Let's take the", "the"),
        ("It is a bit like a", "a"),
        ("The first slice and", "and"),
        ("The first or", "or"),
        ("I'm going to", "to"),
        ("Go with the first one if", "if"),
        ("Then we can add the listener and test it on the speakers.", nil),
        ("Start with the first slice", nil),
        ("That sounds good", nil),
        ("Yeah", nil),
        ("Thanks", nil),
        ("Great", nil),
        ("Let's go with Emma", nil),
        ("It is the smallest one.", nil),
        ("Wait for it", nil),
        ("Um", nil),
        ("", nil),
    ]
    for (text, want) in endings {
        let got = openEnding(text)
        check("open sentence", text, got ?? "closed", want ?? "closed", got == want)
    }
    // The word splitter: lower case, split at anything but letters, digits and apostrophes, curly
    // apostrophes made straight; then fillers left out for the pause.
    let splits: [(String, [String], [String])] = [
        ("Ready-built, isn't it?", ["ready", "built", "isn't", "it"], ["ready", "built", "isn't", "it"]),
        ("Don\u{2019}t stop.", ["don't", "stop"], ["don't", "stop"]),
        ("Um, I think so. Uh", ["um", "i", "think", "so", "uh"], ["i", "think", "so"]),
        ("3 options, 2nd one", ["3", "options", "2nd", "one"], ["3", "options", "2nd", "one"]),
        ("Hmm... mhm!", ["hmm", "mhm"], []),
        ("  ", [], []),
    ]
    for (text, all, counted) in splits {
        let got = spokenWords(Substring(text))
        check("spoken words", text, got, all, got == all)
        let kept = words(text)
        check("words", text, kept, counted, kept == counted)
        check("filler", text, isFiller(text), counted.isEmpty, isFiller(text) == counted.isEmpty)
    }
    emit(["type": "selftest", "passed": passed, "failed": failed])
    exit(failed == 0 ? 0 : 1)
}

final class Listener: NSObject, NSApplicationDelegate {
    let o: Options
    let recognizer: SFSpeechRecognizer?
    let engine = AVAudioEngine()
    let player = AVAudioPlayerNode()
    let startedAt = Date()

    // Shared with the audio thread.
    private let lock = NSLock()
    private var _request: SFSpeechAudioBufferRecognitionRequest?
    private var _muted = true
    private var _level: Float = 0 // loudest since the last tick, 0…1
    private var _silentSince: Date? // the microphone has given nothing but zeros since then
    var level: Float = 0
    var peakSinceLog: Float = 0
    var lastLevelLog = Date()
    var lastErrorLog = ""
    var finalizing = false

    var task: SFSpeechRecognitionTask?
    var generation = 0
    var heard = ""    // this answer so far: committed, then segment
    var committed = "" // earlier segments, when the recognizer started its transcript over
    var segment = ""   // the recognizer's current transcript
    var full = ""      // committed and segment: everything this request heard, echo included
    var spoken: [String] = [] // the words the voice is reading (its reply's `text`), for its echo
    var spokenText = ""       // the text they come from
    var bargedIn = false      // you talked over the Mac and its voice was cut
    var echoHeard = false     // the microphone has heard the Mac's voice (no headphones)
    var lastChange = Date()
    var paused = false
    var speaking = false
    var running = false
    // Why listening is held: another app holds the microphone, or it could not restart.
    var held: String?
    var lastStart = Date.distantPast

    // The voice (spec D5): the reply folder it plays, its files on the player and those played, the
    // replies cut (never played again, whatever is still written into them), and whether it is on.
    var playDir: String { o.stateDir + "/play" }
    var isPlayerReady = false
    var reply: String?
    var queued: Set<String> = []
    var played: Set<String> = []
    var cutReplies: Set<String> = []
    var isVoiceOn = false
    var voiceText = ""
    var lastSentence = Date()
    var playing = 0 // bumped at each stop, so a stopped buffer's callback does nothing
    // --file: the voice rendered offline at the recording's pace, never heard
    var renderBuffer: AVAudioPCMBuffer?
    var rendered: AVAudioFramePosition = 0
    var renderSince = Date()
    var lastSent = ""
    var problem: String?

    var statusItem: NSStatusItem!
    var stateLine: NSMenuItem!
    var heardLine: NSMenuItem!
    var pauseItem: NSMenuItem!

    init(_ o: Options) {
        self.o = o
        recognizer = SFSpeechRecognizer(locale: Locale(identifier: o.locale))
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        buildMenu()
        watchOwner()
        authorize()
    }

    // MARK: permissions

    // On this Mac only (spec D9), checked before anything is asked: a locale the Mac cannot
    // recognize itself is refused, so no permission is requested for a listener that cannot run.
    func authorize() {
        guard let recognizer else {
            return fail("Speech recognition does not know the locale \(o.locale). Listening stays off.")
        }
        guard recognizer.supportsOnDeviceRecognition else {
            return fail("Speech recognition for \(o.locale) cannot run on this Mac itself, and your voice never leaves your Mac, so listening stays off.")
        }
        SFSpeechRecognizer.requestAuthorization { status in
            DispatchQueue.main.async {
                guard status == .authorized else {
                    return self.fail("Speech recognition is not allowed for \(appName). Allow it in System Settings, Privacy & Security, Speech Recognition, then turn listening on again.")
                }
                if let file = self.o.file { return self.startFile(file) }
                AVCaptureDevice.requestAccess(for: .audio) { granted in
                    DispatchQueue.main.async {
                        guard granted else {
                            return self.fail("The microphone is not allowed for \(appName). Allow it in System Settings, Privacy & Security, Microphone, then turn listening on again.")
                        }
                        self.startAudio()
                    }
                }
            }
        }
    }

    func fail(_ message: String) {
        problem = message
        log(message)
        emit(["type": "error", "message": message])
        if o.once { finish(4) }
        refresh()
    }

    // MARK: audio

    // The microphone through voice processing, which removes from it what this engine plays (the
    // voice) and turns other apps' audio down as little as it can (macOS 14), and the voice's player
    // on the same engine.
    func startAudio() {
        guard let recognizer, recognizer.isAvailable else {
            return fail("Speech recognition for \(o.locale) is not available on this Mac right now.")
        }
        let input = engine.inputNode
        do { try input.setVoiceProcessingEnabled(true) } catch {
            log("voice processing could not be turned on (\(error.localizedDescription)): the voice plays, but its echo stays in the microphone")
        }
        if #available(macOS 14.0, *) {
            input.voiceProcessingOtherAudioDuckingConfiguration = AVAudioVoiceProcessingOtherAudioDuckingConfiguration(enableAdvancedDucking: false, duckingLevel: .min)
        }
        engine.attach(player)
        engine.connect(player, to: engine.mainMixerNode, format: playFormat)
        NotificationCenter.default.addObserver(forName: .AVAudioEngineConfigurationChange, object: engine, queue: .main) { [weak self] _ in
            self?.restartAudio("the audio configuration changed (headphones in or out?)")
        }
        do { try startEngine() } catch {
            return fail("The microphone could not start: \(error.localizedDescription)")
        }
        running = true
        isPlayerReady = true
        log("listening (\(o.locale), on this Mac, pause \(o.pause)s, \(o.openPause)s left open)")
        emit(["type": "ready", "onDevice": true, "locale": o.locale])
        newRequest()
        Timer.scheduledTimer(withTimeInterval: 0.1, repeats: true) { [weak self] _ in self?.tick() }
    }

    // The engine started, or started again, with the microphone in the format it has now.
    func startEngine() throws {
        lastStart = Date()
        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        log("microphone: \(format.sampleRate) Hz, \(format.channelCount) channel(s), voice processing \(input.isVoiceProcessingEnabled ? "on" : "off")")
        guard format.sampleRate > 0, format.channelCount > 0 else {
            throw NSError(domain: "voice-listen", code: 1, userInfo: [NSLocalizedDescriptionKey: "no microphone"])
        }
        input.installTap(onBus: 0, bufferSize: 1024, format: format) { [weak self] buffer, _ in
            self?.feed(buffer)
        }
        engine.prepare()
        do { try engine.start() } catch {
            input.removeTap(onBus: 0)
            throw error
        }
    }

    // Headphones in or out (or another device): the engine stopped, and it starts again on the
    // devices there are now. What the player had scheduled went with it, so the sentence it was
    // playing plays again from its start, then the rest. If it cannot start, listening is held,
    // and tried again every 2 seconds (tick); the voice waits for it (pumpQueue).
    func restartAudio(_ why: String) {
        guard running, o.file == nil, Date().timeIntervalSince(lastStart) > 1 else { return }
        log("\(why): the audio engine starts again")
        playing += 1
        player.stop()
        queued = []
        engine.stop()
        engine.inputNode.removeTap(onBus: 0)
        do {
            try startEngine()
            engineStartedAgain()
        } catch {
            hold("the microphone could not start again (\(error.localizedDescription))")
        }
    }

    // The engine runs again, perhaps on another microphone in another format: a recognition
    // request is fed one format from its start to its end, so a fresh one takes over (restartRequest).
    func engineStartedAgain() {
        restartRequest("the microphone started again")
        if held?.hasPrefix("the microphone could not") == true { release() }
    }

    // A fresh recognition request in place of the running one, keeping what you have said so far:
    // its words are kept as an earlier segment (as when the recognizer starts over), and the answer
    // heard, the pause under way and a talk-over stand. The words the old request was still working
    // on, the last half second or so, are lost with it: left to finish beside the fresh one, it wrote
    // none of them in the tests, and a change of device cuts the sound at that moment anyway.
    func restartRequest(_ why: String) {
        let kept = [committed, segment].filter { !$0.isEmpty }.joined(separator: " ")
        let (wasHeard, wasChange, wasBargedIn) = (heard, lastChange, bargedIn)
        newRequest()
        committed = kept
        full = kept
        heard = wasHeard
        lastChange = wasChange
        bargedIn = wasBargedIn
        log("\(why): a fresh recognition request\(kept.isEmpty ? "" : ", keeping: \(kept)")")
        refresh()
    }

    // Listening held, and why: the menu and the band say so, and nothing is sent until it is over.
    // The microphone stays on the recognizer, so a hold taken for a quiet room loses no word when
    // you speak. The voice plays on.
    func hold(_ why: String) {
        guard held == nil else { return }
        held = why
        log("listening is held: \(why)")
        refresh()
    }

    func release() {
        guard let why = held else { return }
        held = nil
        log("listening again (\(why) is over)")
        refresh()
    }

    // Every buffer of sound, from the microphone or a test recording: measure it, then hand it to
    // the recognizer, its first channel alone, unless you paused. A microphone that gives nothing but
    // zeros is one another app's voice processing has taken (watchMicrophone).
    func feed(_ buffer: AVAudioPCMBuffer) {
        var peak: Float = 0
        var isZero = true
        if let samples = buffer.floatChannelData?[0] {
            var sum: Float = 0
            for i in 0..<Int(buffer.frameLength) {
                sum += samples[i] * samples[i]
                if samples[i] != 0 { isZero = false }
            }
            let rms = (sum / Float(max(buffer.frameLength, 1))).squareRoot()
            let db = 20 * log10(max(rms, 0.000_001))
            peak = min(max((db + 55) / 50, 0), 1) // -55 dB silent … -5 dB loud
        }
        lock.lock()
        _level = max(_level, peak)
        if !isZero { _silentSince = nil } else if _silentSince == nil { _silentSince = Date() }
        let muted = _muted
        let request = _request
        lock.unlock()
        if !muted { request?.append(firstChannel(buffer)) }
    }

    func silentSince() -> Date? {
        lock.lock(); defer { lock.unlock() }
        return _silentSince
    }

    func takeLevel() -> Float {
        lock.lock(); defer { lock.unlock() }
        let l = _level
        _level = 0
        return l
    }

    // A recording instead of the microphone, fed at its own pace (the --file test). The voice plays
    // on an engine rendering offline, at the same pace, into state/played.wav: never heard, so a test
    // on a shared Mac makes no sound, and what the voice would have played can be checked.
    func startFile(_ path: String) {
        guard let file = try? AVAudioFile(forReading: URL(fileURLWithPath: path)) else {
            return fail("Could not read the recording \(path).")
        }
        do {
            try engine.enableManualRenderingMode(.offline, format: renderFormat, maximumFrameCount: 4096)
            engine.attach(player)
            engine.connect(player, to: engine.mainMixerNode, format: playFormat)
            try engine.start()
            renderBuffer = AVAudioPCMBuffer(pcmFormat: engine.manualRenderingFormat, frameCapacity: 4096)
            let settings: [String: Any] = [AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: renderFormat.sampleRate, AVNumberOfChannelsKey: 1, AVLinearPCMBitDepthKey: 16, AVLinearPCMIsFloatKey: false, AVLinearPCMIsBigEndianKey: false]
            renderOut = try AVAudioFile(forWriting: URL(fileURLWithPath: o.stateDir + "/played.wav"), settings: settings, commonFormat: .pcmFormatFloat32, interleaved: false)
            renderSince = Date()
            isPlayerReady = true
        } catch {
            return fail("The voice's offline player could not start: \(error.localizedDescription)")
        }
        running = true
        log("feeding \(path) (\(file.processingFormat.sampleRate) Hz)")
        newRequest()
        Timer.scheduledTimer(withTimeInterval: 0.1, repeats: true) { [weak self] _ in self?.tick() }
        if let at = o.restartAt {
            DispatchQueue.main.asyncAfter(deadline: .now() + at) { [weak self] in self?.restartRequest("a restart, at \(at) s (--restart-at)") }
        }
        DispatchQueue.global().async { [weak self] in
            let format = file.processingFormat
            while let self, let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 4096) {
                guard (try? file.read(into: buffer)) != nil, buffer.frameLength > 0 else { break }
                self.feed(buffer)
                Thread.sleep(forTimeInterval: Double(buffer.frameLength) / format.sampleRate)
            }
            log("recording fed")
        }
    }

    func setMuted(_ muted: Bool) {
        lock.lock(); _muted = muted; lock.unlock()
    }

    // A fresh recognition request: after each answer, after the Mac stops talking, after an error.
    func newRequest() {
        guard let recognizer else { return }
        generation += 1
        let gen = generation
        task?.cancel()
        lock.lock(); _request?.endAudio(); lock.unlock()

        let request = SFSpeechAudioBufferRecognitionRequest()
        request.shouldReportPartialResults = true
        request.requiresOnDeviceRecognition = true // always: authorize() refused a Mac that can't
        request.addsPunctuation = true
        lock.lock(); _request = request; lock.unlock()
        clearHeard()
        finalizing = false

        task = recognizer.recognitionTask(with: request) { [weak self] result, error in
            DispatchQueue.main.async {
                guard let self, gen == self.generation else { return }
                if let result {
                    self.take(result.bestTranscription.formattedString, isFinal: result.isFinal)
                }
                let ended = error != nil || (result?.isFinal ?? false)
                if let error, "\(error)" != self.lastErrorLog {
                    self.lastErrorLog = "\(error)"
                    log("recognizer: \(error.localizedDescription) [\((error as NSError).domain) \((error as NSError).code)]")
                }
                if ended {
                    // The recognizer closed this request (a long silence, its time limit, an error):
                    // keep what it heard and listen again, a little later after an error.
                    self.sendHeard()
                    let delay = error == nil ? 0 : 0.5
                    DispatchQueue.main.asyncAfter(deadline: .now() + delay) {
                        if gen == self.generation { self.newRequest() }
                    }
                }
            }
        }
    }

    // A new transcript from the recognizer. Three rules keep an answer from being lost or held open:
    // - an empty result, or a final one with fewer words, never replaces words already heard;
    // - a transcript that starts over (a new segment after a pause, startsOver) is added to what
    //   came before, and one the recognizer only revised replaces it;
    // - only new or different words restart the pause: punctuation, fillers and noise that
    //   brings no words never do, however loud.
    func take(_ text: String, isFinal: Bool) {
        let new = words(text)
        guard !new.isEmpty else { return }
        let old = words(segment)
        if isFinal && new.count < old.count { return }
        if startsOver(old, new) {
            committed = [committed, segment].filter { !$0.isEmpty }.joined(separator: " ")
            log("the recognizer started over; kept: \(committed)")
        }
        segment = text
        heardAgain()
    }

    // What the transcript, earlier segments and this one, now says: your words, the voice's echo
    // left out, and whether you talked over it.
    func heardAgain() {
        full = [committed, segment].filter { !$0.isEmpty }.joined(separator: " ")
        // While the Mac talks, the microphone hears it too: what matches its words is its echo.
        let yours = spoken.isEmpty ? full : withoutEcho(full, atTail: speaking && !bargedIn)
        if !spoken.isEmpty, spokenWords(Substring(full)).count - spokenWords(Substring(yours)).count >= 3 {
            echoHeard = true
        }
        if speaking && !bargedIn && isTalkingOver(yours) { bargeIn(yours) }
        let next = speaking && !bargedIn ? "" : yours
        log("hearing: \(full)\(spoken.isEmpty ? "" : " (yours: \(yours))")")
        guard next != heard else { return }
        if words(next) != words(heard) { lastChange = Date() }
        heard = next
        refresh()
    }

    // What was heard goes; what the voice says stays while it plays, since a new request (the
    // recognizer closed one, "No speech detected" included) still hears its echo.
    func clearHeard() {
        heard = ""
        committed = ""
        segment = ""
        full = ""
        bargedIn = false
        guard !speaking else { return }
        spoken = []
        spokenText = ""
        echoHeard = false
    }

    // The transcript less its leading echo of the Mac's words: the longest start of the transcript
    // that lines up with a stretch of what the Mac says, allowing for the recognizer's slips. A
    // misheard or added word costs 1, a dropped word 0.5. The echo holds at least three words,
    // ends on a word that matches, never has two slipped words in a row, and averages under one
    // slip in three words. With `atTail`, a shorter start that matches exactly counts too (the
    // echo of words still being said).
    func withoutEcho(_ text: String, atTail: Bool) -> String {
        let tokens = text.split(whereSeparator: \.isWhitespace)
        var t: [String] = []
        var owner: [Int] = [] // the token each word comes from ("plug-in" gives two words)
        for (k, token) in tokens.enumerated() {
            for w in spokenWords(token) { t.append(w); owner.append(k) }
        }
        let s = spoken
        guard !t.isEmpty, !s.isEmpty else { return tokens.joined(separator: " ") }
        let inf = Double.greatestFiniteMagnitude / 4
        // clean[j], slipped[j]: the cheapest alignment of the words so far that ends just before
        // s[j], its last transcript word matched (clean) or slipped. Starting anywhere in s is free.
        var clean = [Double](repeating: 0, count: s.count + 1)
        var slipped = [Double](repeating: inf, count: s.count + 1)
        var cut = 0
        for i in 1...t.count {
            var c = [Double](repeating: inf, count: s.count + 1)
            var sl = [Double](repeating: inf, count: s.count + 1)
            sl[0] = clean[0] + 1
            var endsOnMatch = inf
            for j in 1...s.count {
                let before = min(clean[j - 1], slipped[j - 1])
                if same(t[i - 1], s[j - 1]) {
                    c[j] = before
                    endsOnMatch = min(endsOnMatch, before)
                } else {
                    sl[j] = clean[j - 1] + 1 // misheard
                }
                sl[j] = min(sl[j], clean[j] + 1) // added
                c[j] = min(c[j], c[j - 1] + 0.5) // dropped
                sl[j] = min(sl[j], sl[j - 1] + 0.5)
            }
            if i >= 3 ? endsOnMatch <= Double(i) / 3 + 0.5 : (atTail && i == t.count && endsOnMatch == 0) {
                cut = i
            }
            clean = c
            slipped = sl
        }
        return tokens.dropFirst(cut == 0 ? 0 : owner[cut - 1] + 1).joined(separator: " ")
    }

    // You are talking over the Mac: words of yours it is not saying, or a stop word (stop, wait,
    // hold, pause). Two words do while the microphone has not heard the Mac (headphones); once its
    // echo is in the microphone, three, since a misheard echo can pass for one or two words.
    func isTalkingOver(_ yours: String) -> Bool {
        let all = spokenWords(Substring(yours)).filter { !fillers.contains($0) }
        let own = all.filter { w in !spoken.contains { same(w, $0) } }
        // With no echo in the microphone (headphones), a stop word is yours even when the Mac's
        // reply says it too ("two words stop me").
        let stops = echoHeard ? own : all
        return own.count >= (echoHeard ? 3 : 2) || stops.contains { stopWords.contains($0) }
    }

    func bargeIn(_ yours: String) {
        bargedIn = true
        log("you talked over the Mac (\"\(yours)\"): its voice stops, and what you say is your answer")
        stopVoice(cut: true, why: "talked over")
    }

    // MARK: the voice (spec D5)

    // The newest reply in state/play/, by name, unless it was cut, the mod plays it itself (`taken`:
    // this listener ended, or is ending, before it was read to its end), or it was written well before
    // this listener started (an earlier one's, left by a crash: the mod names a reply by its clock).
    func newestReply() -> String? {
        let fm = FileManager.default
        var isDir: ObjCBool = false
        let names = ((try? fm.contentsOfDirectory(atPath: playDir)) ?? []).filter {
            !$0.hasPrefix(".") && fm.fileExists(atPath: playDir + "/" + $0, isDirectory: &isDir) && isDir.boolValue
        }
        guard let newest = names.max(), !cutReplies.contains(newest),
              !fm.fileExists(atPath: playDir + "/" + newest + "/taken") else { return nil }
        if let ms = Double(newest.prefix(13)), ms / 1000 < startedAt.timeIntervalSince1970 - 30 { return nil }
        return newest
    }

    // The voice's queue, once a tick: the newest reply's sentence files not yet on the player go on
    // it, in name order, as they appear. A newer reply, or this one's folder removed (the mod cut
    // it), stops what plays. The voice is on from its first sentence until every one has played and
    // `end` is there, or nothing more came for `waitForMore` seconds. Nothing is scheduled while the
    // engine is stopped (it could not start again after a change of device): playing on a stopped
    // engine raises an exception that ends the listener. The voice waits for it to start again.
    func pumpQueue() {
        guard isPlayerReady, engine.isRunning else { return }
        let newest = newestReply()
        if newest != reply {
            if reply != nil { stopVoice(cut: false, why: newest == nil ? "its reply was removed, or the plugin plays it" : "a newer reply") }
            reply = newest
            queued = []
            played = []
            lastSentence = Date()
        }
        guard let reply else { return }
        let dir = playDir + "/" + reply
        let names = ((try? FileManager.default.contentsOfDirectory(atPath: dir)) ?? []).filter(isSentence).sorted()
        for name in names where !queued.contains(name) && !played.contains(name) {
            guard let buffer = loadSentence(dir + "/" + name) else {
                log("voice: \(name) could not be read, and is skipped")
                played.insert(name)
                continue
            }
            if !isVoiceOn {
                isVoiceOn = true
                voiceText = (try? String(contentsOfFile: dir + "/text", encoding: .utf8)) ?? ""
                log("voice: speaking (\(reply))")
                emit(["type": "speaking", "on": true, "reply": reply])
            }
            queued.insert(name)
            let gen = playing
            player.scheduleBuffer(buffer, completionCallbackType: .dataRendered) { [weak self] _ in
                DispatchQueue.main.async { self?.sentencePlayed(name, gen) }
            }
            if !player.isPlaying { player.play() }
            log("voice: playing \(name)")
        }
        guard isVoiceOn, queued.isEmpty else { return }
        if FileManager.default.fileExists(atPath: dir + "/end") {
            voiceEnded("the reply was read to its end")
        } else if Date().timeIntervalSince(lastSentence) >= waitForMore {
            voiceEnded("nothing more came for \(Int(waitForMore)) s")
        }
    }

    // A sentence played to its end: its file goes (what is left in the folder is what was not heard).
    func sentencePlayed(_ name: String, _ gen: Int) {
        guard gen == playing, let reply, queued.remove(name) != nil else { return }
        played.insert(name)
        lastSentence = Date()
        try? FileManager.default.removeItem(atPath: playDir + "/" + reply + "/" + name)
        log("voice: played \(name)")
    }

    func voiceEnded(_ why: String) {
        isVoiceOn = false
        log("voice: done, \(why)")
        emit(["type": "speaking", "on": false, "reply": reply ?? ""])
    }

    // The voice stops at once: the player, and what it had scheduled. A cut (talked over, Stop in the
    // menu) also empties the queue: the reply's folder goes, and nothing written into it after is
    // played. Said on stdout when the voice was on.
    func stopVoice(cut: Bool, why: String) {
        playing += 1
        player.stop()
        queued = []
        guard let reply else { return }
        if cut {
            cutReplies.insert(reply)
            let dir = playDir + "/" + reply
            let left = ((try? FileManager.default.contentsOfDirectory(atPath: dir)) ?? []).filter(isSentence).count
            try? FileManager.default.removeItem(atPath: dir)
            let at = renderBuffer == nil ? "" : String(format: " at %.2f s of the render", Double(rendered) / renderFormat.sampleRate)
            log("voice: cut\(at) (\(why)); \(left) sentence file(s) not played, removed with the queue")
        } else {
            log("voice: stopped (\(why))")
        }
        guard isVoiceOn else { return }
        isVoiceOn = false
        emit(cut ? ["type": "speaking", "on": false, "cut": true, "reply": reply] : ["type": "speaking", "on": false, "reply": reply])
    }

    // --file: the offline engine renders as much as the time since it started, into played.wav.
    func render() {
        guard let buffer = renderBuffer else { return }
        let due = AVAudioFramePosition(Date().timeIntervalSince(renderSince) * renderFormat.sampleRate)
        while rendered < due {
            let frames = AVAudioFrameCount(min(AVAudioFramePosition(buffer.frameCapacity), due - rendered))
            guard (try? engine.renderOffline(frames, to: buffer)) == .success else { break }
            try? renderOut?.write(from: buffer)
            rendered += AVAudioFramePosition(buffer.frameLength)
        }
    }

    // You paused: close the request so the recognizer settles its last words, and send its final
    // text (the result handler does, on isFinal). If no final text comes, send what it had.
    func finalizeAndSend() {
        finalizing = true
        let gen = generation
        lock.lock(); _request?.endAudio(); lock.unlock()
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { [weak self] in
            guard let self, gen == self.generation, self.finalizing else { return }
            self.sendHeard()
            self.newRequest()
        }
    }

    func sendHeard() {
        let text = heard.trimmingCharacters(in: .whitespacesAndNewlines)
        clearHeard()
        guard !text.isEmpty, !isFiller(text) else { return }
        lastSent = text
        log("sent: \(text)")
        emit(["type": "utterance", "text": text])
        if o.once { finish(0) }
        refresh()
    }

    func tick() {
        pumpQueue()
        render()
        watchMicrophone()
        let nowSpeaking = isVoiceOn
        if nowSpeaking != speaking {
            speaking = nowSpeaking
            if speaking {
                sendHeard() // you finished just as the Mac started: still send it
                newRequest() // a fresh transcript, so its echo lines up with what the Mac says
                levelLogLines = 0
            } else if !bargedIn {
                // The Mac finished on its own. The recognizer writes its last words late, and on
                // speakers misheard ("way" for "voice"): words over its end that would not have cut
                // it are taken for that echo, and listening starts clean. Words that would have (you
                // began your answer over its last words) are kept.
                let yours = spoken.isEmpty ? "" : withoutEcho(full, atTail: true)
                if words(yours).isEmpty || !isTalkingOver(yours) {
                    newRequest()
                } else {
                    heard = yours
                    lastChange = Date()
                    refresh()
                }
            }
        }
        // The words of the reply the voice plays now, for its echo (a newer reply replaces them).
        if speaking, spokenText != voiceText {
            spokenText = voiceText
            spoken = spokenWords(Substring(voiceText))
            echoHeard = false
        }
        setMuted(paused)
        if !paused, held == nil, !speaking, !finalizing, !heard.isEmpty, Date().timeIntervalSince(lastChange) >= pause(heard) {
            log("paused \(pauseFor.seconds)s\(pauseFor.open.map { ", left open on \"\($0)\"" } ?? "")")
            finalizeAndSend()
        }
        let l = takeLevel()
        level = max(l, level * 0.6) // falls back smoothly
        peakSinceLog = max(peakSinceLog, l)
        if speaking { logLevel(l) }
        if Date().timeIntervalSince(lastLevelLog) >= 3 {
            log("mic level, loudest in 3 s: \(Int(peakSinceLog * 100))%\(speaking ? " (the Mac is speaking)" : paused ? " (paused)" : "")")
            peakSinceLog = 0
            lastLevelLog = Date()
        }
        writeLive([
            "t": Int(Date().timeIntervalSince1970 * 1000),
            "mode": mode,
            "level": speaking || paused ? 0 : Double(level),
            "heard": heard,
        ])
        refresh()
    }

    // How long the answer heard so far waits once its words stop: --open-pause when it is left
    // open (openEnding), --pause otherwise. Worked out once per transcript, not ten times a second.
    var pauseFor: (text: String, seconds: Double, open: String?) = ("", 0, nil)
    func pause(_ text: String) -> Double {
        if pauseFor.text != text || pauseFor.seconds == 0 {
            let open = openEnding(text)
            pauseFor = (text, open == nil ? o.pause : o.openPause, open)
        }
        return pauseFor.seconds
    }

    // state/levels.log: one line per tick while the Mac speaks (level, echo heard, talked over), the
    // data a level-based talk-over would be tuned on. Kept under about 1 MB.
    var levelLogLines = 0
    func logLevel(_ l: Float) {
        let path = o.stateDir + "/levels.log"
        if levelLogLines == 0 {
            if let size = (try? FileManager.default.attributesOfItem(atPath: path))?[.size] as? Int, size > 1_000_000 {
                try? FileManager.default.removeItem(atPath: path)
            }
            appendLine(path, "# \(Date()) the Mac speaks: \(spoken.prefix(12).joined(separator: " "))…")
        }
        levelLogLines += 1
        appendLine(path, "\(String(format: "%.2f", l)) \(echoHeard ? "echo" : "-") \(bargedIn ? "cut" : "-") \(words(heard).count)")
    }
    func appendLine(_ path: String, _ line: String) {
        let data = Data((line + "\n").utf8)
        if let h = FileHandle(forWritingAtPath: path) { h.seekToEndOfFile(); h.write(data); h.closeFile() }
        else { try? data.write(to: URL(fileURLWithPath: path)) }
    }

    // Another app's voice processing taking the microphone (a call in FaceTime or Teams) leaves this
    // one nothing but zeros: after 2 seconds of them listening is held, and it listens again once
    // sound comes back, rather than fight for the microphone. A microphone that could not start
    // again is tried every 2 seconds.
    var lastRetry = Date()
    func watchMicrophone() {
        guard running, o.file == nil else { return }
        if held == nil, let since = silentSince(), Date().timeIntervalSince(since) >= 2 {
            hold("another app is using the microphone, a call perhaps")
        } else if held?.hasPrefix("another app") == true, silentSince() == nil {
            release()
        } else if held?.hasPrefix("the microphone could not") == true, Date().timeIntervalSince(lastRetry) >= 2 {
            lastRetry = Date()
            if (try? startEngine()) != nil { engineStartedAgain() }
        }
    }

    var mode: String {
        if problem != nil { return "error" }
        if !running { return "starting" }
        if paused { return "paused" }
        if held != nil { return "held" }
        if speaking { return "speaking" }
        return heard.isEmpty ? "listening" : "hearing"
    }

    // MARK: menu bar

    func buildMenu() {
        statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        let menu = NSMenu()
        stateLine = NSMenuItem(title: "Starting…", action: nil, keyEquivalent: "")
        heardLine = NSMenuItem(title: "", action: nil, keyEquivalent: "")
        let stop = NSMenuItem(title: "Stop: silence the voice and pause listening", action: #selector(stopAll), keyEquivalent: "s")
        pauseItem = NSMenuItem(title: "Pause listening", action: #selector(togglePause), keyEquivalent: "p")
        let quit = NSMenuItem(title: "Quit the listener", action: #selector(quit), keyEquivalent: "q")
        for item in [stop, pauseItem!, quit] { item.target = self }
        menu.items = [stateLine, heardLine, .separator(), stop, pauseItem, .separator(), quit]
        statusItem.menu = menu
        refresh()
    }

    func refresh() {
        let icon: String
        let state: String
        if problem != nil { icon = "🎙⚠️"; state = "Not listening: \(problem!)" }
        else if !running { icon = "🎙…"; state = "Starting…" }
        else if paused { icon = "⏸"; state = "Paused. Choose Resume listening to talk again." }
        else if let held { icon = "⏸"; state = "Not listening: \(held). It listens again once the microphone is free." }
        else if speaking { icon = "🔊"; state = "Claude is speaking. Listening resumes after." }
        else if !heard.isEmpty { icon = "🎙●"; state = "Hearing you…" }
        else { icon = "🎙"; state = "Listening" }
        if statusItem.button?.title != icon { statusItem.button?.title = icon }
        stateLine.title = state
        let last = heard.isEmpty ? lastSent : heard
        heardLine.title = last.isEmpty ? "Nothing sent yet" : "\(heard.isEmpty ? "Sent" : "Heard"): \(String(last.prefix(70)))"
        pauseItem.title = paused ? "Resume listening" : "Pause listening"
    }

    @objc func stopAll() {
        paused = true
        stopVoice(cut: true, why: "Stop in the menu")
        if o.once { finish(3) }
        clearHeard()
        if running { newRequest() }
        tick()
    }

    @objc func togglePause() {
        if o.once { finish(3) }
        paused.toggle()
        clearHeard()
        if running { newRequest() }
        tick()
    }

    @objc func quit() { finish(o.once ? 3 : 0) }

    // Launched through `open` (so macOS asks for permissions in its own name), its parent is launchd:
    // it follows the processes that asked for it instead, and ends with the first of them to end.
    // SIGTERM is a cancel.
    func watchOwner() {
        Timer.scheduledTimer(withTimeInterval: 0.5, repeats: true) { [weak self] _ in
            guard let self else { return }
            if self.o.owners.contains(where: { kill($0, 0) != 0 }) { finish(5) }
        }
    }
}

// The name macOS shows for its permissions, which the failures tell you to allow.
let appName = (Bundle.main.object(forInfoDictionaryKey: "CFBundleDisplayName") as? String) ?? "grimoire-voice"

// The state folder holds what you said (live.json's "heard", levels.log, the log): it is private,
// 0700, made so when missing and tightened when not, and every file this process writes there is
// 0600 by its umask, an atomic replace included (its temporary file is made under the umask).
func makePrivate(_ dir: String) {
    try? FileManager.default.createDirectory(atPath: dir, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
    _ = chmod(dir, 0o700)
}

umask(0o077)
let options = parseOptions()
if options.selftest { selftest() }
if !options.status && options.fake.isEmpty {
    makePrivate(options.stateDir)
    liveFile = options.stateDir + "/live.json"
    capLog()
}
// SIGTERM is a cancel (a typed prompt, a newer listener). Caught before the pid file exists, so a
// cancel that comes while the app is still launching ends it cleanly too, with its "end" event.
let termSource = DispatchSource.makeSignalSource(signal: SIGTERM, queue: .main)
termSource.setEventHandler { finish(5) }
termSource.resume()
signal(SIGTERM, SIG_IGN)
if let pidfile = options.pidfile { try? "\(getpid())\n".write(toFile: pidfile, atomically: true, encoding: .utf8) }

if !options.fake.isEmpty {
    for text in options.fake { emit(["type": "utterance", "text": text]) }
    finish(0)
}

if options.status {
    let recognizer = SFSpeechRecognizer(locale: Locale(identifier: options.locale))
    let speech = ["notDetermined", "denied", "restricted", "authorized"][Int(SFSpeechRecognizer.authorizationStatus().rawValue)]
    let mic = ["notDetermined", "restricted", "denied", "authorized"][AVCaptureDevice.authorizationStatus(for: .audio).rawValue]
    // The locales Apple recognizes that this Mac cannot recognize itself: listening refuses them
    // (spec D9), and the listener's tests pick one to check that it does.
    let serverOnly = SFSpeechRecognizer.supportedLocales()
        .filter { SFSpeechRecognizer(locale: $0)?.supportsOnDeviceRecognition == false }
        .map(\.identifier).sorted()
    emit([
        "speechRecognition": speech,
        "microphone": mic,
        "locale": options.locale,
        "recognizer": recognizer == nil ? "none" : (recognizer!.isAvailable ? "available" : "unavailable"),
        "onDevice": recognizer?.supportsOnDeviceRecognition ?? false,
        "serverOnlyLocales": serverOnly,
    ])
    exit(0)
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let listener = Listener(options)
app.delegate = listener
app.run()
