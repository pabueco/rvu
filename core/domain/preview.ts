/** One line of plain text for a thread card, from a comment's markdown. */
export function previewOf(body: string | undefined, maxLength = 140): string {
  if (!body) return ''
  const text = body
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/```[\s\S]*?(```|$)/g, ' [code] ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' [image] ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/^[ \t]*(#{1,6}|>+|[-*+]|\d+\.)[ \t]+/gm, '')
    .replace(/(\*\*|__|~~|`)/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  return text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text
}

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 31_536_000],
  ['month', 2_592_000],
  ['week', 604_800],
  ['day', 86_400],
  ['hour', 3_600],
  ['minute', 60],
  ['second', 1],
]

/** "40s", "3h", "2d". Compact, for narrow places. */
export function shortDuration(ms: number): string {
  const seconds = Math.max(0, ms / 1000)
  for (const [unit, size] of UNITS) {
    if (seconds >= size) return `${Math.floor(seconds / size)}${unit === 'month' ? 'mo' : unit[0]}`
  }
  return '0s'
}

/** "3h", "2d", "now". Compact, for narrow cards. */
export function shortAgo(iso: string, now: number): string {
  const ms = now - new Date(iso).getTime()
  return ms < 60_000 ? 'now' : shortDuration(ms)
}

/** "12m ago", or "just now": how long ago, in words. */
export function agoText(iso: string, now: number): string {
  const ago = shortAgo(iso, now)
  return ago === 'now' ? 'just now' : `${ago} ago`
}

/** When a push came, as its markers and the starting-point menu show it: "~2h" when the time is only a guess. */
export function agoLabel(at: string, now: number, approx = false): string {
  return `${approx ? '~' : ''}${shortAgo(at, now)}`
}
