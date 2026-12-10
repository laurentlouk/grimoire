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
// plays. The mod writes each reply into a folder of its session's (`--play DIR`, state/play/ when
// not given: with voice on in several sessions, a listener plays its own session's voice and never
// another's), DIR/<reply>/, whose name sorts newest last:
// `text` (the words said), the sentences as audio files, played in name order as they appear (each
// written under a dot name, then renamed), and `end` once every one is written; `taken` when the
// mod plays it itself instead (this listener ended first). While the voice plays it still listens:
// what lines up with the reply's words is their echo, and words of your own, or a stop word, cut
// the voice at once and empty the queue (talk-over). It says so on stdout, naming the reply:
// {"type":"speaking","on":true,"reply":"…"} when the voice starts, "on":false when it stopped (read
// to its end, or its reply removed), with "cut":true when it was talked over or stopped from the
// menu. When the engine cannot start with voice processing on, it starts without it and says why
// (`ready` has "voiceProcessing":false): it listens, but leaves the voice to the plugin, which plays
// it as read-only does, and what is said while it plays is dropped (talking over it no longer stops
// it on speakers). A menu-bar
// icon shows what it is doing and holds the emergency Stop (voice off, listening paused) and
// Pause/Resume. Headphones in or out restart the engine; another app's voice-processing capture
// taking the microphone (a call) pauses listening until it lets go, and the listener says so.
//
// While Claude works (spec D8, `--interrupt-only`), it listens for interruption words only:
// "stop", "wait", "hold on", "hang on" or "pause" (`interruptions`), opening what is said or one of
// its sentences, alone or after one word set off by a comma, said as an interjection, or "Claude"
// ("OK, stop", "Oh wait"). One says {"type":"interrupt","words":"…"} at once (the plugin aborts
// Claude's turn), and the words said with it or after it are then an answer like any other, sent at
// the pause; an interruption word alone sends nothing. Anything else said is chatter: never sent,
// never shown in the band or the menu, its words never logged, and dropped at each pause. It never
// plays the voice: a reply the plugin reads aloud meanwhile is taken for its echo.
//
// It runs as VoiceListen.app, launched with `open` (listen/build.sh), so macOS asks for the
// microphone and speech recognition in its own name. stdout reaches the caller through a named
// pipe, `--owner` ends it when any process it names ends, and SIGTERM cancels it. The last line
// it prints is always {"type":"end","code":N}: 0 sent, 3 Stop or Pause in the menu, 4 permission
// or recognizer failure (an unsupported locale included), 5 cancelled.
//
//   voice-listen [--pause 2.5] [--open-pause 5] [--locale en-US] [--state DIR] [--play DIR] [--owner PID]… [--pidfile PATH]
//   voice-listen --once ...          one answer, then exit (the plugin starts one per reply)
//   voice-listen --interrupt-only ...  interruption words only, while Claude works (with --once,
//                                    one per turn): what follows one is the answer
//   voice-listen --status            print permissions and recognizer state, no prompt
//   voice-listen --selftest          check the pure rules (the open sentence, the word splitter,
//                                    the interruption words) on tables, no permission; exit 0 when
//                                    every case passes
//   voice-listen --fake "text" ...   emit these utterances and exit (tests, no microphone)
//   voice-listen --file AUDIO ...    feed a recording instead of the microphone, at its own pace
//                                    (tests the recognition and the pause, without a voice); the
//                                    voice is rendered offline into state/played.wav, never heard;
//                                    --restart-at SECONDS replaces the recognition request then, as
//                                    headphones in or out replace it
//   voice-listen --fail-voice-processing ...  tests: the engine fails to start with voice
//                                    processing on, as it does where it cannot run, so that the
//                                    start without it is exercised on any Mac
//   voice-listen --parakeet DIR --parakeet-script PATH ...  the ears: once you pause, the sound
//                                    of the answer is written down again by Parakeet (DIR/.venv,
//                                    DIR/models, PATH the plugin's transcriber), on this Mac, and
//                                    its text is sent; Apple's when it cannot (Ears)
//
// Its log is its standard error (the caller's `open --stderr`, state/listen.log): it holds what
// you said, stays on the Mac, and starts over past about 1 MB, as state/levels.log does.
//
// While it runs it writes state/live.json ten times a second for the band:
// {"t": ms, "mode": "starting|listening|hearing|working|speaking|paused|held|error|off", "level": 0…1, "heard": "…"}
// ("held": another app holds the microphone; "working": interruption words only, while Claude
// works). state/levels.log records the microphone's level each tick while the voice plays.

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
    // The folder of reply folders it plays: its session's own (spec D7), stateDir/play when not given.
    var play: String?
    var fake: [String] = []
    var status = false
    var selftest = false
    var once = false
    // While Claude works (spec D8): interruption words only, until one is heard.
    var interruptOnly = false
    // Every process it follows: the plugin's relay (whatever lets go of the relay ends the
    // listener) and Claude Code itself (a crashed session never leaves the microphone on).
    var owners: [pid_t] = []
    var pidfile: String?
    var file: String?
    // --file only: the seconds into the recording at which the recognition request is replaced, as a
    // change of device replaces it (restartRequest), for the tests.
    var restartAt: Double?
    // Tests: every start with voice processing on fails (startEngine), as it does on a Mac where it
    // cannot run, so that the start without it runs on any Mac.
    var failVoiceProcessing = false
    // The ears (Parakeet): its folder in the voice folder (its .venv and models), and the plugin's
    // transcriber script. With both, each answer is written down again by Parakeet (Ears).
    var parakeet: String?
    var parakeetScript: String?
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
        case "--play": if let v = next() { o.play = v }
        case "--fake": if let v = next() { o.fake.append(v) }
        case "--status": o.status = true
        case "--selftest": o.selftest = true
        case "--once": o.once = true
        case "--interrupt-only": o.interruptOnly = true
        case "--owner": if let v = next(), let p = Int32(v), p > 0 { o.owners.append(p) }
        case "--pidfile": if let v = next() { o.pidfile = v }
        case "--file": if let v = next() { o.file = v }
        case "--restart-at": if let v = next(), let d = Double(v), d > 0 { o.restartAt = d }
        case "--fail-voice-processing": o.failVoiceProcessing = true
        case "--parakeet": if let v = next() { o.parakeet = v }
        case "--parakeet-script": if let v = next() { o.parakeetScript = v }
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

