// ════════════════════════════════════════════════════════════════════════════
//  sigma · the capture loop: every story on one device, journalled as it goes
// ════════════════════════════════════════════════════════════════════════════

import { AssetImageError } from '../asset-cdn.ts'
import { readPngSize } from '../png.ts'
import { byCodePoint, type CollectedTree, type FailureClass, type Platform, type TreeNode } from '../types.ts'
import { hasVisibleContent } from '../visible-content.ts'
import { type MotionSpec, parseMotion } from './motion.ts'
import { SettleTimeoutError, imageHash, settle } from './settle.ts'
import type { CaptureDeps, CaptureStory, Collected, DeclaredParameters, QuarantineEntry, StoryResult } from './types.ts'

/** The app did not answer a request in time. */
export class TreeTimeoutError extends Error {
  constructor(storyId: string, timeoutMs: number) {
    super(`No tree for '${storyId}' within ${timeoutMs} ms: is the app open on Storybook?`)
    this.name = 'TreeTimeoutError'
  }
}

/**
 * The driver opened the state and it is not the one asked for: a web page that redirected, or a
 * production build. The state fails with this class and reason, and the run goes on.
 */
export class StateFailedError extends Error {
  readonly failureClass: FailureClass
  constructor(failureClass: FailureClass, reason: string) {
    super(reason)
    this.name = 'StateFailedError'
    this.failureClass = failureClass
  }
}

/** `Molecules/Button` and `components/molecules/Button` are both molecules. */
export const levelOf = (title: string): string => {
  const [first = '', second = ''] = title.split('/')
  return (first.toLowerCase() === 'components' ? second : first).toLowerCase()
}

/** Every asset CDN address the elements of a tree draw: sorted, once each. */
const assetImagesOf = (tree: CollectedTree): string[] => {
  const found = new Set<string>()
  const visit = (node: TreeNode): void => {
    for (const uri of node.images ?? []) found.add(uri)
    node.children.forEach(visit)
  }
  visit(tree.root)
  return [...found].sort()
}

const MAX_SILENT_IN_A_ROW = 3

/** Settle, read the tree, check the screen: at most this many times. */
const MAX_TREE_ROUNDS = 3

/** The app did not answer the tree request. */
const isSilent = (result: StoryResult): boolean => result.failure?.reason.startsWith('No tree for') === true

/** A story threw (a redbox may be up) or the app did not answer. */
const needsRecovery = (result: StoryResult): boolean => isSilent(result) || result.failure?.class === 'threw'

const STUCK_STREAK = 3

/**
 * Adds a freshly captured story to the run of consecutive stories that show the same image.
 * Returns the run once it has `STUCK_STREAK` unrelated stories (different titles): an app stuck
 * on one screen, e.g. an error left over the app, rather than three stories that really look alike.
 */
const trackStreak = (streak: StoryResult[], result: StoryResult): StoryResult[] | null => {
  const sameImage = streak[0]?.image?.hash === result.image?.hash
  const unrelated = !streak.some((earlier) => earlier.title === result.title)
  if (sameImage && unrelated) streak.push(result)
  else streak.splice(0, streak.length, result)
  return streak.length >= STUCK_STREAK ? [...streak] : null
}

const SELECT_TIMEOUT = /did not render in time/
const SELECT_ATTEMPTS = 2
const SELECT_RETRY_MS = 2000

/** The control server's answer when the app did not render a story in time (its 408): the app may be hung on an earlier one. */
export const isRenderTimeout = (message: string): boolean => SELECT_TIMEOUT.test(message)

/** The story was never on screen: its select timed out, both times asked. */
const isUnrendered = (result: StoryResult): boolean => result.failure?.class === 'timeout' && isRenderTimeout(result.failure.reason)

/**
 * Stories in a row that never render before the app is taken as hung on one of them, not as slow:
 * it is relaunched, and the last one captured again. One alone is left to the end-of-run retry.
 */
