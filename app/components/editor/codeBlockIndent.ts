import { indentLess, indentMore } from '@codemirror/commands'
import { indentUnit, syntaxTree } from '@codemirror/language'
import type { EditorState, SelectionRange, StateCommand } from '@codemirror/state'

/** A block that isn't closed yet counts too: to markdown, it runs to the end of the text. */
function isInCodeBlock(state: EditorState, range: SelectionRange) {
  let node = syntaxTree(state).resolveInner(range.from, -1)
  while (node.name !== 'FencedCode' && node.parent) node = node.parent

  return node.name === 'FencedCode' && range.to <= node.to
}

/** Elsewhere the key isn't handled, so Tab still moves the focus. */
const onlyInCodeBlocks =
  (command: StateCommand): StateCommand =>
  target =>
    target.state.selection.ranges.every(range => isInCodeBlock(target.state, range)) && command(target)

export const indentCode = onlyInCodeBlocks(indentMore)
export const outdentCode = onlyInCodeBlocks(indentLess)

/** Follows the text, because outdenting rewrites a line's remaining tabs when the unit is spaces. */
export const codeIndentUnit = indentUnit.compute(['doc'], state => (/^\t/m.test(state.doc.toString()) ? '\t' : '  '))