// The voice's format on the player: the natural voice's, one channel at 24 kHz. Each sentence file is
// converted to it, whatever it was written in (Kitten's WAV, the Mac voice's AIFF).
let playFormat = AVAudioFormat(standardFormatWithSampleRate: 24000, channels: 1)!
// The offline render's format (--file): what the tests' recordings are, one channel at 16 kHz.
let renderFormat = AVAudioFormat(standardFormatWithSampleRate: 16000, channels: 1)!
// How long the voice waits for the next sentence before it counts as over when no `end` came
// (a writer that died): longer than Kitten usually takes to make a line while the one before plays.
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

// The interruption words (spec D8): what stops Claude while it works, each a phrase of whole words.
// The spec's "and the like" is the owner's to widen: these are the five it names.
let interruptions: [[String]] = [["stop"], ["wait"], ["hold", "on"], ["hang", "on"], ["pause"]]
let interruptionWords = Set(interruptions.joined())
// Words that add nothing to an interruption ("stop it", "hold on a second", "wait, Claude"): said
// with it and nothing else, nothing is sent.
let bareWords: Set<String> = ["it", "that", "this", "there", "now", "please", "claude", "a", "sec", "second", "minute", "moment", "just", "ok", "okay", "right"]

// An interruption in what was said (spec D8): a phrase of `interruptions` that opens one of its
// sentences, alone or after one word set off by a comma, said as an interjection, or "Claude" ("OK,
// stop", "Oh wait", "Claude stop"), fillers aside; never one inside a sentence, so "I'll wait for the
// bus" is chatter, and talking to someone in the room never stops the work. A phrase covers whole
// words: "stopwatch" and "stop-gap" are not one. `parts` are the recognizer's segments, each one
// starting a sentence, as . ? ! do. Returns the phrase; what was said from the start of its sentence
// on, the answer; and the words after the phrase, interruption and bare words left out: none is the
// interruption alone, with nothing to send.
func interruption(in parts: [String]) -> (phrase: String, from: String, rest: [String])? {
    var sentences: [[Substring]] = []
    for part in parts {
        var current: [Substring] = []
        for token in part.split(whereSeparator: \.isWhitespace) {
            current.append(token)
            if let last = token.last, ".?!".contains(last) {
                sentences.append(current)
                current = []
            }
        }
        if !current.isEmpty { sentences.append(current) }
    }
    for (n, sentence) in sentences.enumerated() {
        // its words, each with the token it comes from and whether it opens or closes that token
        var w: [String] = []
        var owner: [Int] = []
        var opens: [Bool] = []
        var closes: [Bool] = []
        for (k, token) in sentence.enumerated() {
            let ws = spokenWords(token)
            for (m, word) in ws.enumerated() {
                w.append(word)
                owner.append(k)
                opens.append(m == 0)
                closes.append(m == ws.count - 1)
            }
        }
        func skip(_ from: Int) -> Int {
            var i = from
            while i < w.count, fillers.contains(w[i]) { i += 1 }
            return i
        }
        func phrase(at i: Int) -> [String]? {
            interruptions.first { p in
                i + p.count <= w.count && Array(w[i..<(i + p.count)]) == p && opens[i] && closes[i + p.count - 1]
            }
        }
        let lead = skip(0)
        guard lead < w.count else { continue }
        var at = lead
        var found = phrase(at: lead)
        if found == nil, opens[lead], closes[lead] {
            let next = skip(lead + 1)
            if let p = phrase(at: next) {
                let token = sentence[owner[lead]]
                let isSetOff = token.last.map { ",;:".contains($0) } ?? false
                if isSetOff || w[lead] == "claude" || isInterjection(sentence[owner[lead]...].joined(separator: " ")) {
                    found = p
                    at = next
                }
            }
        }
        guard let p = found else { continue }
        let after = Array(w[(at + p.count)...]) + sentences[(n + 1)...].flatMap { $0.flatMap { spokenWords($0) } }
        let rest = after.filter { !fillers.contains($0) && !interruptionWords.contains($0) && !bareWords.contains($0) }
        let from = sentences[n...].map { $0.joined(separator: " ") }.joined(separator: " ")
        return (p.joined(separator: " "), from, rest)
    }
    return nil
}