const HUNG_AFTER = 2
/**
 * Relaunches for stories that did not render, each followed by another story that did not render,
 * after which the run stops relaunching for them: relaunches do not help this app, and each costs
 * a launch and the story's timeouts. Those stories are left to the end-of-run retry. A next story
 * that ended empty, threw or returned no tree counts as helped: the app answered.
 */
const FRUITLESS_RELAUNCHES = 3
/**
 * Stories in a row that get an answer from the app (any result but a render timeout), once
 * relaunching stopped, before it starts again (FRUITLESS_RELAUNCHES).
 */
const RELAUNCH_AGAIN_AFTER = 5

/** Who quarantines a story that declares it is no still (`parameters.designCanvas.skip`): the story itself. */
const SELF_QUARANTINED = 'story parameter designCanvas.skip'

/**
 * Whether a resumed run keeps a journalled result rather than take its story again: it is of the code
 * `versionKey`, and either captured, or quarantined by the story itself, which says so in that same
 * code (issue #305). One the quarantine file or a plan held is not kept for it: neither is part of
 * the code version, so a story held no more is taken.
 */
export const keptOnResume = (result: StoryResult | null, versionKey: string): boolean =>
  result !== null && result.versionKey === versionKey && (result.status === 'captured' || (result.status === 'quarantined' && result.quarantine?.owner === SELF_QUARANTINED))

/**
 * What a run has to do on a platform: the stories it keeps from the journal (`keptOnResume`, only when
 * it resumes), and how many it leaves to take. A story held in quarantine (`quarantine`) is neither:
 * it is journalled, never opened. With none left, the platform is complete.
 */
export const resumePlan = (input: Pick<CaptureDeps, 'stories' | 'versionKey' | 'resume' | 'again'> & { platform: Platform; quarantine: readonly Pick<QuarantineEntry, 'id'>[]; store: Pick<CaptureDeps['store'], 'read'> }): { kept: Set<string>; left: number } => {
  const held = new Set(input.quarantine.map((entry) => entry.id))
  const kept = new Set<string>()
  let left = 0
  for (const { id } of input.stories) {
    if (held.has(id)) continue
    if (input.resume && !input.again && keptOnResume(input.store.read(input.platform, id), input.versionKey)) kept.add(id)
    else left += 1
  }
  return { kept, left }
}

/** Which platform and code a result is of. */
type ResultOf = { versionKey: string; device: Pick<CaptureDeps['device'], 'platform'> }

const baseResult = (entry: CaptureStory, deps: ResultOf): Omit<StoryResult, 'status' | 'durationMs'> => ({
  id: entry.id,
  title: entry.title,
  name: entry.name,
  level: levelOf(entry.title),
  platform: deps.device.platform,
  versionKey: deps.versionKey,
  image: null,
  tree: null,
  clip: null,
  failure: null,
  quarantine: null,
})

/** The result of a story the quarantine holds: never opened. */
const heldResult = (entry: CaptureStory, hold: QuarantineEntry, deps: ResultOf): StoryResult => ({ ...baseResult(entry, deps), status: 'quarantined', durationMs: 0, quarantine: { reason: hold.reason, date: hold.date, owner: hold.owner } })

/**
 * Journals the stories the quarantine holds on a platform a resumed run has nothing left to take on
 * (resumePlan): the run leaves its device alone, and its manifest still says what is held and why.
 */
export const journalHeld = (input: Pick<CaptureDeps, 'stories' | 'quarantine' | 'versionKey'> & { platform: Platform; store: Pick<CaptureDeps['store'], 'write'> }): void => {
  for (const hold of input.quarantine) {
    const entry = input.stories.find((story) => story.id === hold.id)
    if (entry !== undefined) input.store.write(heldResult(entry, hold, { versionKey: input.versionKey, device: { platform: input.platform } }))
  }
}

