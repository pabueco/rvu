import { FitAddon } from '@xterm/addon-fit'
import { Unicode11Addon } from '@xterm/addon-unicode11'
import { Terminal, type ITheme } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { errorText } from '~/lib/errorText'
import { osc8Handler, registerTerminalLinks, type TerminalLinkOptions } from './terminalLinks'
import { runAttach, runInput, runResize } from './runs'

export interface TerminalEntry {
  term: Terminal
  fit: FitAddon
}

/**
 * One terminal per run, made the first time it's shown and kept until the run is
 * dismissed. A hidden one keeps its exact state, so switching runs costs nothing.
 * Replaying output into one shared terminal would send a program's terminal
 * queries' answers again, and garble full-screen programs at another size.
 */
const entries = new Map<string, TerminalEntry>()

/** What a new run starts at: the size the last shown terminal measured. */
let lastSize = { cols: 100, rows: 30 }
/**
 * The code font if a canvas can draw it, or else Menlo, which ships with macOS. Not its
 * feature settings: the terminal draws a grid of cells, which ligatures would break.
 */
const DEFAULT_FONT_FAMILY = 'Menlo, monospace'
let font = { size: 13, family: DEFAULT_FONT_FAMILY }

export const lastTerminalSize = () => lastSize

/**
 * Any CSS color, as `#rrggbb`, which is what xterm reads. The theme's are `oklch()`,
 * which WebKit's canvas hands back unchanged as a style, so this paints a pixel and
 * reads that.
 */
function toHex(color: string): string {
  const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  if (!context) return color
  context.fillStyle = color
  context.fillRect(0, 0, 1, 1)
  const [r, g, b] = context.getImageData(0, 0, 1, 1).data
  return `#${[r, g, b].map(n => (n ?? 0).toString(16).padStart(2, '0')).join('')}`
}

/** From the app's own tokens, so terminals follow its light and dark themes. */
function theme(): ITheme {
  const style = getComputedStyle(document.documentElement)
  const token = (name: string) => toHex(style.getPropertyValue(name).trim())
  return {
    background: token('--ui-bg'),
    foreground: token('--ui-text'),
    cursor: token('--ui-text-highlighted'),
    cursorAccent: token('--ui-bg'),
    selectionBackground: `${token('--ui-primary')}55`,
  }
}

/**
 * xterm sends the same for Shift+Enter as for Enter, so an agent would submit its prompt.
 * This sends what Option+Enter does, which agents take as a new line. xterm 6.1 can tell
 * the keys apart through the Kitty keyboard protocol, so this can go once we're on it.
 */
function sendNewLineOnShiftEnter(term: Terminal) {
  term.attachCustomKeyEventHandler(event => {
    if (event.key !== 'Enter' || !event.shiftKey) return true

    // A keypress would follow otherwise, which xterm sends as a plain Enter.
    event.preventDefault()
    if (event.type === 'keydown') term.input('\x1b\r')
    return false
  })
}

/**
 * The run's terminal, made and attached to the run's output if it's new.
 * `interactive` decides whether typing reaches the program, `isRunning` whether
 * there's a program left to type to or resize, and `links` what its links open.
 */
export function terminalFor(
  runId: string,
  interactive: boolean,
  isRunning: () => boolean,
  links: TerminalLinkOptions,
): TerminalEntry {
  const existing = entries.get(runId)
  if (existing) return existing

  const term = new Terminal({
    allowProposedApi: true,
    disableStdin: !interactive,
    // Piped output has bare line breaks, which would only move down a line.
    convertEol: !interactive,
    cursorBlink: interactive,
    cursorInactiveStyle: 'none',
    fontFamily: font.family,
    fontSize: font.size,
    scrollback: 10_000,
    macOptionIsMeta: false,
    theme: theme(),
    linkHandler: osc8Handler(links),
  })
  const fit = new FitAddon()
  term.loadAddon(fit)
  term.loadAddon(new Unicode11Addon())
  term.unicode.activeVersion = '11'
  registerTerminalLinks(term, links)
  sendNewLineOnShiftEnter(term)
  term.onData(data => {
    if (interactive && isRunning()) void runInput(runId, data)
  })
  term.onResize(({ cols, rows }) => {
    lastSize = { cols, rows }
    if (isRunning()) void runResize(runId, cols, rows)
  })

  const entry = { term, fit }
  entries.set(runId, entry)
  void runAttach(runId, bytes => term.write(bytes)).catch((e: unknown) => {
    term.write(`\r\n[Couldn’t show this run’s output: ${errorText(e)}]\r\n`)
  })
  return entry
}

export function disposeTerminal(runId: string) {
  entries.get(runId)?.term.dispose()
  entries.delete(runId)
}

const PROBE_TEXT = 'W'.repeat(10)

/**
 * Whether a canvas draws `family` as the page does. xterm measures and draws in canvases,
 * and WebKit's can't see fonts installed only for the user (`~/Library/Fonts`): they fall
 * back to serif, which spreads every cell and draws the rest in another font.
 */
function canvasDrawsLikePage(family: string): boolean {
  const cssFont = `16px ${family}`
  const context = document.createElement('canvas').getContext('2d')
  if (!context) return false
  context.font = cssFont
  const canvasWidth = context.measureText(PROBE_TEXT).width

  const probe = document.createElement('span')
  probe.style.font = cssFont
  probe.style.position = 'absolute'
  probe.style.visibility = 'hidden'
  probe.textContent = PROBE_TEXT
  document.body.appendChild(probe)
  const pageWidth = probe.getBoundingClientRect().width
  probe.remove()

  return Math.abs(canvasWidth - pageWidth) < 0.5
}

/** `family` is a CSS font-family list, or empty for the default. */
export function setTerminalFont(size: number, family: string) {
  const usable = family && canvasDrawsLikePage(family)
  font = { size, family: usable ? family : DEFAULT_FONT_FAMILY }
  for (const { term } of entries.values()) {
    term.options.fontSize = font.size
    term.options.fontFamily = font.family
  }
}

export function refreshTerminalThemes() {
  const next = theme()
  for (const { term } of entries.values()) term.options.theme = next
}
