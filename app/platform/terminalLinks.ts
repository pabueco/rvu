import { WebLinksAddon } from '@xterm/addon-web-links'
import type { IBufferLine, ILink, ILinkHandler, Terminal } from '@xterm/xterm'
import {
  cellRanges,
  findPaths,
  linkForUri,
  resolvePath,
  rowsText,
  type Cell,
  type TerminalLink,
} from '@core/actions/terminalLinks'
import { homeFolder, pathIsFile } from './tauri'

/** What a terminal's links need from the run it shows. */
export interface TerminalLinkOptions {
  /** Where relative paths start. A getter, as a run's folder can still be unknown when its terminal is made. */
  folder: () => string | null
  open: (link: TerminalLink) => void
}

/** Every link opens on ⌘-click only: a plain click belongs to the program, which may use the mouse. */
const wantsOpen = (event: MouseEvent) => event.metaKey

let home: Promise<string> | null = null

/** Asked once. A failure is asked again on the next hover, rather than keeping every path unlinked. */
function homePath(): Promise<string> {
  home ??= homeFolder().catch((e: unknown) => {
    home = null
    throw e
  })
  return home
}

/** For links a program wrote behind text (OSC 8), like Claude Code's "Pull request". */
export function osc8Handler(options: TerminalLinkOptions): ILinkHandler {
  return {
    // For `file://`, which `linkForUri` reads as a path. It ignores any other scheme.
    allowNonHttpProtocols: true,
    activate(event, uri) {
      const link = linkForUri(uri)
      if (!link || !wantsOpen(event)) return
      if (link.kind === 'web') {
        options.open(link)
        return
      }

      // As for paths written out: a file that isn't there opens nothing.
      pathIsFile(link.path)
        .then(exists => exists && options.open(link))
        .catch((e: unknown) => console.error('Couldn’t check a terminal link’s file', e))
    },
  }
}

/** Underlines web addresses written out, and paths to files that exist, and opens them on ⌘-click. */
export function registerTerminalLinks(term: Terminal, options: TerminalLinkOptions) {
  term.loadAddon(
    new WebLinksAddon((event, url) => {
      if (wantsOpen(event)) options.open({ kind: 'web', url })
    }),
  )
  term.registerLinkProvider({
    provideLinks(lineNumber, callback) {
      pathLinks(term, options, lineNumber)
        .then(links => callback(links.length ? links : undefined))
        .catch((e: unknown) => {
          console.error('Couldn’t find the paths in a terminal line', e)
          callback(undefined)
        })
    },
  })
}

/** The links on a row, `lineNumber` counting from 1. A path wrapped onto other rows is found as a whole. */
async function pathLinks(term: Terminal, options: TerminalLinkOptions, lineNumber: number): Promise<ILink[]> {
  const { first, rows } = wrappedRows(term, lineNumber)
  const home = await homePath()
  const folder = options.folder()

  // Only the paths on this row, as xterm asks again for each row a long line wraps onto.
  const onRow = findPaths(rowsText(rows)).flatMap(match => {
    const { start, end } = cellRanges(rows, match)
    // `first` counts from 0, the rows' `y` from 1, as the buffer's line numbers do.
    const range = { start: { x: start.x, y: start.y + first }, end: { x: end.x, y: end.y + first } }
    const path = resolvePath(match.path, folder, home)
    const touchesRow = range.start.y <= lineNumber && range.end.y >= lineNumber
    return path && touchesRow ? [{ range, link: { kind: 'file', path, line: match.line } satisfies TerminalLink }] : []
  })

  const exists = await Promise.all(onRow.map(found => pathIsFile(found.link.path)))

  return onRow
    .filter((_, index) => exists[index])
    .map(({ range, link }) => ({
      range,
      text: link.path,
      activate: (event: MouseEvent) => {
        if (wantsOpen(event)) options.open(link)
      },
    }))
}

/** The rows of the logical line `lineNumber` is in, which the terminal wrapped, and the index of the first. */
function wrappedRows(term: Terminal, lineNumber: number): { first: number; rows: Cell[][] } {
  const buffer = term.buffer.active
  let first = lineNumber - 1
  while (first > 0 && buffer.getLine(first)?.isWrapped) first--
  let last = lineNumber - 1
  while (buffer.getLine(last + 1)?.isWrapped) last++

  const rows: Cell[][] = []
  for (let index = first; index <= last; index++) rows.push(cellsOf(buffer.getLine(index), term.cols))
  return { first, rows }
}

function cellsOf(line: IBufferLine | undefined, cols: number): Cell[] {
  if (!line) return []

  const cells: Cell[] = []
  for (let x = 0; x < cols; x++) {
    const cell = line.getCell(x)
    cells.push({ chars: cell?.getChars() ?? '', width: cell?.getWidth() ?? 1 })
  }
  return cells
}
