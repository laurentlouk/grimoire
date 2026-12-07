// grimoire · tests for the screens canvas of the built site, opened in jsdom on the screens fixture app's catalog.
//   Run:  node tools/sigma/tests/screens-view.test.mjs
// Needs Sigma's dependencies (npm ci --prefix tools/sigma); skips without them.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { button, catalogOf, click, NEEDS_DEPS, openSite as openSiteOn, SCREENS_APP, SCREENS_MANIFEST, texts } from './support.mjs'

const WINDOW = { width: 402, height: 874, scale: 3, fontScale: 1 }

/** Every story paints one node owned by the sheets, so their crops exist. */
const TREE = {
  storyId: 's',
  platform: 'ios',
  window: WINDOW,
  root: {
    type: 'RCTView', testID: null, className: null, style: {}, text: null, owners: [], box: { x: 0, y: 0, width: 402, height: 874 },
    children: [{ type: 'RCTText', testID: null, className: null, style: {}, text: 'x', owners: ['GuildActionsSheet', 'ShareSheet'], box: { x: 20, y: 500, width: 360, height: 300 }, children: [] }],
  },
}

let built = null
const catalog = () => (built ??= catalogOf({ root: SCREENS_APP, manifest: SCREENS_MANIFEST, treeOf: () => TREE }))

const GUILD = 'app/(app)/guild.tsx'

const openSite = (hash) => openSiteOn(catalog(), SCREENS_MANIFEST, hash)

const frame = (doc, route) => {
  const found = [...doc.querySelectorAll('.sc-frame')].find((node) => node.querySelector('.frame-title')?.textContent?.trim() === route)
  if (!found) throw new Error(`no frame for ${route}`)
  return found
}

const type = (doc, value) => {
  const search = doc.querySelector('input[type="search"]')
  search.value = value
  search.dispatchEvent(new doc.defaultView.Event('input'))
}

const backFrom = async (doc) => {
  click(doc, frame(doc, '/guild').querySelector('a.variant-image'))
  doc.defaultView.dispatchEvent(new doc.defaultView.HashChangeEvent('hashchange'))
  await new Promise((resolve) => setTimeout(resolve, 50))
  return doc.querySelector('.story header a')
}

