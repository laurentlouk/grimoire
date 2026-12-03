// ════════════════════════════════════════════════════════════════════════════
//  Tests — the PreToolUse reread memo (hooks/scripts/reread.mjs)
// ════════════════════════════════════════════════════════════════════════════
//
//  Run:  node hooks/scripts/reread.test.mjs
//
//  The pure verdict first, then the hook as Claude Code runs it: the wrapper with a PreToolUse
//  payload on stdin. deny = exit 2 with one `grimoire reread:` line on stderr, allow = exit 0 and
//  silence. Half the cases are the allow ones: a memo that refuses a read the agent needs costs a
//  turn, so a changed file, a new range and the main session must always pass.
import { spawnSync, execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, realpathSync, utimesSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { judge, keyOf, modeOf, denyText } from './reread.mjs'

const HERE = path.dirname(new URL(import.meta.url).pathname)
const WRAPPER = path.join(HERE, 'reread.sh')

let PASS = 0, FAIL = 0
const ok = (c, m) => { if (c) { PASS++; console.log(`   ✓ ${m}`) } else { FAIL++; console.log(`   ✗ FAIL: ${m}`) } }

console.log('\n1. The verdict (pure)')
{
  const k = keyOf({ file_path: '/p/a.rs', offset: 10, limit: 40 })
  ok(k === '/p/a.rs|10|40|', 'the key is the file and the range')
  ok(keyOf({ file_path: '/p/a.rs' }) !== k, 'another range is another key')
  let v = judge(null, k, '10:1')
  ok(!v.deny, 'a first read passes')
  v = judge(v.state, k, '10:1')
  ok(v.deny, 'the same range, unchanged, is refused once')
  v = judge(v.state, k, '10:1')
  ok(!v.deny, 'asked again, it passes: the earlier result is no longer in context')
  ok(!judge(v.state, k, '10:1').deny, 'and keeps passing for that key and fingerprint')
  v = judge(v.state, k, '12:2')
  ok(!v.deny, 'a changed file passes')
  ok(judge(v.state, k, '12:2').deny, 'and is memoised again from its new state')
  ok(!judge(judge(null, k, null).state, k, null).deny, 'a file that cannot be read is never refused')
  let s = null
  for (let i = 0; i < 4100; i++) s = judge(s, `/f${i}`, '1:1').state
  ok(Object.keys(s.keys).length <= 4000 && s.keys['/f4099'] && !s.keys['/f0'], 'the state is capped, the oldest keys dropped first')
  ok(modeOf({}) === 'on' && modeOf({ economy: { rereads: 'off' } }) === 'off' && modeOf({}, { GRIMOIRE_ECONOMY: '0' }) === 'off', 'on by default; off by config or GRIMOIRE_ECONOMY=0')
  ok(denyText('/p/a.rs').startsWith('grimoire reread:') && denyText('/p/a.rs').includes('repeat this exact call'), 'the refusal says how to get the read anyway')
}

console.log('\n2. The hook')
const SANDBOX = realpathSync(mkdtempSync(path.join(tmpdir(), 'grimoire-reread-')))
const PROJ = path.join(SANDBOX, 'proj')
mkdirSync(PROJ)
execFileSync('git', ['-C', PROJ, 'init', '-q', '-b', 'main'])
const FILE = path.join(PROJ, 'a.txt')
writeFileSync(FILE, 'one\ntwo\n')
const run = (payload, { env = {} } = {}) => {
  const r = spawnSync('bash', [WRAPPER], {
    input: typeof payload === 'string' ? payload : JSON.stringify({ hook_event_name: 'PreToolUse', cwd: PROJ, tool_name: 'Read', ...payload }),
    env: { ...process.env, CLAUDE_PROJECT_DIR: PROJ, GRIMOIRE_ECONOMY: '', ...env },
    encoding: 'utf8',
    timeout: 10000,
  })
  return { code: r.status, err: (r.stderr || '').trim() }
}
{
  const read = (agent, ti = { file_path: FILE }) => run({ agent_id: agent, agent_type: 'grimoire:codebase-scout', tool_input: ti })
  let r = read('a1')
  ok(r.code === 0 && !r.err, 'a subagent\'s first read passes')
  r = read('a1')
  ok(r.code === 2 && r.err.startsWith('grimoire reread:') && r.err.split('\n').length === 1, 'its second identical read is refused, one line on stderr')
  ok(read('a1').code === 0, 'the third passes')
  ok(read('a2').code === 0, 'another agent\'s read of the same range passes')
  ok(read('a1', { file_path: FILE, offset: 2, limit: 1 }).code === 0, 'another range passes')
  ok(read('a3').code === 0 && (writeFileSync(FILE, 'one\ntwo\nthree\n'), read('a3').code === 0), 'an edit between two reads lets the second pass')
  const t = new Date(Date.now() + 5000)
  ok(read('a4').code === 0 && (utimesSync(FILE, t, t), read('a4').code === 0), 'a touched file (same size, new mtime) passes')
  const main = run({ tool_input: { file_path: FILE } })
  ok(main.code === 0 && run({ tool_input: { file_path: FILE } }).code === 0, 'the main session (no agent_id) is never refused')
  ok(existsSync(path.join(PROJ, '.grimoire', 'economy', 'reads', 'a1.json')), 'the state lives in .grimoire/economy/reads/<agent_id>.json')
  ok(read('a5').code === 0 && run({ agent_id: 'a5', tool_input: { file_path: FILE } }, { env: { GRIMOIRE_ECONOMY: '0' } }).code === 0, 'GRIMOIRE_ECONOMY=0 turns it off')
  writeFileSync(path.join(PROJ, 'grimoire.config.json'), JSON.stringify({ economy: { rereads: 'off' } }))
  ok(read('a6').code === 0 && read('a6').code === 0, '"economy": {"rereads": "off"} turns it off')
  rmSync(path.join(PROJ, 'grimoire.config.json'))
  ok(run('{not json', {}).code === 0, 'malformed input fails open')
  ok(read('../../etc').code === 0 && !existsSync(path.join(PROJ, '.grimoire', 'economy', 'etc.json')), 'an agent id that is not a plain name is ignored')
  ok(read('a7', { file_path: 'a.txt' }).code === 0 && read('a7', { file_path: 'a.txt' }).code === 0, 'a relative path is left to the Read tool')
  ok(read('a8', { file_path: path.join(PROJ, 'missing.txt') }).code === 0 && read('a8', { file_path: path.join(PROJ, 'missing.txt') }).code === 0, 'a missing file is never refused')
  ok(run({ agent_id: 'a9', tool_name: 'Grep', tool_input: { pattern: 'x' } }).code === 0, 'any other tool passes')
  writeFileSync(path.join(PROJ, '.grimoire', 'economy', 'reads', 'b1.json'), '{broken')
  ok(read('b1').code === 0 && read('b1').code === 2, 'a broken state file starts over')
}
rmSync(SANDBOX, { recursive: true, force: true })

console.log(`\n${PASS} passed, ${FAIL} failed`)
process.exit(FAIL ? 1 : 0)
