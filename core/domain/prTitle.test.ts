import { describe, expect, it } from 'vitest'
import {
  compileTitleFormat,
  DEFAULT_TITLE_FORMAT,
  defaultTitleParser,
  descriptionReplacerFor,
  oneLine,
  shownDescription,
  titleParserFor,
  type TitleParser,
} from './prTitle'

function parser(format: string): TitleParser {
  const compiled = compileTitleFormat(format)
  if (!compiled.ok) throw new Error(compiled.error)
  return compiled.parser
}

const errorOf = (format: string) => {
  const compiled = compileTitleFormat(format)
  return compiled.ok ? null : compiled.error
}

describe('the default format', () => {
  const parse = defaultTitleParser

  it('reads type, scope and description', () => {
    expect(parse('fix(ui-forms): align field labels')).toEqual({
      type: 'fix',
      scope: 'ui-forms',
      description: 'align field labels',
    })
  })

  it('treats the scope as optional', () => {
    expect(parse('chore: bump deps')).toEqual({ type: 'chore', scope: null, description: 'bump deps' })
  })

  it('accepts a breaking-change marker', () => {
    expect(parse('feat(api)!: drop v1')).toEqual({ type: 'feat', scope: 'api', description: 'drop v1' })
    expect(parse('feat!: drop v1')).toEqual({ type: 'feat', scope: null, description: 'drop v1' })
  })

  it('keeps colons and parentheses in the description', () => {
    expect(parse('fix(a): handle b(c): d').description).toBe('handle b(c): d')
  })

  it.each([
    'Plain PR on trunk',
    'feat (d3-columns): a space before the scope',
    '[skip-ci] chore(ci): a prefix',
    'An ordinary sentence with: a colon',
    'feat(): an empty scope',
    'feat: ',
    '',
  ])("keeps the full text when a title doesn't match: %j", title => {
    expect(parse(title)).toEqual({ type: null, scope: null, description: title })
  })
})

describe('custom formats', () => {
  it('reads other shapes', () => {
    expect(parser('<type> | <scope> | <description>')('ABC-12 | login | fix the form')).toEqual({
      type: 'ABC-12',
      scope: 'login',
      description: 'fix the form',
    })
  })

  it('works with only a description and a literal prefix', () => {
    expect(parser('PR: <description>')('PR: hello')).toEqual({
      type: null,
      scope: null,
      description: 'hello',
    })
  })

  it('treats regex characters in a format as plain text', () => {
    const parse = parser('<type>.*+?^${}|<description>')
    expect(parse('a.*+?^${}|b')).toEqual({ type: 'a', scope: null, description: 'b' })
    expect(parse('axxb').type).toBeNull()
    expect(parser('<type>-/<description>')('a-/b').description).toBe('b')
  })

  it('supports nested optional parts', () => {
    const parse = parser('<type>[ [(<scope>)] x]: <description>')
    expect(parse('fix: d')).toEqual({ type: 'fix', scope: null, description: 'd' })
    expect(parse('fix  x: d')).toEqual({ type: 'fix', scope: null, description: 'd' })
    expect(parse('fix (a) x: d')).toEqual({ type: 'fix', scope: 'a', description: 'd' })
  })

  it('lets a backslash make a bracket or angle bracket literal', () => {
    expect(parser('\\[<type>\\] <description>')('[fix] done')).toEqual({
      type: 'fix',
      scope: null,
      description: 'done',
    })
    expect(parser('\\<b\\> <description>')('<b> done').description).toBe('done')
  })

  it('ignores surrounding space in a title', () => {
    expect(defaultTitleParser('  fix: a  ').description).toBe('a')
  })

  it('stays fast on a long title that nearly matches', () => {
    const started = performance.now()
    parser(DEFAULT_TITLE_FORMAT)(`${'a'.repeat(300)}(${'b'.repeat(300)}`)
    expect(performance.now() - started).toBeLessThan(50)
  })
})

describe('invalid formats', () => {
  it.each([
    ['', 'needs <description>'],
    ['<type>: x', 'needs <description>'],
    ['<description> <description>', 'once'],
    ['<type><type><description>', 'once'],
    ['<title>: <description>', '<title>'],
    ['<description', 'closing'],
    ['[<description>', 'closing ]'],
    ['<description>]', 'opening ['],
    ['[<description>]', 'can’t be optional'],
    ['<description>\\', 'nothing after'],
  ])('rejects %j', (format, message) => {
    expect(errorOf(format)).toContain(message)
  })

  it('rejects a very long format', () => {
    expect(errorOf(`${'x'.repeat(201)}<description>`)).toContain('too long')
  })
})

describe('saved formats', () => {
  it('uses the saved format', () => {
    expect(titleParserFor('<type> - <description>')('a - b')).toEqual({ type: 'a', scope: null, description: 'b' })
  })

  it('falls back to the default when nothing is saved or it no longer compiles', () => {
    expect(titleParserFor(null)('fix: a').type).toBe('fix')
    expect(titleParserFor('<nope>')('fix: a').type).toBe('fix')
  })
})

describe('replacing the description', () => {
  const replace = descriptionReplacerFor(DEFAULT_TITLE_FORMAT)

  it('keeps the type, scope and breaking marker', () => {
    expect(replace('fix(app): keep it', 'keep the session')).toBe('fix(app): keep the session')
    expect(replace('feat(api)!: drop v1', 'drop v2')).toBe('feat(api)!: drop v2')
  })

  it('replaces the matched description, not the same text in the prefix', () => {
    expect(replace('fix(fix): fix', 'mend')).toBe('fix(fix): mend')
  })

  it('keeps whitespace around the title', () => {
    expect(replace('  fix: a  ', 'b')).toBe('  fix: b  ')
  })

  it("replaces the whole title when it doesn't match", () => {
    expect(replace('Plain PR on trunk', 'Plain PR')).toBe('Plain PR')
  })

  it('finds a description that isn’t last', () => {
    expect(descriptionReplacerFor('<description> (<scope>)')('fix the form (login)', 'new form')).toBe(
      'new form (login)',
    )
  })

  it('falls back to the default format, as the parser does', () => {
    expect(descriptionReplacerFor('<nope>')('fix: a', 'b')).toBe('fix: b')
    expect(descriptionReplacerFor(null)('fix: a', 'b')).toBe('fix: b')
  })
})

describe('oneLine', () => {
  it('turns line breaks into single spaces', () => {
    expect(oneLine('keep\nthe  \r\n  session')).toBe('keep the session')
    expect(oneLine('one line')).toBe('one line')
  })
})

describe('shownDescription', () => {
  it('capitalizes a description whose type was split off', () => {
    expect(shownDescription({ type: 'feat', description: 'use shared header' })).toBe('Use shared header')
  })

  it('leaves a title without a type as written', () => {
    expect(shownDescription({ type: null, description: 'use shared header' })).toBe('use shared header')
  })
})
