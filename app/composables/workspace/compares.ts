import type { CompareResult } from '@core/sync/interfaces'
import { services } from './services'

/** Compares read from GitHub. Two commits always compare the same, so they're kept for as long as the app runs. */
const compares = new Map<string, Promise<CompareResult>>()

export function compareOf(repo: string, base: string, head: string): Promise<CompareResult> {
  const key = `${repo}:${base}...${head}`
  const known = compares.get(key)
  if (known) return known

  const result = services().host.fetchCompare(repo, base, head)
  compares.set(key, result)
  result.catch(() => compares.delete(key))
  return result
}

/** Forgets every compare, so a story never answers from an earlier story's. */
export function clearCompares() {
  compares.clear()
}
