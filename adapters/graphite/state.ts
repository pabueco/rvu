/**
 * Reads `gt state`, whose JSON maps each branch to `{ trunk, needs_restack,
 * parents }`. Graphite doesn't document this format, so anything unexpected means
 * no extra information rather than an error: stacks come from GitHub either way.
 */
export function localBranchesFromGtState(raw: string | null | undefined): string[] {
  if (!raw) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  }
  catch {
    return []
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return []

  const branches: string[] = []
  for (const [name, info] of Object.entries(parsed)) {
    if (typeof info !== 'object' || info === null) return []
    if ((info as { trunk?: unknown }).trunk !== true) branches.push(name)
  }
  return branches.sort()
}
