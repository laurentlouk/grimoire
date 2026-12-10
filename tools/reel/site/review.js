// grimoire · the review page, in the browser. `reel serve` (src/reel/serve.ts) serves it, as committed.
// Two views: the list of reels at /, and a reel's page at /reel/<id>:
//   • its video, and under it a timeline: a mark per chapter, the one playing lit, and a picture of
//     the moment under the pointer, cut with CSS from the render's thumbnail sheet (a reel rendered
//     before the sheet shows its marks alone). A click on the timeline goes to that moment. A switch
//     pauses at the end of each chapter;
//   • its transcript beside it: the sentence being said lit, and a click goes to it;
//   • the keys (KEYS): Space plays or pauses, ← and → move 5 s, [ and ] go to the chapter before or
//     after, N goes to the note box. No key acts while a text field has focus: it goes to the field;
//   • a link per chapter, /reel/<id>#<chapter id>: it opens the page paused at the chapter's start.
//     An unknown chapter opens at the start, and the page says so;
//   • each chapter's cards under it: a click on a card seeks to its scene's settled moment without
//     playing (a paused video stays on it, so a note is saved at that moment), and makes it what the
//     next note is about; a chapter's button seeks and plays. A card shows its pictures (a screen's
//     before and after, A and B, a drawing today and with the change), and the cards with a picture
//     come first in their chapter;
//   • a note box, saved to the reel's notes.json;
//   • "keep" or "remove" on each item added without a plan line.
// It asks its own server only, and loads nothing else: no network, no outside script, font or style.
// The markup comes from pure functions (listHtml, reelHtml, timelineHtml, transcriptHtml, notesHtml),
// every text escaped. So do the keys' actions, the chapter links and the sheet's pictures (keyAction,
// chapterJump, linkTarget, thumbAt). The tests import them. The rest runs only in a browser.

/** A text as HTML: never markup. */
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

/** Seconds as m:ss; '' when not a number. */
export function clock(sec) {
  if (typeof sec !== 'number' || !Number.isFinite(sec)) return ''
  const s = Math.max(0, Math.floor(sec))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? String(v) : '')
const when = (iso) => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}
/** A chapter the video holds: it has its start and its end in the render report. */
const timed = (c) => typeof c.start === 'number' && typeof c.end === 'number'
/** How long the video is: the render report's seconds, else its last chapter's end. */
const lengthOf = (view) => view.seconds ?? view.chapters.filter(timed).at(-1)?.end ?? null

/** How early a moment still counts as reached, in seconds: a seek may land a hair before the second asked. */
const EARLY = 0.001

/** A card's tone, by its group: what went wrong in red, what was added in violet, a gap muted. */
// video out's groups, then video in's (shared, doors); a recommendation and B's runner-up keep their own tone
const TONES = { got: 'green', run: 'mute', screens: 'mute', built: 'slate', plan: 'amber', well: 'green', wrong: 'red', added: 'violet', hard: 'amber', quality: 'slate', bill: 'slate', call: 'red', shared: 'green', doors: 'red' }
const KIND_TONES = { open: 'red', recommendation: 'amber', 'runner-up': 'violet' }
const toneOf = (card) => (card.missing ? 'mute' : (KIND_TONES[card.kind] ?? TONES[card.group] ?? 'slate'))

/** The list of reels. */
export function listHtml({ dir, reels }) {
  const rows = reels
    .map((r) => {
      const meta = [esc(r.id), r.video === null ? 'no video yet' : r.seconds !== null ? clock(r.seconds) : esc(r.video), plural(r.chapters, 'chapter'), plural(r.cards, 'card'), plural(r.notes, 'note'), r.choices ? `${r.choices} kept or removed` : '']
      return `<li><a href="/reel/${encodeURIComponent(r.id)}"><b class="title">${esc(r.title)}</b><span class="meta">${meta.filter(Boolean).join(' · ')}</span><time datetime="${esc(r.updated)}">${esc(when(r.updated))}</time></a></li>`
    })
    .join('')
  const body = reels.length ? `<ul class="reels">${rows}</ul>` : '<p class="empty">No reel yet. <code>reel facts in</code>, <code>reel facts out</code> and <code>reel render</code> write them to this folder.</p>'
  return `<header class="bar"><h1>Reels</h1><p class="path">${esc(dir)}</p></header><main class="list">${body}</main>`
}