// Whether the first word of a text, fillers aside, is an interjection to Apple's language tagger
// ("OK stop", "Oh wait", but not "No wait" nor "Then wait"), read in its sentence.
func isInterjection(_ text: String) -> Bool {
    let tagger = NLTagger(tagSchemes: [.lexicalClass])
    tagger.string = text
    var isIt = false
    tagger.enumerateTags(in: text.startIndex..<text.endIndex, unit: .word, scheme: .lexicalClass, options: [.omitWhitespace, .omitPunctuation, .joinContractions]) { tag, range in
        let word = spokenWords(text[range]).joined(separator: " ")
        if word.isEmpty || fillers.contains(word) { return true }
        isIt = tag == .interjection
        return false
    }
    return isIt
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
    // The interruption words while Claude works: the phrase heard, and what is sent with it ("" for
    // nothing), or chatter (nil). The last match is a limit of the rule: a word set off by a comma
    // before "wait" makes it an interruption, whatever follows.
    let interrupts: [([String], (String, String)?)] = [
        (["Stop"], ("stop", "")),
        (["Stop."], ("stop", "")),
        (["Hang on, use the other file."], ("hang on", "Hang on, use the other file.")),
        (["OK, stop."], ("stop", "")),
        (["No, wait, use the other file"], ("wait", "No, wait, use the other file")),
        (["Oh wait"], ("wait", "")),
        (["Um, stop"], ("stop", "")),
        (["Claude stop"], ("stop", "")),
        (["Claude, pause."], ("pause", "")),
        (["Stop it, Claude"], ("stop", "")),
        (["Hold on a second."], ("hold on", "")),
        (["Stop. Stop!"], ("stop", "")),
        (["Yeah, I know. Wait, use the other file."], ("wait", "Wait, use the other file.")),
        (["Let's look at the logs after lunch", "Wait, use the other file"], ("wait", "Wait, use the other file")),
        (["Stop.", "Use the other file."], ("stop", "Stop. Use the other file.")),
        (["Honestly, wait until you see it."], ("wait", "Honestly, wait until you see it.")),
        (["I'll wait for the bus after lunch, then we can stop by the bakery."], nil),
        (["Let's stop by the bakery on the way."], nil),
        (["We should hang on to the receipts."], nil),
        (["Can you hold on to this for me?"], nil),
        (["The bus stop is near the station."], nil),
        (["Then wait for me."], nil),
        (["Waiting for the build."], nil),
        (["Stopwatch"], nil),
        (["Stop-gap measures, mostly."], nil),
        (["Hold the door."], nil),
        (["Hang in there."], nil),
        (["Um"], nil),
        ([""], nil),
    ]
    for (parts, want) in interrupts {
        let got = interruption(in: parts).map { ($0.phrase, $0.rest.isEmpty ? "" : $0.from) }
        let show = { (x: (String, String)?) in x.map { "\($0.0) / \($0.1)" } ?? "chatter" }
        check("interruption", parts.joined(separator: " | "), show(got), show(want), got?.0 == want?.0 && got?.1 == want?.1)
    }
    // The ears' text, shaped as Apple's was: the echo of the reply out of its start, the chatter
    // before an interruption out, nil (Apple's text then) when nothing is left.
    let reply = spokenWords("The plan has three slices, and the first one adds the listener.")
    let shaped: [(String, [String], Bool, String?)] = [
        ("Let's start with the second slice.", [], false, "Let's start with the second slice."),
        ("  Bonjour, on commence par la deuxième tranche.  ", [], false, "Bonjour, on commence par la deuxième tranche."),
        ("The plan has three slices, and the first. No, start with the second one.", reply, false, "No, start with the second one."),
        ("Start with the second one.", reply, false, "Start with the second one."),
        ("So I said to him. Hang on, use the other file.", [], true, "Hang on, use the other file."),
        ("Hang on.", [], true, nil),
        ("I'll wait for the bus.", [], true, nil),
        ("Um.", [], false, nil),
        ("", [], false, nil),
    ]
    for (written, echo, isInterrupted, want) in shaped {
        let got = refined(written, echo: echo, isInterrupted: isInterrupted)
        check("ears", written, got ?? "nil (Apple's)", want ?? "nil (Apple's)", got == want)
    }
    // The ears' WAV: a 44-byte header, then the samples, little-endian.
    let file = wav([0, 1, -1])
    check("wav", "3 samples", file.count, 50, file.count == 50 && file.prefix(4) == Data("RIFF".utf8) && file[44] == 0 && file[46] == 1 && file[48] == 0xFF)
    // The transcriber's lines, cut anywhere: a late answer to a request that timed out (its sound
    // already removed) is dropped and leaves the ears on; only a failure with no request's id ends them.
    let ears = Ears(folder: "/nowhere", script: "/nowhere.py", dir: "/nowhere")
    var answers: [String?] = []
    ears.waiting[2] = { answers.append($0?.text) }
    ears.take(Data("{\"id\":1,\"error\":\"FileNotFoundError: ears-1.wav\"}\n{\"id\":2,\"te".utf8))
    ears.take(Data("xt\":\"Start with the second one.\"}\n{\"id\":null,\"error\":\"bad request\"}\n".utf8))
    check("ears' lines", "a late failure, an answer, a bad request", "\(answers), \(ears.failure ?? "on")", "[Optional(\"Start with the second one.\")], on", answers == ["Start with the second one."] && ears.failure == nil)
    ears.take(Data("{\"error\":\"the models could not be loaded\"}\n".utf8))
    check("ears' lines", "a failure to load", ears.failure ?? "on", "the models could not be loaded", ears.failure == "the models could not be loaded")
    var ends: [Double?] = []
    ears.failure = nil
    ears.waiting[3] = { ends.append($0?.end) }
    ears.waiting[4] = { ends.append($0?.end) }
    ears.take(Data("{\"id\":3,\"text\":\"Bonjour.\",\"end\":4.39}\n{\"id\":4,\"text\":\"\",\"end\":null}\n".utf8))
    check("ears' lines", "the last word's end", "\(ends)", "[Optional(4.39), nil]", ends == [4.39, nil])
    // The pause follows Parakeet's last word: (quiet after it, the pause needed, the answer's length)
    // to the seconds it waits more, nil to send.
    let holds: [(Double, Double, Double, Double?)] = [
        (3.1, 2.5, 6, nil),   // English: Apple's pause came after your last word
        (1.6, 2.5, 6, nil),   // within a second of it: Apple's words come late
        (0.2, 2.5, 6, 2.3),   // French under en-US: you were still speaking
        (1.4, 2.5, 6, 1.1),
        (0.5, 5, 9, 4.5),     // a sentence left open waits its longer pause
        (0.2, 2.5, 115, nil), // two minutes of answer: sent
    ]
    for (quiet, need, length, want) in holds {
        let got = holdFor(quiet: quiet, need: need, length: length)
        let same = got.map { g in want.map { abs(g - $0) < 0.001 } ?? false } ?? (want == nil)
        check("hold", "quiet \(quiet) s, pause \(need) s, \(length) s long", got.map { "\($0)" } ?? "send", want.map { "\($0)" } ?? "send", same)
    }
    emit(["type": "selftest", "passed": passed, "failed": failed])
    exit(failed == 0 ? 0 : 1)
}

