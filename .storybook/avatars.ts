import type { Actor } from '@core/domain/types'

/**
 * Stands in for `app/lib/avatars.ts`: the fixture logins belong to real GitHub accounts, whose
 * pictures shouldn't show in stories or the README's screenshots. Each login gets its own
 * abstract picture, drawn here, so nothing loads from the network.
 */
export function avatarUrl(actor: Actor): string {
  const hash = Array.from(actor.login, c => c.charCodeAt(0)).reduce((h, code) => (h * 31 + code) >>> 0, 7)
  const hue = hash % 360
  const accent = (hue + 40 + (hash % 120)) % 360
  const x = 8 + (hash % 32)
  const y = 12 + ((hash >> 5) % 28)
  const turn = (hash >> 3) % 90

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">
    <rect width="48" height="48" fill="hsl(${hue} 45% 38%)"/>
    <circle cx="${x}" cy="${y}" r="18" fill="hsl(${accent} 60% 62%)"/>
    <rect x="22" y="26" width="30" height="30" rx="6" transform="rotate(${turn} 37 41)" fill="hsl(${hue} 55% 22%)" opacity="0.85"/>
  </svg>`
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}
