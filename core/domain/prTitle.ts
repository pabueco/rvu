import { capitalizeFirst } from './words'

export interface ParsedTitle {
  type: string | null
  scope: string | null
  /** The whole title when it doesn't match the format. */
  description: string
}

export type TitleParser = (title: string) => ParsedTitle

/**
 * The description as shown. A split-off type leaves it mid-sentence, so it reads better
 * capitalized. Display only: the stored description keeps its casing for editing.
 */
export const shownDescription = (title: Pick<ParsedTitle, 'type' | 'description'>) =>
  title.type ? capitalizeFirst(title.description) : title.description

/** The title with its description swapped for another, and everything around it kept as it was. */
export type DescriptionReplacer = (title: string, description: string) => string

export type CompiledFormat =
  { ok: true; parser: TitleParser; replaceDescription: DescriptionReplacer } | { ok: false; error: string }

/** Conventional commits, which is what most repos use. */
export const DEFAULT_TITLE_FORMAT = '<type>[(<scope>)][!]: <description>'

const MAX_FORMAT_LENGTH = 200

/**
 * A type is one word, or an ordinary sentence with a colon would parse as one.
 * The description has to contain something.
 */
const PLACEHOLDERS: Record<string, string> = {
  type: '(?<type>[^\\s()\\[\\]:]+?)',
  scope: '(?<scope>.+?)',
  description: '(?<description>\\S.*?)',
}

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&')

/**
 * Formats are a small template language rather than regexes, so what the user
 * types can only ever be placeholders and escaped text, and a bad format can't
 * hang the app. `<type>`, `<scope>` and `<description>` are the placeholders,
 * `[...]` is optional, and a backslash makes the next character literal.
 */
export function compileTitleFormat(format: string): CompiledFormat {
  const fail = (error: string): CompiledFormat => ({ ok: false, error })
  if (format.length > MAX_FORMAT_LENGTH)
    return fail(`That format is too long. Keep it under ${MAX_FORMAT_LENGTH} characters.`)

  const used = new Set<string>()
  let source = ''
  let depth = 0
  let descriptionOptional = false

  for (let i = 0; i < format.length; i++) {
    const char = format[i]!
    if (char === '\\') {
      const next = format[++i]
      if (next === undefined) return fail('A backslash has nothing after it.')
      source += escapeRegex(next)
    } else if (char === '[') {
      source += '(?:'
      depth++
    } else if (char === ']') {
      if (depth === 0) return fail('There’s a ] without an opening [.')
      source += ')?'
      depth--
    } else if (char === '<') {
      const end = format.indexOf('>', i)
      if (end === -1) return fail('There’s a < without a closing >.')
      const name = format.slice(i + 1, end)
      const pattern = PLACEHOLDERS[name]
      if (!pattern) return fail(`<${name}> isn’t a placeholder. Use <type>, <scope> or <description>.`)
      if (used.has(name)) return fail(`<${name}> can only appear once.`)
      used.add(name)
      if (name === 'description' && depth > 0) descriptionOptional = true
      source += pattern
      i = end
    } else {
      source += escapeRegex(char)
    }
  }

  if (depth > 0) return fail('There’s a [ without a closing ].')
  if (!used.has('description')) return fail('The format needs <description>.')
  if (descriptionOptional) return fail('<description> can’t be optional.')

  // `d` records where each group matched, so a description can be replaced in place.
  const regex = new RegExp(`^${source}$`, 'd')
  return {
    ok: true,
    parser(title) {
      const groups = regex.exec(title.trim())?.groups
      if (!groups?.description) return { type: null, scope: null, description: title }
      return {
        type: groups.type ?? null,
        scope: groups.scope?.trim() || null,
        description: groups.description,
      }
    },
    replaceDescription(title, description) {
      const span = regex.exec(title.trim())?.indices?.groups?.description
      // Without a match, the whole title is the description.
      if (!span) return description
      // The match ran on the trimmed title, so its offsets start after the leading whitespace.
      const offset = title.length - title.trimStart().length
      return title.slice(0, offset + span[0]) + description + title.slice(offset + span[1])
    },
  }
}

const compiledDefault = compileTitleFormat(DEFAULT_TITLE_FORMAT)

export const defaultTitleParser: TitleParser = compiledDefault.ok
  ? compiledDefault.parser
  : title => ({ type: null, scope: null, description: title })

const defaultDescriptionReplacer: DescriptionReplacer = compiledDefault.ok
  ? compiledDefault.replaceDescription
  : (_title, description) => description

/** The parser for a saved format. One that no longer compiles falls back to the default. */
export function titleParserFor(format: string | null | undefined): TitleParser {
  if (!format) return defaultTitleParser
  const compiled = compileTitleFormat(format)
  return compiled.ok ? compiled.parser : defaultTitleParser
}

/** The replacer for a saved format, falling back to the default as `titleParserFor` does. */
export function descriptionReplacerFor(format: string | null | undefined): DescriptionReplacer {
  if (!format) return defaultDescriptionReplacer
  const compiled = compileTitleFormat(format)
  return compiled.ok ? compiled.replaceDescription : defaultDescriptionReplacer
}

/** A title is one line, so pasted line breaks, and the space around them, become one space. */
export const oneLine = (text: string) => text.replace(/\s*[\r\n]+\s*/g, ' ')
