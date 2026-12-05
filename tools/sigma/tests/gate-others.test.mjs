// grimoire · tests for the other open PRs (spec D12): `gh` lists the repo's open PRs, their changed
// files are mapped to the states and components they reach through the imports, and what cannot be
// read (a fork's PR, gh missing or signed out) is skipped with a note. gh is always a fake here.
//   Run:  node tools/sigma/tests/gate-others.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FIXTURE_APP, FIXTURE_MANIFEST, NEEDS_DEPS, catalogOf, fixtureConfig, sigma } from './support.mjs'

const PREFIX = 'tools/sigma/tests/fixtures/app/'
const GH_ARGS = ['pr', 'list', '--state', 'open', '--limit', '200', '--json', 'number,title,url,headRefName,isCrossRepository,files']

const pr = (number, head, files, rest = {}) => ({ number, title: `PR ${number}`, url: `https://github.example/acme/app/pull/${number}`, headRefName: head, isCrossRepository: false, files: files.map((file) => ({ path: file, additions: 1, deletions: 0 })), ...rest })

const fakeGh = (answer, calls = []) => async (args, cwd) => {
  calls.push({ args, cwd })
  return answer
}

test("the repo's open PRs are listed with gh, the current branch's own left out, a fork's skipped with a note", async () => {
  const calls = []
  const answer = { code: 0, stdout: JSON.stringify([pr(12, 'pill-padding', [`${PREFIX}components/atoms/pill/pill.tsx`, 'README.md']), pr(13, 'from-fork', ['x.ts'], { isCrossRepository: true }), pr(14, 'current', ['y.ts'])]), stderr: '', missing: false }
  const listed = await sigma.listOpenPrs({ gh: fakeGh(answer, calls), cwd: '/repo', branch: 'current' })
  assert.deepEqual(calls, [{ args: GH_ARGS, cwd: '/repo' }])
  assert.deepEqual(listed, {
    prs: [{ number: 12, title: 'PR 12', url: 'https://github.example/acme/app/pull/12', head: 'pill-padding', files: [`${PREFIX}components/atoms/pill/pill.tsx`, 'README.md'] }],
    skipped: ['#13 comes from a fork: its changes were not read'],
  })
})

test('gh missing, signed out or answering nonsense lists nothing, with a note saying why', async () => {
  assert.deepEqual(await sigma.listOpenPrs({ gh: fakeGh({ code: null, stdout: '', stderr: '', missing: true }), cwd: '/repo', branch: 'x' }), { prs: [], skipped: ['gh is not installed: other open PRs were not listed'] })
  assert.deepEqual(await sigma.listOpenPrs({ gh: fakeGh({ code: 4, stdout: '', stderr: 'To get started with GitHub CLI, please run:  gh auth login\nmore', missing: false }), cwd: '/repo', branch: 'x' }), {
    prs: [],
    skipped: ['gh could not list the open PRs (exit 4): To get started with GitHub CLI, please run:  gh auth login'],
  })
  assert.deepEqual(await sigma.listOpenPrs({ gh: fakeGh({ code: 0, stdout: 'not json', stderr: '', missing: false }), cwd: '/repo', branch: 'x' }), { prs: [], skipped: ['gh answered something other than a list of PRs: other open PRs were not listed'] })
})

test("each PR's changed files, from the repo root, are mapped to the app's states and components they reach; a PR that reaches none gets no badge", { skip: NEEDS_DEPS }, () => {
  const catalog = catalogOf({ root: FIXTURE_APP, manifest: FIXTURE_MANIFEST })
  const record = sigma.othersFor({
    app: 'mobile',
    root: FIXTURE_APP,
    prefix: PREFIX,
    layout: fixtureConfig(),
    catalog,
    manifest: FIXTURE_MANIFEST,
    listed: {
      prs: [
        { number: 12, title: 'Pill padding', url: 'https://github.example/acme/app/pull/12', head: 'pill-padding', files: [`${PREFIX}components/atoms/pill/pill.tsx`, 'README.md'] },
        { number: 15, title: 'Docs', url: 'https://github.example/acme/app/pull/15', head: 'docs', files: ['docs/x.md', `${PREFIX}utils/level-art.ts`] },
      ],
      skipped: ['#13 comes from a fork: its changes were not read'],
    },
    branch: 'current',
    at: '2026-12-04T10:00:00.000Z',
  })
  assert.deepEqual(record, {
    version: 1,
    app: 'mobile',
    branch: 'current',
    at: '2026-12-04T10:00:00.000Z',
    prs: [
      {
        number: 12,
        title: 'Pill padding',
        url: 'https://github.example/acme/app/pull/12',
        head: 'pill-padding',
        files: ['components/atoms/pill/pill.tsx'],
        states: [
          { id: 'atoms-pill--time', platforms: ['ios', 'android'] },
          { id: 'atoms-pill--xp', platforms: ['ios'] },
          { id: 'molecules-toggletabs--first-active', platforms: ['ios'] },
        ],
        components: ['components/atoms/pill/pill.tsx#Pill', 'components/molecules/toggle-tabs/toggle-tabs.tsx#ToggleTabs', 'components/organisms/feed/feed.tsx#Feed', 'components/organisms/feed/feed.tsx#FeedItem'],
      },
    ],
    skipped: ['#13 comes from a fork: its changes were not read'],
  })
})

test('what the current branch shares with other open PRs: per PR, the states and components both reach', () => {
  const others = {
    version: 1,
    app: 'mobile',
    branch: 'current',
    at: '2026-12-04T10:00:00.000Z',
    prs: [
      { number: 12, title: 'Pill padding', url: 'u12', head: 'a', files: [], states: [{ id: 's1', platforms: ['ios'] }, { id: 's2', platforms: ['ios'] }], components: ['c1', 'c2'] },
      { number: 15, title: 'Other', url: 'u15', head: 'b', files: [], states: [{ id: 's9', platforms: ['ios'] }], components: ['c9'] },
    ],
    skipped: [],
  }
  assert.deepEqual(sigma.sharedWithOthers({ states: ['s2', 's3'], components: ['c1'] }, others), [{ number: 12, title: 'Pill padding', url: 'u12', states: ['s2'], components: ['c1'] }])
  assert.deepEqual(
    sigma.sharedWarning('mobile', [{ number: 12, title: 'Pill padding', url: 'u12', states: ['s2'], components: ['c1'] }]),
    'warning (not blocking): mobile shares with other open PRs:\n  #12 Pill padding (u12): states s2; components c1\n',
  )
  assert.equal(sigma.sharedWarning('mobile', []), '')
})
