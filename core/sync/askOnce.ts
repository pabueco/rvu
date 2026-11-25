/**
 * Asks the host about each key once, however many callers find it unknown at the same
 * time. A key is asked again only after asking about it failed. Callers that found
 * nothing new to ask can still wait, with `settled`, for the answers others are getting.
 */
export class AskOnce {
  private readonly asked = new Set<string>()
  private readonly running = new Set<Promise<void>>()

  has(key: string): boolean {
    return this.asked.has(key)
  }

  /** Marks `keys` as asked while `run` asks about them. A failure frees them and is passed on. */
  ask(keys: string[], run: () => Promise<void>): Promise<void> {
    for (const key of keys) this.asked.add(key)
    const asking = run().catch((e: unknown) => {
      for (const key of keys) this.asked.delete(key)
      throw e
    })
    const tracked = asking.then(
      () => {},
      () => {},
    )
    this.running.add(tracked)
    void tracked.finally(() => this.running.delete(tracked))
    return asking
  }

  /** Every ask still running, whoever started it. Never fails: each failure is its starter's to report. */
  async settled(): Promise<void> {
    await Promise.all([...this.running])
  }
}