const failed = (entry: CaptureStory, deps: CaptureDeps, durationMs: number, failureClass: FailureClass, reason: string): StoryResult => ({
  ...baseResult(entry, deps),
  status: 'failed',
  durationMs,
  failure: { class: failureClass, reason },
})

/** The first thing wrong with what the app reported, or null if nothing is. */
const classify = (collected: Collected, expectEmpty: boolean): { class: FailureClass; reason: string } | null => {
  const { tree, issues } = collected
  if (issues.threw !== null) return { class: 'threw', reason: issues.threw }
  if (issues.network.length > 0) return { class: 'network', reason: `network call: ${issues.network.join(', ')}` }
  if (issues.remoteImages.length > 0) return { class: 'remote-image', reason: `remote image: ${issues.remoteImages.join(', ')}` }
  if (!tree || (!expectEmpty && !hasVisibleContent(tree))) return { class: 'empty', reason: 'the story rendered no visible element' }
  return null
}

const captureStory = async (entry: CaptureStory, deps: CaptureDeps, previous: StoryResult | null): Promise<StoryResult> => {
  const started = deps.now()
  const elapsed = (): number => deps.now() - started

  // The control server waits one second for a story to render: a heavy scene (or one mounting
  // right after a clip) can take longer, and is on screen a moment later. Ask once more before
  // calling it a timeout.
  for (let attempt = 1; ; attempt++) {
    try {
      await deps.control.selectStory(entry.id)
      break
    } catch (error) {
      if (error instanceof StateFailedError) return failed(entry, deps, elapsed(), error.failureClass, error.message)
      const message = error instanceof Error ? error.message : String(error)
      if (!isRenderTimeout(message)) throw error
      if (attempt >= SELECT_ATTEMPTS) return failed(entry, deps, elapsed(), 'timeout', message)
      await deps.sleep(SELECT_RETRY_MS)
    }
  }

  // Asked once the screen has settled, or has failed to: a story that is not a still (it loops)
  // may never settle, and says so here. (Asked right after the story is selected, a request in
  // that first moment crashed the app on the next story.)
  let declaredOnce: DeclaredParameters | null = null
  const declare = async (): Promise<DeclaredParameters> => {
    declaredOnce ??= await deps.trees.parameters(entry.id)
    return declaredOnce
  }

  /**
   * Records the clip of an animated story once its result is made. A story that is not marked
   * records nothing. A recording that fails leaves the result as it is (the still is good) and
   * says why.
   */
  const withClip = async (result: StoryResult, motion: MotionSpec | null): Promise<StoryResult> => {
    if (motion === null) return result
    const recordingStarted = deps.now()
    try {
      const clip = await deps.clips.record(entry.id, motion)
      return { ...result, clip, clipMs: deps.now() - recordingStarted }
    } catch (error) {
      return { ...result, clipMs: deps.now() - recordingStarted, failure: { class: 'clip', reason: error instanceof Error ? error.message : String(error) } }
    }
  }

  const skipped = (reason: string, motion: MotionSpec | null): Promise<StoryResult> =>
    withClip(
      {
        ...baseResult(entry, deps),
        status: 'quarantined',
        durationMs: 0,
        quarantine: { reason, date: new Date(deps.now()).toISOString().slice(0, 10), owner: SELF_QUARANTINED },
      },
      motion,
    )

  /** What the story says about its motion, checked: null when it says nothing. */
  const motionOf = async (): Promise<{ motion: MotionSpec | null } | { invalid: StoryResult }> => {
    const parsed = parseMotion((await declare()).motion)
    return parsed.ok ? { motion: parsed.motion } : { invalid: failed(entry, deps, elapsed(), 'parameters', parsed.error) }
  }

  // The element tree is read once the screen has settled, and the screen is checked again after
  // it: reading the tree makes the native side finish its layout, so a screen that was still
  // blank, or half laid out, changes now.
  let settled: { png: Buffer; hash: string }
  let collected: Collected
  for (let round = 1; ; round++) {
    try {
      settled = await settle({ screenshot: (signal) => deps.device.screenshot(signal), sleep: deps.sleep, now: deps.now, ...deps.settle })
    } catch (error) {
      if (error instanceof SettleTimeoutError) {
        const skip = await declare().then(
          (declared) => declared.skip,
          () => undefined,
        )
        if (skip === undefined) return failed(entry, deps, elapsed(), 'timeout', error.message)
        const asked = await motionOf()
        return 'invalid' in asked ? asked.invalid : skipped(skip, asked.motion)
      }
      throw error
    }

    try {
      const { skip } = await declare()
      const asked = await motionOf()
      if ('invalid' in asked) return asked.invalid
      if (skip !== undefined) return skipped(skip, asked.motion)
      collected = await deps.trees.collect(entry.id)
    } catch (error) {
      if (error instanceof StateFailedError) return failed(entry, deps, elapsed(), error.failureClass, error.message)
      if (error instanceof TreeTimeoutError) return failed(entry, deps, elapsed(), 'timeout', error.message)
      if (error instanceof AssetImageError) return failed(entry, deps, elapsed(), 'asset-image', error.message)
      throw error
    }

    if (imageHash(await deps.device.screenshot()) === settled.hash) break
    if (round >= MAX_TREE_ROUNDS) {
      return failed(entry, deps, elapsed(), 'timeout', `the screen kept changing after the element tree was read (${MAX_TREE_ROUNDS} rounds)`)
    }
  }

  const { expectEmpty } = await declare()
  const asked = await motionOf()
  if ('invalid' in asked) return asked.invalid
  const problem = classify(collected, expectEmpty !== undefined)
  if (problem || !collected.tree) return failed(entry, deps, elapsed(), problem?.class ?? 'empty', problem?.reason ?? 'no tree')

  if (deps.again && previous?.status === 'captured' && previous.image && previous.image.hash !== settled.hash) {
    return failed(entry, deps, elapsed(), 'unstable', `image ${previous.image.hash} on the first run, ${settled.hash} on the second`)
  }

  deps.store.writeImage(settled.hash, settled.png)
  const assetImages = assetImagesOf(collected.tree)
  const { width, height } = readPngSize(settled.png)
  const still: StoryResult = {
    ...baseResult(entry, deps),
    status: 'captured',
    durationMs: elapsed(),
    image: { hash: settled.hash, width, height },
    tree: deps.store.writeTree(deps.device.platform, entry.id, collected.tree),
    ...(assetImages.length > 0 ? { assetImages } : {}),
    ...(expectEmpty !== undefined && !hasVisibleContent(collected.tree) ? { rendersNothing: { reason: expectEmpty } } : {}),
  }
  return withClip(still, asked.motion)
}