/** A card with a picture: one the server gave an address, or one it says is missing. */
const hasPictures = (card) => Array.isArray(card.pictures) && card.pictures.length > 0

/**
 * A card's pictures, each with its label under it. Only this server's own addresses are shown; a
 * picture the reel's folder lacks says so in its place.
 */
export function picturesHtml(card) {
  if (!hasPictures(card)) return ''
  const one = (p) => {
    const url = typeof p.url === 'string' && p.url.startsWith('/api/reels/') ? p.url : null
    const body = url ? `<img src="${esc(url)}" alt="${esc(p.alt ?? p.label)}" loading="lazy">` : `<p class="pic-missing">${esc(p.missing ?? "not in the reel's folder")}</p>`
    return `<figure class="pic pic-${p.kind === 'drawing' ? 'drawing' : 'screen'}">${body}<figcaption>${esc(p.label)}</figcaption></figure>`
  }
  return `<div class="pictures">${card.pictures.map(one).join('')}</div>`
}

/** One card: what it says, its pictures, why, where it came from, and keep or remove when it was added. */
function cardHtml(card, chapter, choice) {
  const why = card.cause ? ['why', card.cause] : card.detail ? ['detail', card.detail] : null
  const from = [card.task ? `task ${card.task}` : '', card.from ? `from ${card.from}` : '', card.scene ? `in the video` : 'on this page only'].filter(Boolean).join(' · ')
  const pressed = (c) => (choice?.choice === c ? 'true' : 'false')
  const choices = card.keepable
    ? `<div class="choices">${['keep', 'remove'].map((c) => `<button class="choice" data-card="${esc(card.id)}" data-choice="${c}" aria-pressed="${pressed(c)}" type="button">${c === 'keep' ? 'Keep' : 'Remove'}</button>`).join('')}</div>`
    : ''
  const state = choice ? ` chosen-${esc(choice.choice)}` : ''
  return `<article class="card tone-${toneOf(card)}${card.missing ? ' is-missing' : ''}${state}" data-card="${esc(card.id)}" data-chapter="${esc(chapter.id)}" data-at="${num(card.at)}">
<button class="card-seek" type="button"${card.at === null ? ' disabled' : ''}><span class="time">${clock(card.at)}</span><span class="text">${esc(card.text)}</span></button>
${picturesHtml(card)}${why ? `<p class="${why[0]}">${esc(why[1])}</p>` : ''}${card.missing ? `<p class="missing">${esc(card.missing)}</p>` : ''}<p class="from">${esc(from)}</p>${choices}
</article>`
}

/** The saved notes, oldest first; an entry of notes.json that is not a note (typed by hand) is passed over. */
export function notesHtml(doc) {
  const notes = doc.notes.filter((n) => typeof n === 'object' && n !== null && !Array.isArray(n))
  if (!notes.length) return '<li class="none">No note yet.</li>'
  return notes
    .map((n) => {
      const at = typeof n.moment === 'number' ? `<button class="seek moment" type="button" data-at="${num(n.moment)}">${clock(n.moment)}</button>` : ''
      return `<li data-note="${esc(n.id)}">${at}<span class="text">${esc(n.text)}</span>${n.about ? `<span class="about">on ${esc(n.about)}</span>` : ''}</li>`
    })
    .join('')
}

/**
 * The timeline under the video: a mark per chapter the video holds, its place and width in % of the
 * video (the page sets them: its policy allows no inline style), and the playhead. The preview shows
 * the moment under the pointer: a picture when the reel has a thumbnail sheet, its time and its
 * chapter. '' when no chapter has its times.
 */
