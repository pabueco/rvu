/**
 * One read per key, shared by everyone who asks. A read that failed is forgotten, so asking again tries again.
 * `keepMs` forgets an answer that long after it came. Without it, it's kept.
 */
export function remembered<T>(
  cache: Map<string, Promise<T>>,
  key: string,
  read: () => Promise<T>,
  keepMs?: number,
): Promise<T> {
  const known = cache.get(key)
  if (known) return known

  const forget = () => cache.delete(key)
  const result = read()
  cache.set(key, result)
  result.then(() => {
    if (keepMs !== undefined) setTimeout(forget, keepMs)
  }, forget)
  return result
}
