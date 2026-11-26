import { EditorView } from '@codemirror/view'

export const markdownEditorTheme = EditorView.theme({
  '&': {
    fontSize: 'var(--content-font-size)',
    backgroundColor: 'transparent',
    color: 'var(--ui-text)',
    height: '100%',
    maxHeight: 'var(--editor-max-height, 320px)',
  },
  '&.cm-focused': { outline: 'none' },
  // Lines wrap, so sideways scrolling is never needed. Allowing it makes an empty editor
  // start a scrollbar taller, from the wide line CodeMirror briefly adds to measure text.
  '.cm-scroller': {
    fontFamily: 'var(--font-mono)',
    fontFeatureSettings: 'var(--font-mono--font-feature-settings)',
    lineHeight: '1.5',
    overflowX: 'hidden',
    overflowY: 'auto',
  },
  '.cm-content': { caretColor: 'var(--ui-text-highlighted)', minHeight: '72px', padding: '8px 0' },
  '.cm-line': { padding: '0 10px' },
  '.cm-cursor': { borderLeftColor: 'var(--ui-text-highlighted)' },
  '.cm-placeholder': { color: 'var(--ui-text-dimmed)' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': {
    backgroundColor: 'color-mix(in oklab, var(--ui-primary) 30%, transparent)',
  },
  // Styled like the app's dropdown menus. The nesting has to match CodeMirror's own
  // rule, which sets a generic monospace font and a short, scrolling list.
  '.cm-tooltip.cm-tooltip-autocomplete': {
    backgroundColor: 'var(--ui-bg)',
    color: 'var(--ui-text)',
    border: '1px solid var(--ui-border)',
    borderRadius: 'calc(var(--ui-radius) * 1.5)',
    boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.25), 0 4px 6px -4px rgb(0 0 0 / 0.25)',
    overflow: 'hidden',
  },
  '.cm-tooltip.cm-tooltip-autocomplete > ul': {
    fontFamily: 'var(--font-mono)',
    fontFeatureSettings: 'var(--font-mono--font-feature-settings)',
    fontSize: 'var(--text-sm)',
    width: '340px',
    maxWidth: 'min(340px, 90vw)',
    maxHeight: 'none',
    padding: '4px',
  },
  '.cm-tooltip.cm-tooltip-autocomplete > ul > li': {
    display: 'flex',
    alignItems: 'baseline',
    gap: '8px',
    padding: '4px 8px',
    lineHeight: '20px',
    borderRadius: 'var(--ui-radius)',
  },
  '.cm-tooltip.cm-tooltip-autocomplete > ul > li:hover': {
    backgroundColor: 'var(--ui-bg-elevated)',
  },
  '.cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]': {
    backgroundColor: 'var(--ui-bg-accented)',
    color: 'var(--ui-text-highlighted)',
  },
  '.cm-tooltip-autocomplete .cm-completionLabel': {
    flex: 'none',
    maxWidth: '100%',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
  '.cm-tooltip-autocomplete .cm-completionDetail': {
    flex: '1',
    minWidth: '0',
    margin: '0',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    fontFamily: 'var(--font-sans)',
    fontSize: 'var(--text-xs)',
    fontStyle: 'normal',
    color: 'var(--ui-text-muted)',
  },
})
