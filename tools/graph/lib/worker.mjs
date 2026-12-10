// grimoire graph · the indexing process. Spawned by run.mjs as
//   node --no-warnings --liftoff-only lib/worker.mjs <root> [--full] [--repo <name>] [--checkout <name>=<dir>]…
// progress on stderr, one JSON summary line on stdout ({ busy: true } when another indexer holds
// the lock: it will pick these changes up, see freshness.mjs).
import path from 'node:path'
import { loadProject } from './project.mjs'
import { indexProject } from './indexer.mjs'
import { withLock, rebase } from './freshness.mjs'

const argv = process.argv.slice(2)
const root = argv[0]
const full = argv.includes('--full')
const only = argv.includes('--repo') ? argv[argv.indexOf('--repo') + 1] : null
// a repository read from another checkout than the config names (project.mjs): name=dir, split at the first =
const checkouts = Object.fromEntries(argv.flatMap((a, i) => (a === '--checkout' && argv[i + 1] && argv[i + 1].includes('=') ? [[argv[i + 1].slice(0, argv[i + 1].indexOf('=')), argv[i + 1].slice(argv[i + 1].indexOf('=') + 1)]] : [])))
try {
  const project = loadProject(root, { checkouts })
  const log = (m) => process.stderr.write(m + '\n')
  // Re-base onto the base checkout's index first when that saves parsing (freshness.mjs); a full
  // rebuild re-parses everything anyway. A failed re-base costs only the saving.
  const summary = await withLock(path.dirname(project.dbPath), async () => {
    if (!full) await rebase(project, { log }).catch((e) => log(`could not re-base: ${e.message}`))
    return indexProject(project, { full, only, log })
  })
  process.stdout.write(JSON.stringify(summary) + '\n')
} catch (e) {
  process.stdout.write(JSON.stringify({ error: e.message }) + '\n')
  process.exit(1)
}
