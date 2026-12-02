// grimoire · tests for scripts/style-check.mjs: no prose sentence over MAX_WORDS words in the files agents run on.
//   Run:  node scripts/style-check.test.mjs
import { sentences, longSentences, styleFiles, styleProblems, MAX_WORDS } from './style-check.mjs'

let PASS = 0, FAIL = 0
const eq = (a, b, m) => { const s = JSON.stringify(a) === JSON.stringify(b); if (s) PASS++; else FAIL++; console.log(`   ${s ? '✓' : '✗ FAIL:'} ${m}${s ? '' : ` (got ${JSON.stringify(a)})`}`) }
const w = (n, word = 'word') => Array.from({ length: n }, () => word).join(' ')

eq(MAX_WORDS, 60, 'the limit is 60 words')
eq(sentences('One idea. Then another one! And a third?').map((s) => s.words), [2, 3, 3], 'sentences split after . ! ? before a capital')
eq(sentences('Run `node a.mjs --flag x y z` now.').map((s) => s.words), [3], 'an inline code span counts as one word')
eq(sentences('---\nname: x\ndescription: ' + w(80) + '\n---\n\nShort.').map((s) => s.text), ['Short.'], 'frontmatter is skipped')
eq(sentences('```sh\n' + w(80) + '\n```\nShort.').map((s) => s.text), ['Short.'], 'fenced blocks are skipped')
eq(sentences('| a | ' + w(80) + ' |\n|---|---|\n\n## ' + w(80) + '\n\nShort.').map((s) => s.text), ['Short.'], 'table rows and headings are skipped')
eq(sentences('- first item\n- second item\n  continues here.').map((s) => s.text), ['first item', 'second item continues here.'], 'each list item is its own unit; indented lines join it')
eq(sentences('A line\nwraps here.\n\nNext para.').map((s) => [s.line, s.text]), [[1, 'A line wraps here.'], [4, 'Next para.']], 'a wrapped paragraph is one unit, reported at its first line')
eq(sentences('e.g. a thing (see `x`). Next one.').length, 2, 'a lowercase word after a period does not end the sentence')

eq(longSentences(w(60) + '.'), [], 'exactly 60 words passes')
const long = longSentences('Intro.\n\n' + w(61) + '.', 'skills/x/SKILL.md')
eq(long.length === 1 && long[0].startsWith('skills/x/SKILL.md:3: a sentence of 61 words (max 60)'), true, '61 words fails, naming the file and line')
eq(longSentences('- ' + w(40) + '; ' + w(30) + '.').length, 1, 'a semicolon does not end a sentence')

const files = styleFiles()
eq(['skills/roast/SKILL.md', 'agents/reviewer.md', 'workflows/briefs/implement.md', 'workflows/personas/break-it.md', 'templates/team-agent.md'].every((f) => files.includes(f)), true, 'the rule covers skills, agents, briefs, personas and templates')
eq(files.some((f) => f.startsWith('docs/') || f === 'CHANGELOG.md' || f === 'README.md'), false, 'records and READMEs are not covered')
eq(styleProblems(), [], 'the repository passes today')

console.log(`\n${PASS} passed, ${FAIL} failed`)
if (FAIL) process.exit(1)
