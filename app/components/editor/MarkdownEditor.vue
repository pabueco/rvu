<script setup lang="ts">
import { autocompletion, closeBrackets, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { markdown } from '@codemirror/lang-markdown'
import { EditorState } from '@codemirror/state'
import { EditorView, keymap, placeholder as placeholderExtension } from '@codemirror/view'
import { rankMentions, type MentionableUser } from '@core/actions/editing'

const props = defineProps<{
  modelValue: string
  placeholder?: string
  mentions: MentionableUser[]
  participants: string[]
}>()

const emit = defineEmits<{
  'update:modelValue': [value: string]
  'submit': []
  'submitAfterPush': []
  'attachment': []
}>()

const host = ref<HTMLElement | null>(null)
let view: EditorView | null = null

function mentionSource(context: CompletionContext): CompletionResult | null {
  const word = context.matchBefore(/(^|[\s(])@[\w-]*/)
  if (!word) return null
  const at = word.text.indexOf('@')
  const from = word.from + at
  return {
    from,
    filter: false,
    options: rankMentions(word.text.slice(at + 1), props.mentions, props.participants).map(user => ({
      label: `@${user.login}`,
      detail: user.name ?? undefined,
      apply: `@${user.login} `,
    })),
  }
}

/** Files can't be uploaded through GitHub's API, so these go to the handoff. */
function hasFiles(data: DataTransfer | null) {
  return Boolean(data && [...data.items].some(item => item.kind === 'file'))
}

const theme = EditorView.theme({
  '&': { fontSize: '13px', backgroundColor: 'transparent', color: 'var(--ui-text)', maxHeight: '320px' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--font-mono)', lineHeight: '1.5', overflow: 'auto' },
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
    fontSize: '13px',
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
    fontSize: '12px',
    fontStyle: 'normal',
    color: 'var(--ui-text-muted)',
  },
})

onMounted(() => {
  view = new EditorView({
    parent: host.value!,
    state: EditorState.create({
      doc: props.modelValue,
      extensions: [
        history(),
        markdown(),
        closeBrackets(),
        EditorView.lineWrapping,
        placeholderExtension(props.placeholder ?? ''),
        autocompletion({ override: [mentionSource], icons: false, activateOnTyping: true }),
        // Before the default keymap, so Mod-Enter doesn't insert a line.
        keymap.of([
          { key: 'Mod-Enter', preventDefault: true, run: () => { emit('submit'); return true } },
          { key: 'Mod-Shift-Enter', preventDefault: true, run: () => { emit('submitAfterPush'); return true } },
          // Leaves the editor, so the single-key shortcuts work again.
          { key: 'Escape', run: (target) => { target.contentDOM.blur(); return true } },
          ...historyKeymap,
          ...defaultKeymap,
        ]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) emit('update:modelValue', update.state.doc.toString())
        }),
        EditorView.domEventHandlers({
          paste(event) {
            if (!hasFiles(event.clipboardData)) return false
            event.preventDefault()
            emit('attachment')
            return true
          },
          dragover(event) {
            if (!hasFiles(event.dataTransfer)) return false
            event.preventDefault()
            return true
          },
          drop(event) {
            if (!hasFiles(event.dataTransfer)) return false
            event.preventDefault()
            emit('attachment')
            return true
          },
        }),
        theme,
      ],
    }),
  })
})

// Outside changes, such as clearing after a send.
watch(() => props.modelValue, (value) => {
  if (!view || value === view.state.doc.toString()) return
  view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: value } })
})

onBeforeUnmount(() => {
  view?.destroy()
  view = null
})

defineExpose({
  focus: () => view?.focus(),
  focusEnd() {
    if (!view) return
    view.dispatch({ selection: { anchor: view.state.doc.length } })
    view.focus()
  },
  /** Adds to the end, after a blank line, and leaves the cursor there. */
  appendBlock(text: string) {
    if (!view) return
    const doc = view.state.doc.toString()
    const gap = !doc || doc.endsWith('\n\n') ? '' : doc.endsWith('\n') ? '\n' : '\n\n'
    const insert = gap + text
    view.dispatch({
      changes: { from: doc.length, insert },
      selection: { anchor: doc.length + insert.length },
      scrollIntoView: true,
    })
    view.focus()
  },
  /** Inserts at the cursor, on its own line. */
  insertBlock(text: string) {
    if (!view) return
    const { from } = view.state.selection.main
    const line = view.state.doc.lineAt(from)
    const prefix = line.length > 0 && from === line.to ? '\n' : ''
    view.dispatch({
      changes: { from, insert: prefix + text },
      selection: { anchor: from + prefix.length + text.length },
    })
    view.focus()
  },
})
</script>

<template>
  <div ref="host" class="rounded-md border border-default bg-default focus-within:border-primary" />
</template>
