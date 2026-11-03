export interface ParsedTitle {
  type: string | null
  scope: string | null
  /** The whole title when it doesn't match the format. */
  description: string
}

export type TitleParser = (title: string) => ParsedTitle

export type CompiledFormat =
  | { ok: true, parser: TitleParser }
  | { ok: false, error: string }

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
  if (format.length > MAX_FORMAT_LENGTH) return fail(`That format is too long. Keep it under ${MAX_FORMAT_LENGTH} characters.`)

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
    }
    else if (char === '[') {
      source += '(?:'
      depth++
    }
    else if (char === ']') {
      if (depth === 0) return fail('There’s a ] without an opening [.')
      source += ')?'
      depth--
    }
    else if (char === '<') {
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
    }
    else {
      source += escapeRegex(char)
    }
  }

  if (depth > 0) return fail('There’s a [ without a closing ].')
  if (!used.has('description')) return fail('The format needs <description>.')
  if (descriptionOptional) return fail('<description> can’t be optional.')

  const regex = new RegExp(`^${source}$`)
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
  }
}

const compiledDefault = compileTitleFormat(DEFAULT_TITLE_FORMAT)

export const defaultTitleParser: TitleParser = compiledDefault.ok
  ? compiledDefault.parser
  : title => ({ type: null, scope: null, description: title })

/** The parser for a saved format. One that no longer compiles falls back to the default. */
export function titleParserFor(format: string | null | undefined): TitleParser {
  if (!format) return defaultTitleParser
  const compiled = compileTitleFormat(format)
  return compiled.ok ? compiled.parser : defaultTitleParser
}
