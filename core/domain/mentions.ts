const MENTION = /(^|[^\w`/.-])@([a-zA-Z\d](?:[a-zA-Z\d-]*[a-zA-Z\d])?)(?![\w/-])/g

/** Removes code, where an @login isn't a mention. */
function stripCode(body: string): string {
  return body.replace(/```[\s\S]*?(```|$)/g, ' ').replace(/`[^`\n]*`/g, ' ')
}

export function mentionsLogin(body: string | undefined, login: string): boolean {
  if (!body) return false
  const target = login.toLowerCase()
  for (const match of stripCode(body).matchAll(MENTION)) {
    if (match[2]!.toLowerCase() === target) return true
  }
  return false
}