// The transcript less its leading echo of the Mac's words, `s` (see Listener.withoutEcho): a free
// function, so that the ears' text (Parakeet's) loses its echo by the same rule as Apple's.
func stripEcho(_ text: String, spoken s: [String], atTail: Bool) -> String {
    let tokens = text.split(whereSeparator: \.isWhitespace)
    var t: [String] = []
    var owner: [Int] = [] // the token each word comes from ("plug-in" gives two words)
    for (k, token) in tokens.enumerated() {
        for w in spokenWords(token) { t.append(w); owner.append(k) }
    }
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

// MARK: the ears (Parakeet)

// Parakeet's text for an answer, shaped as Apple's was: the voice's echo left out of its start (when
// the answer was heard over the Mac's voice), and, after an interruption, what was said from its
// sentence on. nil when nothing of it is left, or only fillers: Apple's text is sent then.
func refined(_ written: String, echo: [String], isInterrupted: Bool) -> String? {
    var text = written.trimmingCharacters(in: .whitespacesAndNewlines)
    if !echo.isEmpty { text = stripEcho(text, spoken: echo, atTail: false) }
    if isInterrupted {
        guard let found = interruption(in: [text]), !found.rest.isEmpty else { return nil }
        text = found.from
    }
    return text.isEmpty || isFiller(text) ? nil : text
}

// A stretch of the microphone's sound, its first channel at its own rate, stamped with when it came.
// What Parakeet wrote down, and when its last word ends, in seconds from the sound's start (nil
// with no word).
struct Heard {
    let text: String
    let end: Double?
}

// The pause follows Parakeet's words too: Apple's recognizer tells it, and in a language it does not
// follow (French under en-US) its words stop changing while you still speak. At the pause, the
// silence Parakeet hears after its last word (`quiet`) is checked against the pause the answer needs.
// More than a second short, and the answer waits for the rest of it (the seconds returned); nil sends
// it. A second is left to Apple, whose words come a little after you speak them. Two minutes of
// answer (the sound kept) always send.
func holdFor(quiet: Double, need: Double, length: Double) -> Double? {
    guard length < 110, quiet < need - 1 else { return nil }
    return need - quiet
}

// What the check at the pause wrote down (nil: Parakeet could not), for the answer it sends.
struct Checked {
    let written: Heard?
}

struct Sound {
    let at: Date
    let rate: Double
    let samples: [Float]
}

// How long before the answer's first words were heard its sound is kept for the ears: Apple's
// recognizer writes words a second or so after they are said, and a talk-over is heard only a few
// words in. What this lets in of the voice's echo, or of chatter before an interruption, is taken out
// of Parakeet's text by the same rules as Apple's (refined).
let earsLead = 4.0

// The ears' format: what the transcriber reads, one channel of 16-bit samples at 16 kHz.
let earsFormat = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 16000, channels: 1, interleaved: true)!

// Stretches of sound, in order, converted to the ears' format: each run at one rate in one go (a
// change of microphone can change the rate within an answer).
func toEars(_ sounds: [Sound]) -> [Int16] {
    var out: [Int16] = []
    var i = 0
    while i < sounds.count {
        let rate = sounds[i].rate
        var run: [Float] = []
        while i < sounds.count, sounds[i].rate == rate {
            run += sounds[i].samples
            i += 1
        }
        guard !run.isEmpty, let from = AVAudioFormat(standardFormatWithSampleRate: rate, channels: 1),
              let raw = AVAudioPCMBuffer(pcmFormat: from, frameCapacity: AVAudioFrameCount(run.count)),
              let to = raw.floatChannelData?[0],
              let converter = AVAudioConverter(from: from, to: earsFormat),
              let conv = AVAudioPCMBuffer(pcmFormat: earsFormat, frameCapacity: AVAudioFrameCount(Double(run.count) * 16000 / rate) + 4096) else { continue }
        run.withUnsafeBufferPointer { to.update(from: $0.baseAddress!, count: run.count) }
        raw.frameLength = AVAudioFrameCount(run.count)
        var isGiven = false
        var error: NSError?
        converter.convert(to: conv, error: &error) { _, status in
            if isGiven { status.pointee = .endOfStream; return nil }
            isGiven = true
            status.pointee = .haveData
            return raw
        }
        guard error == nil, let data = conv.int16ChannelData?[0] else { continue }
        out += UnsafeBufferPointer(start: data, count: Int(conv.frameLength))
    }
    return out
}

// A WAV file of 16-bit samples at 16 kHz, one channel: what the ears read.
func wav(_ samples: [Int16]) -> Data {
    var d = Data()
    func put<T: FixedWidthInteger>(_ v: T) { withUnsafeBytes(of: v.littleEndian) { d.append(contentsOf: $0) } }
    let bytes = UInt32(samples.count * 2)
    d.append(contentsOf: Array("RIFF".utf8)); put(36 + bytes)
    d.append(contentsOf: Array("WAVEfmt ".utf8)); put(UInt32(16)); put(UInt16(1)); put(UInt16(1))
    put(UInt32(16000)); put(UInt32(32000)); put(UInt16(2)); put(UInt16(16))
    d.append(contentsOf: Array("data".utf8)); put(bytes)
    samples.withUnsafeBytes { d.append(contentsOf: $0) } // little-endian on every Mac
    return d
}

// The ears: Parakeet, run by the plugin's transcriber (engine/parakeet-hear.py --serve) in its own
// Python environment, for as long as this listener runs. Apple's recognizer still hears each answer
// live, for the pause, the echo and the interruption words; once you pause, the answer's sound goes
// to the ears, written as a WAV file into the state folder (0600, deleted once read), and what they
// write down is sent. They load while you listen to Claude's reply (about 2 s). Their notes go to
// this listener's log. When they cannot start, fail, or take too long, Apple's text is sent, as
// before them. The transcriber ends when this listener does: its input closes.
final class Ears {
    let python: String
    let script: String
    let models: String
    let dir: String
    let process = Process()
    var input: FileHandle?
    var isReady = false
    var failure: String?
    var waiting: [Int: (Heard?) -> Void] = [:]
    var lastId = 0
    var pending = Data()

    init(folder: String, script: String, dir: String) {
        python = folder + "/.venv/bin/python"
        models = folder + "/models"
        self.script = script
        self.dir = dir
    }

