/** A `vscode://` link to a file in a local checkout. */
export function vscodeLink(checkout: string, path: string, line: number | null | undefined): string {
  const root = checkout.replace(/\/+$/, '')
  const encoded = `${root}/${path}`.split('/').map(encodeURIComponent).join('/')
  return `vscode://file${encoded}${line ? `:${line}` : ''}`
}