export function timelineHtml(view) {
  const seconds = lengthOf(view)
  const spans = view.chapters.filter(timed)
  if (!spans.length || !seconds) return ''
  const share = (v) => Number(((v / seconds) * 100).toFixed(3))
  const marks = spans
    .map((c) => {
      const n = view.chapters.indexOf(c) + 1
      return `<button class="mark" type="button" data-chapter="${esc(c.id)}" data-start="${num(c.start)}" data-end="${num(c.end)}" data-left="${num(share(c.start))}" data-width="${num(share(c.end - c.start))}"><span class="n">${n}</span><span class="label">${esc(c.title)}</span></button>`
    })
    .join('')
  const picture = view.thumbs ? '<span class="thumb" id="thumb"></span>' : ''
  return `<div class="timeline" id="timeline" data-seconds="${num(seconds)}"><div class="track" id="track" role="group" aria-label="The timeline: a picture of the moment under the pointer, and a click goes to it">${marks}<span class="playhead" id="playhead"></span></div><div class="preview" id="preview" hidden>${picture}<span class="at" id="preview-at"></span><span class="title" id="preview-title"></span></div></div>`
}

/** A text inside a CSS string: a quote, a backslash or a line break as its escape. */
const cssString = (s) => String(s).replace(/["\\\n\r\f]/g, (c) => `\\${c.charCodeAt(0).toString(16)} `)

/** The thumbnail sheet as a picture's CSS: the sheet itself, its whole size, and one picture's box. */
export function sheetStyle(thumbs) {
  return { backgroundImage: `url("${cssString(thumbs.url)}")`, backgroundSize: `${thumbs.columns * thumbs.width}px ${thumbs.height * thumbs.rows}px`, width: `${thumbs.width}px`, height: `${thumbs.height}px` }
}

/**
 * The sheet's picture of the moment `t`: the latest one taken at or before it, never past the sheet's
 * last. Its index, and the background position that cuts it from the sheet. Null with no sheet.
 */
export function thumbAt(thumbs, t) {
  if (!thumbs || !Number.isFinite(t)) return null
  const index = Math.min(thumbs.count - 1, Math.max(0, Math.floor(t / thumbs.every)))
  const x = (index % thumbs.columns) * thumbs.width
  const y = Math.floor(index / thumbs.columns) * thumbs.height
  return { index, position: `${-x}px ${-y}px` }
}

/**
 * The transcript, beside the video: each sentence at its moment, a click on it goes there. Each
 * chapter's title above its sentences, and the speaker when the speaker changes. '' when nothing is said.
 */
export function transcriptHtml(view) {
  const lines = view.transcript ?? []
  if (!lines.length) return ''
  let chapter
  let who
  const items = lines.map((l, k) => {
    const title = l.chapter !== chapter ? view.chapters.find((c) => c.id === l.chapter)?.title : undefined
    const head = title === undefined ? '' : `<li class="from">${esc(title)}</li>`
    const speaker = l.persona && (l.persona !== who || head) ? `<span class="who">${esc(l.persona)}</span>` : ''
    chapter = l.chapter
    who = l.persona
    return `${head}<li><button class="line" type="button" data-line="${k}" data-at="${num(l.start)}" data-end="${num(l.end)}"><span class="time">${clock(l.start)}</span>${speaker}<span class="text">${esc(l.text)}</span></button></li>`
  })
  return `<section class="transcript" aria-label="Transcript"><h2>Transcript</h2><ol class="lines" id="lines">${items.join('')}</ol></section>`
}

/**
 * The sentence being said at `t`: the index of the last one begun, while it lasts (one with no end
 * lasts until the next begins); -1 between two, before the first and after the last.
 */
export function lineAt(lines, t) {
  let at = -1
  lines.forEach((l, k) => {
    if (l.start <= t + EARLY) at = k
  })
  if (at < 0) return -1
  const l = lines[at]
  const end = typeof l.end === 'number' ? l.end : (lines[at + 1]?.start ?? Infinity)
  return t < end ? at : -1
}

/** The keys of a reel's page, and what each does. */
export const KEYS = Object.freeze({ ' ': 'play', ArrowLeft: 'back', ArrowRight: 'forward', '[': 'previous', ']': 'next', n: 'note', N: 'note' })
/** How far ← and → move, in seconds. */
export const STEP = 5
/** The keys as the page names them, under the video. */
const KEYS_HINT = '<p class="keys"><kbd>Space</kbd> plays or pauses · <kbd>←</kbd> <kbd>→</kbd> 5 s · <kbd>[</kbd> <kbd>]</kbd> chapters · <kbd>N</kbd> the note box</p>'

/** An input's types that take typing; any other (a checkbox, a button) takes no key of KEYS. */
const TYPED = new Set(['', 'text', 'search', 'email', 'url', 'tel', 'password', 'number', 'date', 'datetime-local', 'month', 'time', 'week'])
const typing = (el) => !!el && (el.isContentEditable === true || /^(TEXTAREA|SELECT)$/i.test(el.tagName ?? '') || (/^INPUT$/i.test(el.tagName ?? '') && TYPED.has(String(el.type ?? '').toLowerCase())))

/**
 * What a key pressed on a reel's page does: an action of KEYS, or null. None acts while a text field
 * (the note box) has focus, nor with ⌘, Ctrl or Alt held, so the browser keeps its own keys. A key
 * held down repeats ← and → only.
 */
export function keyAction({ key, target, metaKey = false, ctrlKey = false, altKey = false, repeat = false }) {
  if (metaKey || ctrlKey || altKey || typing(target)) return null
  const action = Object.hasOwn(KEYS, key) ? KEYS[key] : null
  return repeat && action !== 'back' && action !== 'forward' ? null : action
}

/** The chapter playing at `t`: the index of the last one begun, among those with a start; -1 before the first. */
export function chapterAt(chapters, t) {
  let at = -1
  chapters.forEach((c, n) => {
    if (typeof c.start === 'number' && c.start <= t + EARLY) at = n
  })
  return at
}

/**
 * Where [ (`step` -1) and ] (`step` 1) go from `t`: the chapter before or after the one playing,
 * among those the video holds. The first chapter's previous is its own start; past the last, null.
 */
export function chapterJump(chapters, t, step) {
  const spans = chapters.filter(timed)
  const to = chapterAt(spans, t) + step
  return to >= spans.length ? null : (spans[Math.max(0, to)] ?? null)
}

/**
 * Where a link to a chapter opens the page (`hash`, as location.hash gives it): `#<chapter id>`, its id
 * encoded, opens paused at the chapter's start. A chapter the video does not hold opens at the start,
 * and `say` says so. Null with no chapter named.
 */
export function linkTarget(chapters, hash) {
  const raw = String(hash ?? '').replace(/^#/, '')
  if (!raw) return null
  let id = raw
  try {
    id = decodeURIComponent(raw)
  } catch {
    // not encoded: the id as it is
  }
  const c = chapters.find((x) => x.id === id && timed(x))
  return c ? { at: c.start, chapter: c.id, say: null } : { at: 0, chapter: null, say: `No chapter "${id}" in this reel's video: it opens at the start.` }
}

/** A reel's page: the player, its timeline, its transcript and the note box, then each chapter with its cards. */
export function reelHtml(view) {
  const { chapters } = view
  const choices = view.notes?.choices ?? {}
  const anyTimed = chapters.some(timed)
  const player = view.video
    ? `<video id="video" src="${esc(view.video)}" controls preload="metadata" playsinline></video>`
    : '<div class="no-video">No MP4 in this reel\'s folder yet.</div>'
  const missing = view.missing.length ? `<ul class="missing-list">${view.missing.map((m) => `<li>${esc(m)}</li>`).join('')}</ul>` : ''
  const sections = chapters
    .map((c, n) => {
      const link = timed(c) ? `<a class="link-to" href="${esc(`/reel/${encodeURIComponent(view.id)}#${encodeURIComponent(c.id)}`)}" title="A link to this chapter: it opens the page paused here">link</a>` : ''
      const head = `<h2><button class="seek chapter-seek" type="button" data-chapter="${esc(c.id)}" data-at="${num(c.start)}" data-play="true"${typeof c.start === 'number' ? '' : ' disabled'}><span class="n">${n + 1}</span>${esc(c.title)}</button>${typeof c.start === 'number' ? `<span class="span">${clock(c.start)}–${clock(c.end)}</span>` : ''}${link}</h2>`
      // a chapter that has a picture shows it first: the cards with one, then the rest, each in its order
      const ordered = [...c.cards.filter(hasPictures), ...c.cards.filter((card) => !hasPictures(card))]
      const cards = ordered.length ? ordered.map((card) => cardHtml(card, c, choices[card.id])).join('\n') : '<p class="none">No card in this chapter.</p>'
      return `<section class="chapter" data-chapter="${esc(c.id)}" data-start="${num(c.start)}" data-end="${num(c.end)}">\n${head}\n${cards}\n</section>`
    })
    .join('\n')
  const transcript = transcriptHtml(view)
  return `<header class="bar"><a class="back" href="/">← Reels</a><h1>${esc(view.title)}</h1><span class="id">${esc(view.id)}</span></header>
<div class="reel">
<aside class="side">
<div class="player">${player}${timelineHtml(view)}<p class="now" id="now" aria-live="polite"></p><p class="linked" id="linked" role="status" hidden></p>${view.video ? KEYS_HINT : ''}
${view.video && anyTimed ? '<label class="stop"><input type="checkbox" id="stop"> Pause at the end of each chapter</label>' : ''}</div>
${transcript ? `${transcript}\n` : ''}<section class="notes" aria-label="Notes">
<h2>Notes</h2>
<p class="on">On <b id="about">the whole video</b> <button id="about-clear" class="link" type="button" hidden>the whole video instead</button></p>
<textarea id="note" rows="4" maxlength="4000" placeholder="What should change? ⌘↩ or Ctrl↩ saves it."></textarea>
<div class="row"><button id="save" type="button">Save the note</button><span id="status" role="status"></span></div>
<ol id="notes-list" class="notes-list">${notesHtml(view.notes)}</ol>
</section>
</aside>
<main class="chapters">${missing}
${sections}
</main>
</div>`
}

// ── in the browser ──

async function ask(url, body) {
  const init = body === undefined ? { headers: { accept: 'application/json' } } : { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(body) }
  const res = await fetch(url, init)
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || `the server answered ${res.status}`)
  return data
}

async function openList(app) {
  document.title = 'Reels · grimoire'
  app.innerHTML = listHtml(await ask('/api/reels'))
}

/** Scrolls `box` so that `el`, inside it, is in view, a third of the way down; the page itself does not move. */
function keepInView(box, el) {
  const top = el.offsetTop
  if (top < box.scrollTop || top + el.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = Math.max(0, top - box.clientHeight / 3)
}

async function openReel(app, id) {
  const base = `/api/reels/${encodeURIComponent(id)}`
  const view = await ask(base)
  document.title = `${view.title} · reels`
  app.innerHTML = reelHtml(view)
  const $ = (sel) => app.querySelector(sel)
  const video = $('#video')
  const note = $('#note')
  const status = $('#status')
  const say = (text, bad = false) => {
    status.textContent = text
    status.classList.toggle('bad', bad)
  }
  const spans = view.chapters.filter(timed)
  const seconds = lengthOf(view)
  const lines = view.transcript ?? []

  // the timeline: each mark at its share of the video, and the sheet behind the preview's picture
  for (const m of app.querySelectorAll('.mark')) {
    m.style.left = `${m.dataset.left}%`
    m.style.width = `${m.dataset.width}%`
  }
  const track = $('#track')
  const preview = $('#preview')
  const thumb = $('#thumb')
  if (thumb && view.thumbs) Object.assign(thumb.style, sheetStyle(view.thumbs))

  // what the next note is about: a card, a chapter, or the whole video
  let about = null
  const setAbout = (next) => {
    about = next
    for (const el of app.querySelectorAll('.card.selected')) el.classList.remove('selected')
    if (next?.card) app.querySelector(`.card[data-card="${CSS.escape(next.card)}"]`)?.classList.add('selected')
    $('#about').textContent = next ? next.label : 'the whole video'
    $('#about-clear').hidden = !next
  }
  // to a moment; `play` (a chapter's button) plays from there, else a paused video stays paused
  const seek = (at, play) => {
    if (!video || !Number.isFinite(at)) return
    video.currentTime = at
    if (play) void video.play().catch(() => {})
  }

  // played by chapter: the chapter playing lit on the timeline and in the list, the sentence said lit
  // in the transcript, and a pause at a chapter's end when asked
  let current = -1
  let saying = -1
  let pausedAtEnd = false
  const playhead = $('#playhead')
  const linesBox = $('#lines')
  const mark = (t) => {
    const n = chapterAt(spans, t)
    const c = spans[n]
    const pause = pausedAtEnd ? ' · paused at the chapter\'s end: play goes on with this one' : ''
    $('#now').textContent = c ? `Chapter ${n + 1} of ${spans.length} · ${c.title} · ${clock(t)}${seconds ? ` of ${clock(seconds)}` : ''}${pause}` : ''
    if (playhead && seconds) playhead.style.left = `${Math.min(100, Math.max(0, (t / seconds) * 100))}%`
    const k = lineAt(lines, t)
    if (k !== saying) {
      saying = k
      for (const el of app.querySelectorAll('.line.said')) {
        el.classList.remove('said')
        el.removeAttribute('aria-current')
      }
      const el = k >= 0 ? app.querySelector(`.line[data-line="${k}"]`) : null
      el?.classList.add('said')
      el?.setAttribute('aria-current', 'true')
      // the transcript follows, unless the pointer is in it
      if (el && linesBox && !linesBox.matches(':hover')) keepInView(linesBox, el)
    }
    if (n === current) return
    current = n
    for (const el of app.querySelectorAll('.chapter.current, .mark.current')) el.classList.remove('current')
    if (!c) return
    app.querySelector(`.mark[data-chapter="${CSS.escape(c.id)}"]`)?.classList.add('current')
    const section = app.querySelector(`.chapter[data-chapter="${CSS.escape(c.id)}"]`)
    section?.classList.add('current')
    if (video && !video.paused) section?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }
  if (video) {
    let last = 0
    const watch = () => {
      const t = video.currentTime
      const c = spans[chapterAt(spans, last)]
      if ($('#stop')?.checked && !video.paused && c && last < c.end && t >= c.end - 0.03 && c !== spans.at(-1)) {
        // the chapter is over: pause on the next one's start, so play goes on from there
        video.pause()
        pausedAtEnd = true
        video.currentTime = c.end
        last = c.end
        mark(c.end)
      } else {
        last = t
        mark(t)
      }
      if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(watch)
    }
    if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(watch)
    video.addEventListener('timeupdate', () => {
      if (!video.requestVideoFrameCallback) watch()
    })
    video.addEventListener('play', () => {
      pausedAtEnd = false
    })
    video.addEventListener('seeked', () => {
      last = video.currentTime
      mark(last)
    })
    mark(0)
  }

  // the moment under the pointer, on the timeline: its picture, its time and its chapter
  const momentOf = (e) => {
    const r = track.getBoundingClientRect()
    return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * seconds
  }
  if (track && preview && seconds) {
    track.addEventListener('pointermove', (e) => {
      const t = momentOf(e)
      const picture = thumbAt(view.thumbs, t)
      if (thumb && picture) thumb.style.backgroundPosition = picture.position
      $('#preview-at').textContent = clock(t)
      $('#preview-title').textContent = spans[chapterAt(spans, t)]?.title ?? ''
      preview.hidden = false
      // centred on the pointer, inside the timeline's width
      const width = track.getBoundingClientRect().width
      const half = preview.offsetWidth / 2
      preview.style.left = `${Math.min(Math.max(half, e.clientX - track.getBoundingClientRect().left), Math.max(half, width - half))}px`
    })
    track.addEventListener('pointerleave', () => {
      preview.hidden = true
    })
  }

  // a link to a chapter: paused at its start; an unknown one at the start, and the page says so
  const linked = $('#linked')
  const follow = (hash) => {
    const to = linkTarget(view.chapters, hash)
    if (!to) return
    linked.textContent = to.say ?? ''
    linked.hidden = !to.say
    if (video) {
      video.pause()
      seek(to.at, false)
    }
    mark(to.at)
    if (to.chapter) app.querySelector(`.chapter[data-chapter="${CSS.escape(to.chapter)}"]`)?.scrollIntoView({ block: 'start' })
  }
  follow(location.hash)
  window.addEventListener('hashchange', () => follow(location.hash))

  // the keys (KEYS); none while a text field has focus
  const actions = {
    play: () => (video.paused ? void video.play().catch(() => {}) : video.pause()),
    back: () => seek(Math.max(0, video.currentTime - STEP), false),
    forward: () => seek(Math.min(Number.isFinite(video.duration) ? video.duration : (seconds ?? Infinity), video.currentTime + STEP), false),
    previous: () => seek(chapterJump(spans, video.currentTime, -1)?.start, false),
    next: () => seek(chapterJump(spans, video.currentTime, 1)?.start, false),
    note: () => note.focus(),
  }
  document.addEventListener('keydown', (e) => {
    const action = keyAction(e)
    if (!action || (!video && action !== 'note')) return
    e.preventDefault()
    actions[action]()
  })

  app.addEventListener('click', async (e) => {
    const target = e.target instanceof Element ? e.target : null
    if (!target) return
    const choice = target.closest('button.choice')
    if (choice) {
      const card = choice.dataset.card
      const was = choice.getAttribute('aria-pressed') === 'true'
      try {
        const res = await ask(`${base}/choices`, { card, choice: was ? null : choice.dataset.choice })
        view.notes = res.notes
        const now = res.notes.choices[card]?.choice ?? null
        const el = choice.closest('.card')
        el.classList.remove('chosen-keep', 'chosen-remove')
        if (now) el.classList.add(`chosen-${now}`)
        for (const b of el.querySelectorAll('button.choice')) b.setAttribute('aria-pressed', String(b.dataset.choice === now))
        say(now ? `${now === 'keep' ? 'Kept' : 'To be removed'}: saved to notes.json` : 'Choice taken back')
      } catch (error) {
        say(error.message, true)
      }
      return
    }
    // the timeline: the moment under the pointer; a mark chosen from the keyboard, its chapter's start
    if (track && target.closest('#track')) {
      const chosen = target.closest('.mark')
      seek(e.detail === 0 && chosen ? Number.parseFloat(chosen.dataset.start) : momentOf(e), false)
      return
    }
    const card = target.closest('article.card')
    if (card) {
      const chapter = view.chapters.find((c) => c.id === card.dataset.chapter)
      const item = chapter?.cards.find((c) => c.id === card.dataset.card)
      setAbout({ card: card.dataset.card, label: item ? item.text : card.dataset.card })
      seek(Number.parseFloat(card.dataset.at), false)
      return
    }
    const seeker = target.closest('button[data-at]')
    if (seeker) {
      if (seeker.dataset.chapter) {
        const chapter = view.chapters.find((c) => c.id === seeker.dataset.chapter)
        setAbout({ chapter: seeker.dataset.chapter, label: `the chapter ${chapter?.title ?? seeker.dataset.chapter}` })
      }
      seek(Number.parseFloat(seeker.dataset.at), seeker.dataset.play === 'true')
      return
    }
    if (target.closest('#about-clear')) setAbout(null)
  })

  const save = async () => {
    const text = note.value.trim()
    if (!text) return say('Write the note first.', true)
    const body = { text, moment: video ? Math.round(video.currentTime * 1000) / 1000 : null, ...(about?.card ? { card: about.card } : about?.chapter ? { chapter: about.chapter } : {}) }
    $('#save').disabled = true
    try {
      const res = await ask(`${base}/notes`, body)
      view.notes = res.notes
      $('#notes-list').innerHTML = notesHtml(res.notes)
      note.value = ''
      say(`Saved as ${res.note.id}, in notes.json`)
    } catch (error) {
      say(error.message, true)
    } finally {
      $('#save').disabled = false
    }
  }
  $('#save').addEventListener('click', save)
  note.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault()
      void save()
    }
  })
}

function boot() {
  const app = document.getElementById('app')
  // any failure is shown, a reel id that does not decode too: the page never stays on "Loading…"
  new Promise((ok) => {
    const m = /^\/reel\/([^/]+)\/?$/.exec(location.pathname)
    ok(m ? openReel(app, decodeURIComponent(m[1])) : openList(app))
  }).catch((error) => {
    app.innerHTML = `<header class="bar"><a class="back" href="/">← Reels</a><h1>This page could not load</h1></header><p class="error">${esc(error.message)}</p>`
  })
}

if (typeof document !== 'undefined') boot()