    // Starts the transcriber; false, and `failure` says why, when it cannot. The script comes right
    // after the interpreter, and Python is kept to its own environment by its variables.
    func start() -> Bool {
        let fm = FileManager.default
        for (what, path) in [("its Python", python), ("its transcriber", script), ("its models", models)] where !fm.fileExists(atPath: path) {
            failure = "\(what) is missing (\(path))"
            return false
        }
        process.executableURL = URL(fileURLWithPath: python)
        process.arguments = [script, "--serve", "--models", models]
        var env = ProcessInfo.processInfo.environment
        env["PYTHONSAFEPATH"] = "1"
        env["PYTHONNOUSERSITE"] = "1"
        env["PYTHONPATH"] = ""
        env.removeValue(forKey: "PYTHONHOME")
        process.environment = env
        let toPython = Pipe()
        let fromEars = Pipe()
        process.standardInput = toPython
        process.standardOutput = fromEars
        process.standardError = FileHandle.standardError
        fromEars.fileHandleForReading.readabilityHandler = { [weak self] handle in
            let data = handle.availableData
            if data.isEmpty { handle.readabilityHandler = nil }
            DispatchQueue.main.async { self?.take(data) }
        }
        process.terminationHandler = { [weak self] p in
            DispatchQueue.main.async { self?.ended("it ended (exit code \(p.terminationStatus))") }
        }
        do { try process.run() } catch {
            failure = "it could not start (\(error.localizedDescription))"
            return false
        }
        input = toPython.fileHandleForWriting
        return true
    }

    // Lines from the transcriber: ready, an answer to a request, or a failure to load.
    func take(_ data: Data) {
        pending.append(data)
        while let nl = pending.firstIndex(of: UInt8(ascii: "\n")) {
            let line = pending[pending.startIndex..<nl]
            pending.removeSubrange(pending.startIndex...nl)
            guard let obj = (try? JSONSerialization.jsonObject(with: line)) as? [String: Any] else { continue }
            if obj["ready"] as? Bool == true {
                isReady = true
                log("ears: Parakeet is ready (loaded in \(obj["loadMs"] as? Int ?? 0) ms)")
            } else if obj["id"] != nil {
                // An answer to a request. One no longer waited for timed out, and Apple's words were
                // sent: its answer, or its failure on the sound already removed, is dropped. Only a
                // line with no request's id says the transcriber itself failed.
                guard let id = obj["id"] as? Int, let done = waiting.removeValue(forKey: id) else {
                    log("ears: Parakeet answered after its time; dropped")
                    continue
                }
                if let error = obj["error"] as? String { log("ears: Parakeet failed on an answer (\(error)): Apple's words are sent") }
                done((obj["text"] as? String).map { Heard(text: $0, end: obj["end"] as? Double) })
            } else if let error = obj["error"] as? String {
                ended(error)
            }
        }
    }

    func ended(_ why: String) {
        guard failure == nil else { return }
        failure = why
        log("ears: Parakeet stopped (\(why)): Apple's words are sent from now on")
        let left = waiting
        waiting = [:]
        for done in left.values { done(nil) }
    }

    // Writes down one answer's sound: `done` gets the text, or nil (Apple's words are sent then),
    // within `timeout` seconds, on the main queue.
    func hear(_ samples: [Int16], timeout: Double, _ done: @escaping (Heard?) -> Void) {
        guard failure == nil, let input else { return done(nil) }
        lastId += 1
        let id = lastId
        let path = "\(dir)/ears-\(getpid())-\(id).wav"
        guard FileManager.default.createFile(atPath: path, contents: wav(samples)),
              let line = try? JSONSerialization.data(withJSONObject: ["id": id, "wav": path]) else {
            return done(nil)
        }
        let finish: (Heard?) -> Void = { heard in
            try? FileManager.default.removeItem(atPath: path)
            done(heard)
        }
        waiting[id] = finish
        do { try input.write(contentsOf: line + Data("\n".utf8)) } catch {
            waiting[id] = nil
            ended("its input closed (\(error.localizedDescription))")
            return finish(nil)
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + timeout) { [weak self] in
            guard let late = self?.waiting.removeValue(forKey: id) else { return }
            log("ears: Parakeet took over \(Int(timeout)) s\(self?.isReady == false ? ", still loading" : ""): Apple's words are sent")
            late(nil)
        }
    }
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
    var playDir: String { o.play ?? o.stateDir + "/play" }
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
    // While Claude works (--interrupt-only): listening for interruption words only, until one is
    // heard; the words of the chatter heard so far, never logged; the request the interruption was
    // heard in, whose answer starts at its sentence; and the reply the plugin reads aloud itself.
    var isWatching = false
    var watched: [String] = []
    var watchedEcho = 0
    var interruptedIn: Int?
    var echoReply = ""
    // Without voice processing (startAudio), the plugin plays every reply: it is reading one now.
    var pluginReads = false
    // The ears (Parakeet), once started; the answer's sound kept for them (shared with the audio
    // thread, as long as the request it was fed to, the last two minutes at most); when the answer's
    // first words were heard; and the answers on their way out, in order, each with Parakeet's text
    // once it came (nil: Apple's is sent).
    var ears: Ears?
    private var _sound: [Sound] = []
    private var _isRecording = false
    var firstWordsAt: Date?
    var outbox: [(id: Int, apple: String, text: String?, why: String?, isDone: Bool)] = []
    var lastOut = 0
    // The check at the pause (pauseReached): one on its way; the answer held while Parakeet still
    // hears you, until when, and from which of Apple's words (new ones end the hold); and what the
    // check wrote, for sendHeard to send without writing it down again.
    var checking = false
    var hold: (until: Date, since: Date)?
    var checked: Checked?

    var statusItem: NSStatusItem!
    var stateLine: NSMenuItem!
    var heardLine: NSMenuItem!
    var pauseItem: NSMenuItem!

    init(_ o: Options) {
        self.o = o
        recognizer = SFSpeechRecognizer(locale: Locale(identifier: o.locale))
        isWatching = o.interruptOnly
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        buildMenu()
        watchOwner()
        // The ears: the sound is kept from the start; the transcriber starts now, or, while Claude
        // works, once an interruption is heard (only then is an answer sent), so each turn does not
        // load it for nothing.
        if o.parakeet != nil, o.parakeetScript != nil {
            setRecording(true)
            if !o.interruptOnly { startEars() }
        }
        authorize()
    }

