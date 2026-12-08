export const nowIso = () => new Date().toISOString()

/** Switching apps back and forth shouldn't sync or read everything each time. */
export const REFOCUS_AFTER_MS = 10_000
export const CLOSED_RETENTION_MS = 30 * 24 * 60 * 60_000
/** How long the sidebar holds still before stacks are named. */
export const STACK_NAMING_DEBOUNCE_MS = 1000
/**
 * How long after a change it looks for news. The first look is what records a repo's old
 * news, so only what arrives after it can notify.
 */
export const NOTIFY_DEBOUNCE_MS = 500
/** How long typing rests before the draft is saved. */
export const SAVE_DELAY_MS = 400
/** The app stays open in the menu bar for days, so it looks for a new version now and then. */
export const UPDATE_CHECK_EVERY_MS = 6 * 60 * 60 * 1000

const clockFormat = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' })

/** The time of day in the Mac's own format: "11:50", or "11:50 AM". */
export const clockTime = (at: string) => clockFormat.format(new Date(at))
