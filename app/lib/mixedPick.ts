import type { SelectionTally } from '@core/domain/bulkEdit'

/**
 * Where a picker row stands across the PRs it changes: on all of them, on some, or on
 * none. A single PR's rows are only ever all or none.
 */
export type PickState = 'all' | 'some' | 'none'

/** How each value starts when the picker opens. Values not listed are on none. */
export function startStates(chosen: string[], mixed?: Pick<SelectionTally, 'partly'>): Record<string, PickState> {
  return Object.fromEntries(chosen.map(value => [value, mixed && value in mixed.partly ? 'some' : 'all']))
}

/** A row that started mixed can go back to mixed, so it cycles; any other row toggles. */
export function nextPickState(current: PickState, started: PickState): PickState {
  if (current === 'all') return 'none'
  if (current === 'none' && started === 'some') return 'some'
  return 'all'
}

/** What to add to and take off every PR. A row back where it started changes nothing. */
export function pickChanges(
  started: Record<string, PickState>,
  now: Record<string, PickState>,
): { added: string[]; removed: string[] } {
  const was = (value: string) => started[value] ?? 'none'
  const is = (value: string) => now[value] ?? 'none'
  const values = [...new Set([...Object.keys(started), ...Object.keys(now)])]

  return {
    added: values.filter(value => is(value) === 'all' && was(value) !== 'all'),
    removed: values.filter(value => is(value) === 'none' && was(value) !== 'none'),
  }
}

/**
 * The note beside a row: how many PRs have it, while it's mixed, or what closing the
 * picker will do, once it's changed. `count` is how many had it when the picker opened.
 */
export function pickHint(started: PickState, now: PickState, count: number, total: number): string | null {
  if (now === started) return now === 'some' ? `${count} of ${total}` : null
  if (now === 'all') return `add to ${total - count}`
  if (now === 'none') return `remove from ${count}`
  return null
}