    func startEars() {
        guard ears == nil, let folder = o.parakeet, let script = o.parakeetScript else { return }
        let e = Ears(folder: folder, script: script, dir: o.stateDir)
        if e.start() {
            ears = e
            log("ears: Parakeet starts, to write down each answer")
        } else {
            setRecording(false)
            log("ears: Parakeet cannot start (\(e.failure ?? "no reason")): Apple's words are sent")
        }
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
    // on the same engine. Without voice processing (it could not be turned on, or the engine could
    // not start with it), it listens all the same, and says why once: the voice's echo would be all
    // in the microphone, so it never plays the voice, and `ready` tells the plugin to play it itself
    // ("voiceProcessing":false), as read-only does. What is said while it plays is dropped, and
    // talking over it no longer stops it on speakers (watchEcho).
    func startAudio() {
        guard let recognizer, recognizer.isAvailable else {
            return fail("Speech recognition for \(o.locale) is not available on this Mac right now.")
        }
        let input = engine.inputNode
        var without: String?
        do { try input.setVoiceProcessingEnabled(true) } catch {
            without = "voice processing could not be turned on (\(error.localizedDescription))"
        }
        if without == nil, #available(macOS 14.0, *) {
            input.voiceProcessingOtherAudioDuckingConfiguration = AVAudioVoiceProcessingOtherAudioDuckingConfiguration(enableAdvancedDucking: false, duckingLevel: .min)
        }
        engine.attach(player)
        NotificationCenter.default.addObserver(forName: .AVAudioEngineConfigurationChange, object: engine, queue: .main) { [weak self] _ in
            self?.restartAudio("the audio configuration changed (headphones in or out?)")
        }
        do { try startEngine() } catch where input.isVoiceProcessingEnabled {
            without = "the microphone could not start with voice processing (\(error.localizedDescription))"
            log("\(without!): it starts again without it")
            // Stopped first: an engine left prepared keeps voice processing on.
            engine.stop()
            do { try input.setVoiceProcessingEnabled(false) } catch {
                return fail("The microphone could not start: \(without!), and voice processing could not be turned off (\(error.localizedDescription)).")
            }
            do { try startEngine() } catch {
                return fail("The microphone could not start: \(error.localizedDescription)")
            }
        } catch {
            return fail("The microphone could not start: \(error.localizedDescription)")
        }
        running = true
        isPlayerReady = without == nil
        if let without {
            log("listening without voice processing, since \(without): Claude's voice is the plugin's to play, and talking over it does not stop it on speakers")
        }
        log("listening (\(o.locale), on this Mac, pause \(o.pause)s, \(o.openPause)s left open)")
        var ready: [String: Any] = ["type": "ready", "onDevice": true, "locale": o.locale, "voiceProcessing": without == nil]
        if let without { ready["why"] = without }
        emit(ready)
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
        connectOutput(format.sampleRate)
        input.installTap(onBus: 0, bufferSize: 1024, format: format) { [weak self] buffer, _ in
            self?.feed(buffer)
        }
        engine.prepare()
        do {
            if o.failVoiceProcessing, input.isVoiceProcessingEnabled {
                // kAudioUnitErr_FailedInitialization, the error the engine gave where it could not run
                throw NSError(domain: "com.apple.coreaudio.avfaudio", code: -10875)
            }
            try engine.start()
        } catch {
            input.removeTap(onBus: 0)
            throw error
        }
    }

    // The voice's way out, made again at each start (a change of device can change the rate): the
    // player into the mixer, and the mixer into the output. With voice processing on, the microphone
    // and the output run at one rate, the microphone's, and the mixer is connected at it. Left to the
    // engine, it is connected at the output device's own rate, and the engine cannot start (-10875,
    // kAudioUnitErr_FailedInitialization) wherever the two differ: a 48 kHz microphone beside 44.1 kHz
    // speakers. Without voice processing, at the output device's own.
    func connectOutput(_ rate: Double) {
        var format: AVAudioFormat?
        if engine.inputNode.isVoiceProcessingEnabled {
            let channels = engine.outputNode.outputFormat(forBus: 0).channelCount
            format = AVAudioFormat(standardFormatWithSampleRate: rate, channels: channels > 0 ? channels : 2)
        }
        engine.connect(engine.mainMixerNode, to: engine.outputNode, format: format)
        engine.connect(player, to: engine.mainMixerNode, format: playFormat)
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
        let (wasHeard, wasChange, wasBargedIn, wasWatched, wasFirst) = (heard, lastChange, bargedIn, watched, firstWordsAt)
        let isPrivate = isWatching || interruptedIn == generation
        let wasInterrupted = interruptedIn == generation
        let sound = takeSound(since: nil, clear: true) // the answer's sound goes on with it
        newRequest()
        putSound(sound)
        committed = kept
        full = kept
        heard = wasHeard
        lastChange = wasChange
        bargedIn = wasBargedIn
        watched = wasWatched
        firstWordsAt = wasFirst
        if wasInterrupted { interruptedIn = generation }
        log("\(why): a fresh recognition request\(kept.isEmpty ? "" : isPrivate ? ", keeping what was said" : ", keeping: \(kept)")")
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
        let isRecording = _isRecording
        lock.unlock()
        if !muted { request?.append(firstChannel(buffer)) }
        // For the ears: what the recognizer is fed, kept beside it.
        guard !muted, isRecording, let channel = buffer.floatChannelData?[0], buffer.frameLength > 0 else { return }
        let sound = Sound(at: Date(), rate: buffer.format.sampleRate, samples: Array(UnsafeBufferPointer(start: channel, count: Int(buffer.frameLength))))
        lock.lock()
        _sound.append(sound)
        if let first = _sound.first, sound.at.timeIntervalSince(first.at) > 150 {
            _sound.removeAll { sound.at.timeIntervalSince($0.at) > 120 }
        }
        lock.unlock()
    }

    func setRecording(_ on: Bool) {
        lock.lock()
        _isRecording = on
        if !on { _sound = [] }
        lock.unlock()
    }

    // The sound kept since `since` (all of it when nil); with `clear`, none is kept after.
    func takeSound(since: Date?, clear: Bool) -> [Sound] {
        lock.lock(); defer { lock.unlock() }
        let taken = since.map { at in _sound.filter { $0.at >= at } } ?? _sound
        if clear { _sound = [] }
        return taken
    }

