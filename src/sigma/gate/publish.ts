// ════════════════════════════════════════════════════════════════════════════
//  sigma · gate · the board published where setup said (spec D10)
// ════════════════════════════════════════════════════════════════════════════
//
//  - local: nothing runs; the preview is the board on disk, `<out>/index.html`.
//  - vercel: the owner's `vercel` CLI, signed in, links the out folder to the project setup
//    recorded (`vercel link --yes --project <name>`) and deploys it; the preview is the URL it prints.
//  - s3: the owner's `aws` CLI syncs the out folder under `sigma/<branch>/` of the bucket; the
//    preview is that folder's index page.
//  The baseline folder is never published: it is main's, and the PR's board already holds what it
//  shows. Sigma never installs a CLI or creates a project (an account action, the owner's).

import { writeFileSync } from 'node:fs'
import path from 'node:path'
import type { PublishTarget } from '../setup/types.ts'

/** What a command answered; `missing` when its program is not installed. */
export type ExecResult = { code: number | null; stdout: string; stderr: string; missing?: boolean }
export type Exec = (file: string, args: string[], options: { cwd?: string }) => Promise<ExecResult>

const firstLine = (text: string): string => text.trim().split('\n')[0] ?? ''

/** A branch name as one folder of a URL: lower case, every run of other characters a dash. */
export const urlSlug = (name: string): string => name.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'board'

/** Publishes the board in `out` to `target`; `name` (the branch) names its folder where the target has folders. */
export async function publishBoard({ target, out, name, exec }: { target: PublishTarget; out: string; name: string; exec: Exec }): Promise<{ preview: string }> {
  if (target.target === 'local') return { preview: path.join(out, 'index.html') }
  if (target.target === 'vercel') {
    writeFileSync(path.join(out, '.vercelignore'), 'baseline/\n')
    const run = async (args: string[]): Promise<ExecResult> => {
      const result = await exec('vercel', args, { cwd: out })
      if (result.missing === true) throw new Error('publishing to Vercel needs the vercel CLI, signed in: it is not installed (Sigma never installs it)')
      if (result.code !== 0) throw new Error(`publishing to Vercel failed: vercel ${args[0] ?? ''} exited ${result.code ?? 'on a signal'}: ${firstLine(result.stderr)}`)
      return result
    }
    await run(['link', '--yes', '--project', target.project])
    const deployed = await run(['deploy', '--yes'])
    const url = deployed.stdout.split('\n').map((line) => line.trim()).filter((line) => /^https:\/\/\S+$/.test(line)).pop()
    if (url === undefined) throw new Error('publishing to Vercel failed: vercel deploy printed no URL')
    return { preview: url }
  }
  const prefix = `sigma/${urlSlug(name)}/`
  const result = await exec('aws', ['s3', 'sync', out, `s3://${target.bucket}/${prefix}`, '--region', target.region, '--delete', '--exclude', 'baseline/*'], {})
  if (result.missing === true) throw new Error('publishing to S3 needs the aws CLI, signed in: it is not installed (Sigma never installs it)')
  if (result.code !== 0) throw new Error(`publishing to s3://${target.bucket} failed: aws s3 sync exited ${result.code ?? 'on a signal'}: ${firstLine(result.stderr)}`)
  return { preview: `https://${target.bucket}.s3.${target.region}.amazonaws.com/${prefix}index.html` }
}
