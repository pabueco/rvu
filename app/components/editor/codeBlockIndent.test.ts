import { markdown } from '@codemirror/lang-markdown'
import { EditorState, type StateCommand } from '@codemirror/state'
import { describe, expect, it } from 'vitest'
import { codeIndentUnit, indentCode, outdentCode } from './codeBlockIndent'

/** Runs a command on lines of text, where `|` marks the cursor, or both ends of a selection. */
function run(command: StateCommand, ...lines: string[]) {
  const [before = '', selected = '', after] = lines.join('\n').split('|')
  const hasSelection = after !== undefined

  let state = EditorState.create({
    doc: before + selected + (after ?? ''),
    selection: { anchor: before.length, head: before.length + (hasSelection ? selected.length : 0) },
    extensions: [markdown(), codeIndentUnit],
  })
  const handled = command({ state, dispatch: transaction => (state = transaction.state) })

  return { handled, lines: state.doc.toString().split('\n') }
}

describe('in a code block', () => {
  it('indents the line', () => {
    expect(run(indentCode, '```ts', 'fo|o', '```')).toEqual({ handled: true, lines: ['```ts', '  foo', '```'] })
  })

  it('outdents the line', () => {
    expect(run(outdentCode, '```ts', '    fo|o', '```')).toEqual({ handled: true, lines: ['```ts', '  foo', '```'] })
  })

  it('indents every selected line', () => {
    expect(run(indentCode, '```', '|a', 'b|', '```').lines).toEqual(['```', '  a', '  b', '```'])
  })

  it('indents in a block that is not closed yet', () => {
    expect(run(indentCode, 'Like this:', '', '```', '|')).toEqual({
      handled: true,
      lines: ['Like this:', '', '```', '  '],
    })
  })

  it('keeps the tabs of tab-indented code', () => {
    expect(run(indentCode, '```', '\tfo|o', '```').lines).toEqual(['```', '\t\tfoo', '```'])
    expect(run(outdentCode, '```', '\t\tfo|o', '```').lines).toEqual(['```', '\tfoo', '```'])
  })
})

describe('outside a code block', () => {
  it.each([
    ['in prose', ['  he|llo']],
    ['after a closed block', ['```', 'foo', '```', '  he|llo']],
    ['when the selection reaches out of the block', ['```', '  f|oo', '```', '  he|llo']],
    ['when the selection spans two blocks', ['```', '  f|oo', '```', '', '```', '  b|ar', '```']],
  ])('leaves the key alone %s', (_, lines) => {
    const untouched = { handled: false, lines: lines.map(line => line.replace('|', '')) }

    expect(run(indentCode, ...lines)).toEqual(untouched)
    expect(run(outdentCode, ...lines)).toEqual(untouched)
  })
})