/** Failures a slow or loaded device causes rather than the story: a render or a tree that came too late, a screen still blank. */
const RETRIED_AT_END: ReadonlySet<FailureClass> = new Set(['timeout', 'empty'])

/** Retries at the end that fail in a row before the rest are left failed: the device is not recovering, and each costs a relaunch and a timeout. */
const MAX_FAILED_RETRIES_IN_A_ROW = 5

/**
 * Captures every story on one device, in id order, journalling each result as it is made so a
 * stopped run resumes where it left off: the stories it took are kept (resumePlan), never opened again.
 *
 * A story that never renders can leave the app hung, so every story after it would time out too.
 * Once HUNG_AFTER stories in a row do not render, the app is relaunched and the last one captured
 * again. After FRUITLESS_RELAUNCHES such relaunches in a row each followed by another story that
 * did not render, it is not relaunched for them, until RELAUNCH_AGAIN_AFTER stories in a row render.
 *
 * A story that failed as a slow or loaded device fails (RETRIED_AT_END) is captured once more at
 * the end of the run, on its own: the app relaunched before it, unless the story retried just
 * before it was captured. Once several retries in a row fail (MAX_FAILED_RETRIES_IN_A_ROW), the
 * rest are left failed.
 */
export const captureAll = async (deps: CaptureDeps): Promise<StoryResult[]> => {
  const quarantineLabel = deps.quarantineLabel ?? 'quarantine.json'
  const ids = new Set(deps.indexIds ?? deps.stories.map((entry) => entry.id))
  for (const held of deps.quarantine) {
    if (!ids.has(held.id)) throw new Error(`${quarantineLabel} lists '${held.id}', which is not in the story index`)
  }
  const quarantined = new Map(deps.quarantine.map((held) => [held.id, held]))
  const stories = [...deps.stories].sort((a, b) => byCodePoint(a.id, b.id))
  const plan = resumePlan({ ...deps, platform: deps.device.platform })
  // Said once: a run of hundreds of stories that lists each one kept reads as a new capture.
  if (plan.kept.size > 0) deps.onKept?.(plan.kept.size, plan.left)

  const results: StoryResult[] = []
  let silent = 0
  // Stories taken in a row whose select timed out: the app may be hung (HUNG_AFTER). A story the
  // run skips (quarantined, or resumed) never touches the app: it neither counts nor breaks the row.
  let unrendered = 0
  // Relaunches for unrendered stories in a row that the next story taken did not render
  // (FRUITLESS_RELAUNCHES), and whether the last such relaunch waits for that story.
  let fruitless = 0
  let judging = false
  // Once relaunching stopped: stories taken in a row the app answered (RELAUNCH_AGAIN_AFTER).
  let answered = 0
  const relaunchesHelp = (): boolean => fruitless < FRUITLESS_RELAUNCHES
  // Any other relaunch: the next story's result is its, not the pending one's.
  const relaunch = async (recover: () => Promise<void>): Promise<void> => {
    // Cleared whether or not a verdict is pending: with none, it changes nothing.
    judging = false
    await recover()
  }
  const relaunchForUnrendered = async (recover: () => Promise<void>): Promise<void> => {
    await recover()
    judging = true
  }
  const judge = (result: StoryResult): void => {
    if (!judging) return
    judging = false
    fruitless = isUnrendered(result) ? fruitless + 1 : 0
    if (fruitless === FRUITLESS_RELAUNCHES) {
      answered = 0
      deps.onNote?.(
        `${FRUITLESS_RELAUNCHES} relaunches in a row did not get the next story to render (last: '${result.id}'): the app is not relaunched for stories that do not render until ${RELAUNCH_AGAIN_AFTER} stories in a row get an answer from the app; the end-of-run retry takes them again`,
      )
    }
  }
  const countAnswered = (result: StoryResult): void => {
    if (relaunchesHelp()) return
    answered = isUnrendered(result) ? 0 : answered + 1
    if (answered < RELAUNCH_AGAIN_AFTER) return
    fruitless = 0
    answered = 0
    deps.onNote?.(`${RELAUNCH_AGAIN_AFTER} stories in a row got an answer from the app (last: '${result.id}'): the app is relaunched again for stories that do not render`)
  }
  const streak: StoryResult[] = []
  // What the journal held of each story from this code before the run (`--again` compares with it).
  const before = new Map<string, StoryResult | null>()
  const stopIfSilent = (result: StoryResult, id: string): void => {
    // The app stopped answering (crashed, or lost the control server): one such story is a
    // failure to name, several in a row mean the run is over.
    silent = isSilent(result) ? silent + 1 : 0
    if (silent >= MAX_SILENT_IN_A_ROW) {
      throw new Error(`The app is not answering: ${MAX_SILENT_IN_A_ROW} stories in a row returned no tree (last: '${id}'). Results so far are saved; run again with --resume.`)
    }
  }
  for (const [index, entry] of stories.entries()) {
    const previous = deps.store.read(deps.device.platform, entry.id)
    const sameVersion = previous?.versionKey === deps.versionKey ? previous : null
    before.set(entry.id, sameVersion)
    const hold = quarantined.get(entry.id)
    // Kept from the run that stopped: the story is not opened, so it says nothing of the app.
    if (sameVersion !== null && plan.kept.has(entry.id)) {
      results.push(sameVersion)
      continue
    }

    let result: StoryResult
    if (hold) {
      result = heldResult(entry, hold, deps)
    } else {
      if (deps.recover && deps.restartEvery && index > 0 && index % deps.restartEvery === 0) await relaunch(deps.recover)
      result = await captureStory(entry, deps, sameVersion)
      judge(result)
      const hung = isUnrendered(result) && unrendered + 1 >= HUNG_AFTER && relaunchesHelp()
      if (deps.recover && (needsRecovery(result) || hung)) {
        // The app stopped answering, a story threw and may have left an error over the screen, or
        // stories in a row never rendered (the app is hung on one): relaunch, and try the story
        // once more. One that throws or does not render again leaves the next story a fresh app.
        if (hung) await relaunchForUnrendered(deps.recover)
        else await relaunch(deps.recover)
        result = await captureStory(entry, deps, sameVersion)
        judge(result)
        if (result.failure?.class === 'threw') await relaunch(deps.recover)
        else if (isUnrendered(result) && relaunchesHelp()) await relaunchForUnrendered(deps.recover)
        unrendered = 0
      } else unrendered = isUnrendered(result) ? unrendered + 1 : 0
      countAnswered(result)
      // A recording that failed leaves the app mid-motion or not answering (a heavy scene can
      // stall it), and on a device that runs such scenes slowly (the emulator) every clip leaves
      // it a little slower: start the next story from a clean app.
      if (deps.recover && (result.failure?.class === 'clip' || (deps.relaunchAfterClip && result.clip !== null))) await relaunch(deps.recover)
      if (result.status === 'captured' && result.image) {
        const stuck = trackStreak(streak, result)
        if (stuck && deps.recover) {
          await relaunch(deps.recover)
          for (const earlier of stuck) {
            const again = stories.find((s) => s.id === earlier.id) as CaptureStory
            const retried = await captureStory(again, deps, null)
            const finished =
              retried.image?.hash === earlier.image?.hash
                ? failed(
                    again,
                    deps,
                    retried.durationMs,
                    'stuck',
                    `the same image (${earlier.image?.hash}) as ${stuck.length - 1} other unrelated stories in a row: the app is stuck on one screen`,
                  )
                : retried
            deps.store.write(finished)
            if (earlier.id === result.id) result = finished
            else results[results.findIndex((r) => r.id === finished.id)] = finished
          }
          streak.length = 0
        }
      } else {
        streak.length = 0
      }
    }
    stopIfSilent(result, entry.id)
    deps.store.write(result)
    results.push(result)
    deps.onProgress?.(result, index, stories.length)
  }

  // Each story a slow or loaded device failed, once more, on its own. Stories the app did not answer
  // count again from here: the app is relaunched first.
  silent = 0
  let clean = false
  let failedInARow = 0
  for (const [index, first] of results.entries()) {
    if (failedInARow >= MAX_FAILED_RETRIES_IN_A_ROW) break
    if (first.status !== 'failed' || first.failure === null || !RETRIED_AT_END.has(first.failure.class)) continue
    const entry = stories[index] as CaptureStory
    if (deps.recover && !clean) await deps.recover()
    const result = await captureStory(entry, deps, before.get(entry.id) ?? null)
    clean = result.status === 'captured' && !(deps.relaunchAfterClip === true && result.clip !== null)
    failedInARow = result.status === 'failed' ? failedInARow + 1 : 0
    stopIfSilent(result, entry.id)
    deps.store.write(result)
    results[index] = result
    deps.onProgress?.(result, index, stories.length)
  }
  return results
}
