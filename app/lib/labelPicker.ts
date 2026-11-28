import type { Label, RepoLabel } from '@core/domain/types'

/**
 * What a label picker lists: the labels set when it opened first, so ticking doesn't
 * move rows, then the rest the repo offers. Until the repo's list arrives, or for a label
 * it no longer offers, the PR's own labels still show, so they can be taken off.
 */
export function pickerLabels(opened: Label[], offered: RepoLabel[] | undefined): RepoLabel[] {
  const known = new Map((offered ?? []).map(label => [label.id, label]))
  const first = opened.map(label => known.get(label.id) ?? { ...label, description: null })
  const openedIds = new Set(opened.map(label => label.id))
  return [...first, ...(offered ?? []).filter(label => !openedIds.has(label.id))]
}
