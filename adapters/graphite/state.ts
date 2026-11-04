export interface GtBranch {
  name: string
  /** The commit the branch sits on. It stays put when the parent moves, until a restack. */
  base: string | null
}

/**
 * Reads `gt state`, whose JSON maps each branch to `{ trunk, needs_restack,
 * parents: [{ ref, sha }] }`. Graphite doesn't document this format, so anything
 * unexpected means no extra information rather than an error: stacks come from
 * GitHub either way.
 */
export function localBranchesFromGtState(raw: string | null | undefined): GtBranch[] {
  if (!raw) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  }
  catch {
    return []
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return []

  const branches: GtBranch[] = []
  for (const [name, info] of Object.entries(parsed)) {
    if (typeof info !== 'object' || info === null) return []
    const { trunk, parents } = info as { trunk?: unknown, parents?: unknown }
    if (trunk === true) continue
    const sha = Array.isArray(parents) ? (parents[0] as { sha?: unknown } | null)?.sha : null
    branches.push({ name, base: typeof sha === 'string' ? sha : null })
  }
  return branches.sort((a, b) => (a.name < b.name ? -1 : 1))
}
