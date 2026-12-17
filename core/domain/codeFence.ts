/** Fenced one backtick longer than any run inside, so a hunk of markdown can't close it early. */
export function fenced(text: string, language: string): string {
  const longestRun = Math.max(0, ...(text.match(/`+/g) ?? []).map(run => run.length))
  const fence = '`'.repeat(Math.max(3, longestRun + 1))

  return `${fence}${language}\n${text}\n${fence}`
}
