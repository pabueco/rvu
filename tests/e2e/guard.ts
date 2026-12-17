export const SANDBOX = 'pabueco/codecomms-sandbox'

/** Anything that writes to GitHub has to go through this. */
export function assertSandbox(repo: string) {
  if (repo !== SANDBOX) throw new Error(`Refusing to write to ${repo}: tests only write to ${SANDBOX}`)
}