describe('screens canvas', { skip: NEEDS_DEPS }, () => {
  test('is the landing page, with a section per area and a frame per screen that has a story', () => {
    const doc = openSite('')
    assert.equal(doc.querySelector('nav.views a[aria-current="page"]')?.textContent, 'Screens')
    assert.deepEqual(texts(doc.querySelectorAll('.ds-level > h2')), [
      'Tabs2 screens, 1 without a story',
      'Standalone3 screens, 2 without a story',
      'Auth2 screens, 1 without a story',
      'Profile2 screens, 1 without a story',
      'Screen stories no route claims3 stories',
    ])
    assert.deepEqual(texts(doc.querySelectorAll('.sc-level .sc-frame .frame-title')), ['/  (tabs)', '/guild', '/auth/sign-up', '/profile/edit'])
    assert.equal(doc.body.textContent.includes('Board'), false)
  })

  test('lists the screens with no story as grey tags, each opening its panel', () => {
    const doc = openSite('#/screens')
    assert.deepEqual(
      [...doc.querySelectorAll('.ds-nostory')].map((node) => [node.querySelector('h3')?.textContent, texts(node.querySelectorAll('a'))]),
      [
        ['No story yet (1)', ['/chat  (tabs)']],
        ['No story yet (2)', ['/notifications', '/picker  (picker-modal)']],
        ['No story yet (1)', ['/auth/login']],
        ['No story yet (1)', ['/profile/[id]']],
      ],
    )
  })

  test('shows every variant of a screen as the whole window at its natural size, then its modals beside them', () => {
    const doc = openSite('#/screens')
    const guild = frame(doc, '/guild')
    assert.deepEqual(texts(guild.querySelectorAll('.sc-variants .variant-label')), ['Joinable', 'Locked guild'])
    assert.deepEqual(
      [...guild.querySelectorAll('.sc-variants img')].map((img) => [img.getAttribute('src'), img.getAttribute('style')]),
      [
        ['../images/guildjoinios.png', 'width:402px;height:874px'],
        ['../images/guildlockios.png', 'width:402px;height:874px'],
      ],
    )
    assert.deepEqual(
      [...guild.querySelectorAll('.sc-variants a.variant-image')].map((a) => a.getAttribute('href')),
      ['#/story/ios/screens-guild--joinable', '#/story/ios/screens-guild--locked'],
    )
    assert.deepEqual(texts(guild.querySelectorAll('.sc-modals-head')), ['Modals and sheets'])
    assert.deepEqual(texts(guild.querySelectorAll('.sc-modal-title')), ['GuildActionsSheet'])
    assert.deepEqual(texts(guild.querySelectorAll('.sc-modal .variant-label')), ['Default', 'Open'])
    const actions = catalog().components.find((c) => c.name === 'GuildActionsSheet')
    assert.deepEqual(
      [...guild.querySelectorAll('.sc-modal img')].map((img) => img.getAttribute('src')),
      (actions?.variants ?? []).map((v) => v.captures.ios?.cropImage ?? ''),
    )
    assert.deepEqual(
      [...guild.querySelectorAll('.sc-modal a.variant-image')].map((a) => a.getAttribute('href')),
      ['#/story/ios/organisms-guildactionssheet--default', '#/story/ios/organisms-guildactionssheet--open'],
    )
    assert.equal(frame(doc, '/profile/edit').querySelector('.sc-modals'), null)
  })

  test('switches platform: a variant shows what that platform captured, or why not', () => {
    const doc = openSite('#/screens')
    click(doc, button(doc, 'Android'))
    const guild = frame(doc, '/guild')
    assert.deepEqual([...guild.querySelectorAll('.sc-variants img')].map((img) => img.getAttribute('src')), ['../images/guildjoinand.png'])
    assert.deepEqual(texts(guild.querySelectorAll('.sc-variants .variant-missing')), ['Not captured: failed'])
    assert.deepEqual(texts(guild.querySelectorAll('.sc-modal .variant-missing')), ['Not captured on Android'])
    assert.deepEqual(texts(frame(doc, '/profile/edit').querySelectorAll('.variant-missing')), ['Not in this capture on Android'])
  })

  test('opens a side panel on a frame title: route, file, variants, modals and the components it uses', () => {
    const doc = openSite('#/screens')
    click(doc, frame(doc, '/guild').querySelector('.frame-title'))
    const panel = doc.querySelector('.ds-panel')
    assert.equal(panel.hidden, false)
    assert.equal(panel.querySelector('h2')?.textContent, '/guild')
    assert.deepEqual(texts(panel.querySelectorAll('.ds-panel-head .badge')), ['Standalone'])
    assert.deepEqual(texts(panel.querySelectorAll('.kv .k, .kv code')), ['Route', '/guild', 'File', 'app/(app)/guild.tsx', 'Area', 'standalone'])
    assert.deepEqual(texts(panel.querySelectorAll('.ds-section > h2')), ['Overview', 'Variants (2)', 'Modals and sheets (1)', 'Components it imports (1)', 'Components it reaches (4)'])
    assert.deepEqual(
      [...panel.querySelectorAll('.variant-row')].map((row) => texts(row.querySelectorAll('a, span'))),
      [
        ['Joinable', 'shares its components'],
        ['Locked guild', 'shares its components'],
      ],
    )
    const linksIn = (title) => {
      const section = [...panel.querySelectorAll('.ds-section')].find((node) => node.querySelector('h2')?.textContent?.startsWith(title))
      return [...(section?.querySelectorAll('a') ?? [])].map((a) => [a.textContent, a.getAttribute('href')])
    }
    assert.deepEqual(linksIn('Modals'), [
      ['GuildActionsSheet', '#/design-system?focus=components%2Forganisms%2Fguild-actions-sheet%2Fguild-actions-sheet.tsx%23GuildActionsSheet&panel=1'],
    ])
    assert.deepEqual(linksIn('Components it imports').map(([name]) => name), ['GuildPane'])
    assert.deepEqual(linksIn('Components it reaches').map(([name]) => name), ['Modal', 'GuildHeader', 'GuildActionsSheet', 'ShareSheet'])
    assert.equal(frame(doc, '/guild').classList.contains('selected'), true)
  })

  test('flags a modal route in its frame and panel, and a screen with no story in its panel', () => {
    const doc = openSite(`#/screens?focus=${encodeURIComponent('app/(app)/notifications.tsx')}&panel=1`)
    const panel = doc.querySelector('.ds-panel')
    assert.deepEqual(texts(panel.querySelectorAll('.ds-panel-head .badge')), ['Standalone', 'modal', 'no story'])
    assert.deepEqual(texts(panel.querySelectorAll('.kv code')), ['/notifications', 'app/(app)/notifications.tsx', 'standalone', 'modal'])
    assert.deepEqual(texts(panel.querySelectorAll('p.muted')), [
      'No story renders this screen yet. A screen enters the canvas as a story in .storybook/stories that renders it, and shows here after the next capture.',
    ])
  })

  test('opens straight on a screen from the hash, panel closed unless asked', () => {
    const doc = openSite(`#/screens?focus=${encodeURIComponent(GUILD)}`)
    assert.equal(doc.querySelector('.ds-panel').hidden, true)
    assert.equal(frame(doc, '/guild').classList.contains('selected'), true)
  })

  test('marks what a search finds, a tag included, and dims the rest', () => {
    const doc = openSite('#/screens')
    type(doc, 'chat')
    assert.deepEqual(texts(doc.querySelectorAll('.ds-frame.match')), ['/chat  (tabs)'])
    type(doc, 'joinable')
    assert.deepEqual(texts(doc.querySelectorAll('.ds-frame.match .frame-title')), ['/guild'])
    type(doc, '')
    assert.equal(doc.querySelectorAll('.ds-frame.match').length, 0)
  })

  test('lists the screen stories no route claims, each opening the story', () => {
    const doc = openSite('#/screens')
    const { unmatchedStories } = catalog().screens
    assert.deepEqual(
      [...doc.querySelectorAll('#sc-level-unmatched a')].map((a) => [a.textContent, a.getAttribute('href'), a.getAttribute('title')]),
      unmatchedStories.map((u) => [u.storyId, `#/story/ios/${u.storyId}`, `${u.storyFile || 'no stories file'}: ${u.reason}`]),
    )
    assert.deepEqual(unmatchedStories.map((u) => u.storyId), ['screens-either--default', 'screens-nowhere--default', 'screens-removed--default'])
  })

  test('brings a story opened from a screen back to the canvas, on the screen you were at', async () => {
    const doc = openSite(`#/screens?focus=${encodeURIComponent(GUILD)}&panel=1`)
    const back = await backFrom(doc)
    assert.equal(back?.textContent, '← Screens')
    assert.equal(back?.getAttribute('href'), `#/screens?focus=${encodeURIComponent(GUILD)}&panel=1`)
  })

  test('brings it back with the panel as you left it, and to the plain canvas when nothing was selected', async () => {
    const closed = openSite(`#/screens?focus=${encodeURIComponent(GUILD)}&panel=1`)
    click(closed, button(closed, '×'))
    assert.equal((await backFrom(closed))?.getAttribute('href'), `#/screens?focus=${encodeURIComponent(GUILD)}`)
    const plain = openSite('')
    assert.equal((await backFrom(plain))?.getAttribute('href'), '#/screens')
  })
})