    func putSound(_ sounds: [Sound]) {
        lock.lock()
        _sound = sounds + _sound
        lock.unlock()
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
            log(isWatching || interruptedIn == generation ? "the recognizer started over" : "the recognizer started over; kept: \(committed)")
        }
        segment = text
        heardAgain()
    }

    // What the transcript, earlier segments and this one, now says: your words, the voice's echo
    // left out, and whether you talked over it.
    func heardAgain() {
        full = [committed, segment].filter { !$0.isEmpty }.joined(separator: " ")
        // While the Mac talks, the microphone hears it too: what matches its words is its echo. While
        // Claude works, the voice is the plugin's (watchEcho), its echo all there.
        let yours = spoken.isEmpty ? full : withoutEcho(full, atTail: (speaking && !bargedIn) || isWatching)
        let parts = spoken.isEmpty ? [committed, segment] : [yours]
        if isWatching { return watch(parts, echo: words(full).count - words(yours).count) }
        if !spoken.isEmpty, spokenWords(Substring(full)).count - spokenWords(Substring(yours)).count >= 3 {
            echoHeard = true
        }
        // Only the voice this engine plays is cut: the plugin's, without voice processing, is not.
        if speaking && isVoiceOn && !bargedIn && isTalkingOver(yours) { bargeIn(yours) }
        var next = speaking && !bargedIn ? "" : yours
        if interruptedIn == generation {
            // The request the interruption was heard in: the answer is what was said from its
            // sentence on, the chatter before it left out, and only once more than it was said.
            next = interruption(in: parts).map { $0.rest.isEmpty ? "" : $0.from } ?? ""
            log("hearing: \(next)")
        } else {
            log("hearing: \(full)\(spoken.isEmpty ? "" : " (yours: \(yours))")")
        }
        guard next != heard else { return }
        if words(next) != words(heard) { lastChange = Date() }
        if heard.isEmpty { firstWordsAt = Date() }
        heard = next
        refresh()
    }

    // While Claude works: an interruption, or chatter. One says `interrupt` at once (the plugin aborts
    // the turn, and stops the voice it reads), and listening goes on as for an answer: what was said
    // with it, and what follows, is sent at the pause. Chatter's words are never logged, shown or sent: only
    // that it changed, so that it is dropped at its pause (tick), and how many of its words were the
    // voice's echo.
    func watch(_ parts: [String], echo: Int) {
        let now = words(full)
        if now != watched {
            watched = now
            watchedEcho = echo
            lastChange = Date()
        }
        guard let found = interruption(in: parts) else { return }
        isWatching = false
        watched = []
        interruptedIn = generation
        startEars() // it loads while the rest is said
        log("interrupted on \"\(found.phrase)\": Claude's turn stops, and what is said with it or after is the answer")
        emit(["type": "interrupt", "words": found.phrase])
        heardAgain()
    }

    // The reply the plugin reads aloud itself (`taken`), which this engine does not play: while Claude
    // works, the reply before (the listener that played it ended as this turn began); without voice
    // processing, every reply (startAudio). Its echo is all in the microphone: its words are taken
    // for that echo, as the voice's own are, and a "wait" it reads never interrupts. Without voice
    // processing it is also the Mac speaking (`pluginReads`, tick): what is said over it is dropped,
    // but for words over its end, and talking over it does not cut it. It is over once its sentences
    // are played and `end` is there, or nothing came for `waitForMore` seconds (a writer that died).
    func watchEcho() {
        let isPlain = running && !isPlayerReady && !o.interruptOnly
        guard isWatching || isPlain, !isVoiceOn else { return }
        pluginReads = false
        let fm = FileManager.default
        guard let newest = ((try? fm.contentsOfDirectory(atPath: playDir)) ?? []).filter({ !$0.hasPrefix(".") }).max() else { return }
        let dir = playDir + "/" + newest
        guard fm.fileExists(atPath: dir + "/taken") else { return }
        let changed = ((try? fm.attributesOfItem(atPath: dir))?[.modificationDate] as? Date) ?? .distantPast
        let isOver = ((try? fm.contentsOfDirectory(atPath: dir)) ?? []).filter(isSentence).isEmpty
            && (fm.fileExists(atPath: dir + "/end") || Date().timeIntervalSince(changed) >= waitForMore)
        guard !isOver else { return }
        pluginReads = isPlain
        if newest != echoReply {
            echoReply = newest
            log("the plugin reads a reply aloud (\(newest)): its words are its echo")
        }
        guard let text = try? String(contentsOfFile: dir + "/text", encoding: .utf8), text != spokenText else { return }
        spokenText = text
        spoken = spokenWords(Substring(text))
    }

    // Stop in the menu while the plugin reads a reply (without voice processing): its folder goes, and
    // the plugin is told, naming it, as for the voice this engine plays, so it stops at once.
    func cutPluginReply(_ why: String) {
        guard pluginReads, !echoReply.isEmpty else { return }
        pluginReads = false
        try? FileManager.default.removeItem(atPath: playDir + "/" + echoReply)
        log("voice: the plugin's reply cut (\(why))")
        emit(["type": "speaking", "on": false, "cut": true, "reply": echoReply])
    }

    // What was heard goes; what the voice says stays while it plays, since a new request (the
    // recognizer closed one, "No speech detected" included) still hears its echo.
    func clearHeard() {
        heard = ""
        committed = ""
        segment = ""
        full = ""
        bargedIn = false
        watched = []
        firstWordsAt = nil
        checked = nil
        hold = nil
        _ = takeSound(since: nil, clear: true)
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
        stripEcho(text, spoken: spoken, atTail: atTail)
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
    // engine raises an exception that ends the listener. The voice waits for it to start again. A
    // listener started while Claude works (--interrupt-only) never plays it: a reply is the next
    // listener's, and the plugin reads any other aloud itself.
    func pumpQueue() {
        guard isPlayerReady, engine.isRunning, !o.interruptOnly else { return }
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

    // Apple's words have paused. With the ears on, Parakeet writes the answer down first: if its last
    // word is recent (holdFor), you are still speaking, in words Apple does not follow, and the answer
    // waits; else it is sent, with that text. Apple hearing more meanwhile, or the answer gone, drops
    // the check: the pause starts over.
    func pauseReached() {
        guard let ears, ears.failure == nil else { return finalizeAndSend() }
        let samples = toEars(takeSound(since: firstWordsAt?.addingTimeInterval(-earsLead), clear: false))
        guard !samples.isEmpty else { return finalizeAndSend() }
        let seconds = Double(samples.count) / earsFormat.sampleRate
        let gen = generation
        let first = firstWordsAt
        let asked = Date()
        checking = true
        ears.hear(samples, timeout: min(4 + seconds / 2, 15)) { [weak self] written in
            guard let self else { return }
            self.checking = false
            guard gen == self.generation, first == self.firstWordsAt, !self.heard.isEmpty, !self.finalizing, self.lastChange <= asked else { return }
            if let w = written, let end = w.end {
                let need = openEnding(w.text) == nil ? self.o.pause : self.o.openPause
                if let wait = holdFor(quiet: seconds - end, need: need, length: seconds) {
                    log(String(format: "ears: Parakeet still hears you (its last word %.1f s before the pause): %.1f s more", seconds - end, wait))
                    self.hold = (Date().addingTimeInterval(wait), self.lastChange)
                    return
                }
            }
            self.checked = Checked(written: written)
            self.finalizeAndSend()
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

    // An answer is over: Apple's recognizer decided that it holds words, and when it ended. With the
    // ears on, the answer's sound, from a little before its first words were heard (Apple writes them
    // late, and a talk-over is heard a few words in), is written down again by Parakeet, and its text
    // is shaped as Apple's was (refined). Answers go out in the order they ended, each once its text
    // is settled.
    func sendHeard() {
        let text = heard.trimmingCharacters(in: .whitespacesAndNewlines)
        let echo = spoken
        let isInterrupted = interruptedIn == generation
        let sound = takeSound(since: firstWordsAt?.addingTimeInterval(-earsLead), clear: false)
        let pre = checked
        clearHeard()
        guard !text.isEmpty, !isFiller(text) else { return }
        lastOut += 1
        let id = lastOut
        outbox.append((id, text, nil, nil, false))
        guard let ears else { return settle(id, nil, why: nil) }
        if let pre { // written down at the pause already
            let shaped = pre.written.flatMap { refined($0.text, echo: echo, isInterrupted: isInterrupted) }
            return settle(id, shaped, why: pre.written == nil ? "Parakeet could not write it down" : shaped == nil ? "nothing of Parakeet's words was left" : nil)
        }
        let samples = toEars(sound)
        guard !samples.isEmpty else { return settle(id, nil, why: "no sound of it was kept") }
        let seconds = Double(samples.count) / earsFormat.sampleRate
        ears.hear(samples, timeout: min(4 + seconds / 2, 15)) { [weak self] written in
            let shaped = written.flatMap { refined($0.text, echo: echo, isInterrupted: isInterrupted) }
            self?.settle(id, shaped, why: written == nil ? "Parakeet could not write it down" : shaped == nil ? "nothing of Parakeet's words was left" : nil)
        }
    }

    // One answer's text is settled (Parakeet's, or nil for Apple's): every answer settled from the
    // head of the queue goes out.
    func settle(_ id: Int, _ text: String?, why: String?) {
        guard let k = outbox.firstIndex(where: { $0.id == id }) else { return }
        outbox[k].text = text
        outbox[k].why = why
        outbox[k].isDone = true
        while let first = outbox.first, first.isDone {
            outbox.removeFirst()
            send(first.text ?? first.apple, apple: first.text == nil ? nil : first.apple, why: first.why)
        }
    }

    func send(_ text: String, apple: String?, why: String?) {
        lastSent = text
        if let apple {
            log("sent: \(text) (written down by Parakeet\(apple == text ? "" : "; Apple heard: \(apple)"))")
        } else {
            log("sent: \(text)\(why.map { " (Apple's words: \($0))" } ?? "")")
        }
        emit(["type": "utterance", "text": text])
        if o.once { finish(0) }
        refresh()
    }

    func tick() {
        pumpQueue()
        watchEcho()
        render()
        watchMicrophone()
        let nowSpeaking = isVoiceOn || pluginReads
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
                if isWatching || words(yours).isEmpty || !isTalkingOver(yours) {
                    newRequest()
                } else {
                    if heard.isEmpty { firstWordsAt = Date() }
                    heard = yours
                    lastChange = Date()
                    refresh()
                }
            }
        }
        // The words of the reply the voice plays now, for its echo (a newer reply replaces them); the
        // plugin's are read by watchEcho.
        if isVoiceOn, spokenText != voiceText {
            spokenText = voiceText
            spoken = spokenWords(Substring(voiceText))
            echoHeard = false
        }
        setMuted(paused)
        // Chatter while Claude works goes at its pause, so what comes next is read on its own.
        if isWatching, !watched.isEmpty, !finalizing, Date().timeIntervalSince(lastChange) >= o.pause {
            log("chatter while Claude works, never sent: \(watched.count) word(s)\(watchedEcho > 0 ? ", \(watchedEcho) of them the voice's echo" : "")")
            newRequest()
        }
        if let h = hold, lastChange > h.since || Date() >= h.until { hold = nil }
        if !paused, held == nil, !speaking, !finalizing, !checking, hold == nil, !heard.isEmpty, Date().timeIntervalSince(lastChange) >= pause(heard) {
            log("paused \(pauseFor.seconds)s\(pauseFor.open.map { ", left open on \"\($0)\"" } ?? "")")
            pauseReached()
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
        var live: [String: Any] = [
            "t": Int(Date().timeIntervalSince1970 * 1000),
            "mode": mode,
            "level": speaking || paused ? 0 : Double(level),
            "heard": heard,
        ]
        // For the band: listening without voice processing, so no talking over the voice.
        if running, !isPlayerReady { live["voiceProcessing"] = false }
        writeLive(live)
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
        if isWatching { return "working" }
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
        else if isWatching { icon = "🎙"; state = "Claude is working. Say stop, wait, hold on or hang on to interrupt it." }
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
        cutPluginReply("Stop in the menu")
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
// A write to the ears after they ended is an error to handle (Ears.hear), not a signal that ends this.
signal(SIGPIPE, SIG_IGN)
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
