// grimoire · the review page, in the browser. `reel serve` (src/reel/serve.ts) serves it, as committed.
// Two views: the list of reels at /, and a reel's page at /reel/<id>:
//   • its video, played by chapter: a strip of its chapters, the one playing marked, and a switch that
//     pauses at the end of each chapter;
//   • each chapter's cards under it: a click on a card seeks to its moment, just past the scene's
//     fade-in, without playing (a paused video stays on it, so a note is saved at that moment), and
//     makes it what the next note is about;
//     a chapter's button seeks and plays;
//   • a note box, saved to the reel's notes.json;
//   • "keep" or "remove" on each item added without a plan line.
// It asks its own server only, and loads nothing else: no network, no outside script, font or style.
// The markup comes from pure functions (listHtml, reelHtml, notesHtml), every text escaped; the tests
// import them. The rest runs only in a browser.

/** A text as HTML: never markup. */
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

/** Seconds as m:ss; '' when not a number. */
/**
 * Where a card's click seeks: just past its moment. A scene fades in from black over 0.12 s, then its
 * heading and rows slide in, the last by about 0.7 s, so a paused video shows the scene, never the dip.
 */
export const cardMoment = (at) => at + 0.8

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

/** One card: what it says, why, where it came from, and keep or remove when it was added. */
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
${why ? `<p class="${why[0]}">${esc(why[1])}</p>` : ''}${card.missing ? `<p class="missing">${esc(card.missing)}</p>` : ''}<p class="from">${esc(from)}</p>${choices}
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

/** A reel's page: the player and its chapters, the note box, then each chapter with its cards. */
export function reelHtml(view) {
  const { chapters } = view
  const choices = view.notes?.choices ?? {}
  const timed = chapters.every((c) => typeof c.start === 'number' && typeof c.end === 'number')
  const player = view.video
    ? `<video id="video" src="${esc(view.video)}" controls preload="metadata" playsinline></video>`
    : '<div class="no-video">No MP4 in this reel\'s folder yet.</div>'
  const strip = timed && chapters.length
    ? `<div class="strip" role="group" aria-label="Chapters">${chapters.map((c, n) => `<button class="seg" type="button" data-chapter="${esc(c.id)}" data-at="${num(c.start)}" data-play="true" data-share="${num(Math.max(0.001, c.end - c.start))}" title="${n + 1}. ${esc(c.title)} · ${clock(c.start)}">${n + 1}</button>`).join('')}</div>`
    : ''
  const missing = view.missing.length ? `<ul class="missing-list">${view.missing.map((m) => `<li>${esc(m)}</li>`).join('')}</ul>` : ''
  const sections = chapters
    .map((c, n) => {
      const head = `<h2><button class="seek chapter-seek" type="button" data-chapter="${esc(c.id)}" data-at="${num(c.start)}" data-play="true"${typeof c.start === 'number' ? '' : ' disabled'}><span class="n">${n + 1}</span>${esc(c.title)}</button>${typeof c.start === 'number' ? `<span class="span">${clock(c.start)}–${clock(c.end)}</span>` : ''}</h2>`
      const cards = c.cards.length ? c.cards.map((card) => cardHtml(card, c, choices[card.id])).join('\n') : '<p class="none">No card in this chapter.</p>'
      return `<section class="chapter" data-chapter="${esc(c.id)}" data-start="${num(c.start)}" data-end="${num(c.end)}">\n${head}\n${cards}\n</section>`
    })
    .join('\n')
  return `<header class="bar"><a class="back" href="/">← Reels</a><h1>${esc(view.title)}</h1><span class="id">${esc(view.id)}</span></header>
<div class="reel">
<aside class="side">
<div class="player">${player}${strip}<p class="now" id="now" aria-live="polite"></p>
${view.video && timed ? '<label class="stop"><input type="checkbox" id="stop"> Pause at the end of each chapter</label>' : ''}</div>
<section class="notes" aria-label="Notes">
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
  for (const seg of app.querySelectorAll('.seg')) seg.style.flexGrow = seg.dataset.share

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

  // played by chapter: the one playing marked, and a pause at its end when asked
  const spans = view.chapters.filter((c) => typeof c.start === 'number')
  const chapterAt = (t) => spans.findIndex((c, n) => t >= c.start && (t < c.end || n === spans.length - 1))
  let current = -1
  let pausedAtEnd = false
  const mark = (t) => {
    const n = chapterAt(t)
    const c = spans[n]
    const pause = pausedAtEnd ? ' · paused at the chapter\'s end: play goes on with this one' : ''
    $('#now').textContent = c ? `Chapter ${n + 1} of ${spans.length} · ${c.title} · ${clock(t)}${view.seconds ? ` of ${clock(view.seconds)}` : ''}${pause}` : ''
    if (n === current) return
    current = n
    for (const el of app.querySelectorAll('.chapter.current, .seg.current')) el.classList.remove('current')
    if (!c) return
    app.querySelector(`.seg[data-chapter="${CSS.escape(c.id)}"]`)?.classList.add('current')
    const section = app.querySelector(`.chapter[data-chapter="${CSS.escape(c.id)}"]`)
    section?.classList.add('current')
    if (video && !video.paused) section?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }
  if (video) {
    let last = 0
    const watch = () => {
      const t = video.currentTime
      const c = spans[chapterAt(last)]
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
    const card = target.closest('article.card')
    if (card) {
      const chapter = view.chapters.find((c) => c.id === card.dataset.chapter)
      const item = chapter?.cards.find((c) => c.id === card.dataset.card)
      setAbout({ card: card.dataset.card, label: item ? item.text : card.dataset.card })
      seek(cardMoment(Number.parseFloat(card.dataset.at)), false)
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
