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

/** For links a program wrote behind text (OSC 8), like Claude Code's "Pull request". */
export function osc8Handler(options: TerminalLinkOptions): ILinkHandler {
  return {
    // For `file://`, which `linkForUri` reads as a path. It ignores any other scheme.
    allowNonHttpProtocols: true,
    activate(event, uri) {
      const link = linkForUri(uri)
      if (link && wantsOpen(event)) options.open(link)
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
  const buffer = term.buffer.active
  let first = lineNumber - 1
  while (first > 0 && buffer.getLine(first)?.isWrapped) first--
  let last = lineNumber - 1
  while (buffer.getLine(last + 1)?.isWrapped) last++

  const rows: Cell[][] = []
  for (let index = first; index <= last; index++) rows.push(cellsOf(buffer.getLine(index), term.cols))

  home ??= homeFolder()
  const homePath = await home
  const folder = options.folder()

  const found = await Promise.all(
    findPaths(rowsText(rows)).map(async match => {
      const path = resolvePath(match.path, folder, homePath)
      return path && (await pathIsFile(path)) ? { match, path } : null
    }),
  )

  return found.flatMap(item => {
    if (!item) return []

    const { start, end } = cellRanges(rows, item.match)
    // `first` counts from 0, the rows' `y` from 1, as the buffer's line numbers do.
    const range = { start: { x: start.x, y: start.y + first }, end: { x: end.x, y: end.y + first } }
    if (range.start.y > lineNumber || range.end.y < lineNumber) return []

    const link: TerminalLink = { kind: 'file', path: item.path, line: item.match.line }
    return [
      {
        range,
        text: item.path,
        activate: (event: MouseEvent) => {
          if (wantsOpen(event)) options.open(link)
        },
      },
    ]
  })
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
