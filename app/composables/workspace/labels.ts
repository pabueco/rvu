import type { RepoLabel } from '@core/domain/types'
import { services } from './services'
import { repoLabels } from './state'

// Labels change more often than a repo's people, and one added on GitHub a minute ago
// should be there when the menu opens. Opening it again soon after reads nothing.
const LABELS_MIN_AGE_MS = 60_000
const inFlight = new Set<string>()

/** A repo's labels: from the stored copy at once, read again behind it when it's over a minute old. */
export async function loadRepoLabels(repo: string) {
  const { host, store } = services()
  if (inFlight.has(repo)) return
  inFlight.add(repo)
  try {
    const key = `labels:${repo}`
    const cached = await store.getSetting<{ at: number; labels: RepoLabel[] }>(key)
    if (cached) repoLabels.value = { ...repoLabels.value, [repo]: cached.labels }
    if (cached && Date.now() - cached.at < LABELS_MIN_AGE_MS) return
    const labels = await host.repoLabels(repo)
    repoLabels.value = { ...repoLabels.value, [repo]: labels }
    await store.setSetting(key, { at: Date.now(), labels })
  } catch {
    // The PR's own labels still show without the list, and the next open tries again,
    // as the stored copy's time only moves when a read goes through.
  } finally {
    inFlight.delete(repo)
  }
}
