import type { PullSnapshot } from '@core/domain/types'
import { applyUnconfirmed, type UnconfirmedChange } from '@core/domain/unconfirmed'
import { errorText } from '~/lib/errorText'
import { services } from './services'
import { snapshots, unconfirmed } from './state'

export type ChangeResult = { ok: true } | { ok: false; error: string }

/** A write to GitHub, shown on screen before GitHub confirms it. */
export interface Change {
  prKey: string
  apply: (snapshot: PullSnapshot) => PullSnapshot
  /** Makes the call at its turn, from GitHub's copy as it is then. */
  send: (confirmed: PullSnapshot | undefined) => Promise<void>
  failureTitle: (message: string) => string
  /** What the toast's Retry does. Sends the same change again when left out. */
  retry?: () => void
  /** A second toast action, such as opening a failed draft. */
  open?: { label: string; onClick: () => void }
}

export interface ChangeFailure {
  title: string
  retry: () => void
  open?: { label: string; onClick: () => void }
}

/** Failures waiting to be shown. Only a component can show a toast, so `useChangeToasts` takes them from here. */
export const changeFailures = shallowRef<ChangeFailure[]>([])

// GitHub asks clients to make writes one after another, so calls never overlap, across all PRs.
let lastCall: Promise<unknown> = Promise.resolve()
// Each PR's last change, settled once it's sent and its PR read again. The next change on that
// PR works out its call from GitHub's copy only then.
const lastOnPr = new Map<string, Promise<unknown>>()
// Changes GitHub took whose read failed after. They go when their PR's data next arrives.
const awaitingArrival = new Set<string>()

/** Shows the engine's changed PRs, with the unconfirmed changes laid over them. */
export function publish(changed: PullSnapshot[]) {
  const arrived = new Set(changed.map(s => s.pr.key))
  const landed = unconfirmed.value.filter(change => awaitingArrival.has(change.id) && arrived.has(change.prKey))
  if (landed.length) {
    for (const change of landed) awaitingArrival.delete(change.id)
    unconfirmed.value = unconfirmed.value.filter(change => !landed.includes(change))
  }

  show(changed)
}

function show(changed: PullSnapshot[]) {
  const next = new Map(snapshots.value)
  for (const s of changed) next.set(s.pr.key, applyUnconfirmed(s, unconfirmed.value))
  snapshots.value = next
}

/** Not through `publish`, since GitHub's copy hasn't arrived again. */
function republish(prKey: string) {
  const confirmed = services().engine.get(prKey)
  if (confirmed) show([confirmed])
}

function drop(change: UnconfirmedChange) {
  unconfirmed.value = unconfirmed.value.filter(other => other.id !== change.id)
  republish(change.prKey)
}

/**
 * Shows the change at once and sends it in turn. Resolves once settled, after its PR is read again.
 * A failure is reported as soon as the call fails. `quiet`: no toast, the caller sums up.
 */
export function sendChange(change: Change, options: { quiet?: boolean } = {}): Promise<ChangeResult> {
  const onFailure = (error: string) => {
    if (!options.quiet) report(change, error)
  }
  const entry: UnconfirmedChange = { id: crypto.randomUUID(), prKey: change.prKey, apply: change.apply }

  // A change that can't be applied would break every later `show` of its PR, so it never gets in.
  try {
    const confirmed = services().engine.get(change.prKey)
    if (confirmed) change.apply(confirmed)
  } catch (e) {
    const error = errorText(e)
    onFailure(error)
    return Promise.resolve({ ok: false, error })
  }

  unconfirmed.value = [...unconfirmed.value, entry]
  republish(change.prKey)

  const run = () => sendAndReadAgain(change, entry, onFailure)
  // Either way the earlier change ended, so a rejected one can't hold up this PR for good.
  const settled = (lastOnPr.get(change.prKey) ?? Promise.resolve()).then(run, run)
  lastOnPr.set(change.prKey, settled)
  return settled
}

async function sendAndReadAgain(
  change: Change,
  entry: UnconfirmedChange,
  onFailure: (error: string) => void,
): Promise<ChangeResult> {
  const { engine } = services()
  const result = await callInTurn(() => change.send(engine.get(change.prKey)))
  if (!result.ok) {
    drop(entry)
    onFailure(result.error)
  }

  // Even after a failure, as one of several steps may have gone through.
  try {
    await engine.refresh(change.prKey)
  } catch {
    if (result.ok) awaitingArrival.add(entry.id)
    return result
  }

  if (result.ok) drop(entry)
  return result
}

function callInTurn(call: () => Promise<void>): Promise<ChangeResult> {
  const turn = lastCall.then(call)
  lastCall = turn.catch(() => {})
  return turn.then(
    () => ({ ok: true }),
    (e: unknown) => ({ ok: false, error: errorText(e) }),
  )
}

function report(change: Change, error: string) {
  const failure: ChangeFailure = {
    title: change.failureTitle(error),
    retry: change.retry ?? (() => void sendChange(change)),
    open: change.open,
  }
  changeFailures.value = [...changeFailures.value, failure]
}
