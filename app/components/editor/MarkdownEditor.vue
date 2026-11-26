<script setup lang="ts">
import { autocompletion, closeBrackets, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { markdown } from '@codemirror/lang-markdown'
import { Compartment, EditorState, Transaction } from '@codemirror/state'
import { dropCursor, EditorView, keymap, placeholder as placeholderExtension } from '@codemirror/view'
import { blockAt, placeholderEdit } from '@core/compose/attachments'
import { rankMentions, type MentionableUser } from '@core/compose/editing'
import type { EditorHandle } from './editorHandle'

const props = defineProps<{
  modelValue: string
  placeholder?: string
  mentions: MentionableUser[]
  participants: string[]
  /** Fills the height it's given, instead of growing with the text up to a limit. */
  fill?: boolean
  readOnly?: boolean
}>()

const emit = defineEmits<{
  'update:modelValue': [value: string]
  submit: []
  submitAlternative: []
  /** Files pasted or dropped, and the part of the document they go in place of. */
  files: [files: File[], from: number, to: number]
  /** How far through the text the writer is, from 0 to 1. */
  position: [position: number]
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

function hasFiles(data: DataTransfer | null) {
  return Boolean(data && [...data.items].some(item => item.kind === 'file'))
}

const filesIn = (data: DataTransfer) =>
  [...data.items].flatMap(item => {
    const file = item.kind === 'file' ? item.getAsFile() : null
    return file ? [file] : []
  })

const theme = EditorView.theme({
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

/** The placeholder can change while the editor lives, such as when choosing to review. */
const placeholderSlot = new Compartment()
const readOnlySlot = new Compartment()

onMounted(() => {
  view = new EditorView({
    parent: host.value!,
    // Slotted into a diff's shadow DOM, CodeMirror would put its styles in that shadow root,
    // where they don't reach this editor, which lives in the page.
    root: document,
    state: EditorState.create({
      doc: props.modelValue,
      extensions: [
        history(),
        markdown(),
        closeBrackets(),
        dropCursor(),
        EditorView.lineWrapping,
        placeholderSlot.of(placeholderExtension(props.placeholder ?? '')),
        readOnlySlot.of(EditorState.readOnly.of(props.readOnly)),
        autocompletion({ override: [mentionSource], icons: false, activateOnTyping: true }),
        // Before the default keymap, so Mod-Enter doesn't insert a line.
        keymap.of([
          {
            key: 'Mod-Enter',
            preventDefault: true,
            run: () => {
              emit('submit')
              return true
            },
          },
          {
            key: 'Mod-Shift-Enter',
            preventDefault: true,
            run: () => {
              emit('submitAlternative')
              return true
            },
          },
          // Leaves the editor, so the single-key shortcuts work again.
          {
            key: 'Escape',
            run: target => {
              target.contentDOM.blur()
              return true
            },
          },
          ...historyKeymap,
          ...defaultKeymap,
        ]),
        EditorView.updateListener.of(update => {
          if (update.docChanged) emit('update:modelValue', update.state.doc.toString())
          if (update.docChanged || update.selectionSet) {
            emit('position', update.state.selection.main.head / Math.max(update.state.doc.length, 1))
          }
        }),
        EditorView.domEventHandlers({
          paste(event, target) {
            if (target.state.readOnly || !hasFiles(event.clipboardData)) return false
            event.preventDefault()
            const { from, to } = target.state.selection.main
            emit('files', filesIn(event.clipboardData!), from, to)
            return true
          },
          dragover(event) {
            if (!hasFiles(event.dataTransfer)) return false
            event.preventDefault()
            event.dataTransfer!.dropEffect = 'copy'
            return true
          },
          drop(event, target) {
            if (target.state.readOnly || !hasFiles(event.dataTransfer)) return false
            event.preventDefault()
            // After the line, because a file gets its own paragraph, and landing inside
            // the line would split whatever's there, even an image that's already in.
            const doc = target.state.doc
            const at = doc.lineAt(target.posAtCoords({ x: event.clientX, y: event.clientY }) ?? doc.length).to
            emit('files', filesIn(event.dataTransfer!), at, at)
            return true
          },
        }),
        theme,
      ],
    }),
  })
  const scroller = view.scrollDOM
  scroller.addEventListener('scroll', () => {
    const { scrollTop, scrollHeight, clientHeight } = scroller
    if (scrollHeight > clientHeight) emit('position', scrollTop / (scrollHeight - clientHeight))
  })
})

watch(
  () => props.placeholder,
  text => {
    view?.dispatch({ effects: placeholderSlot.reconfigure(placeholderExtension(text ?? '')) })
  },
)

watch(
  () => props.readOnly,
  readOnly => {
    view?.dispatch({ effects: readOnlySlot.reconfigure(EditorState.readOnly.of(readOnly)) })
  },
)

// Outside changes, such as clearing after a send.
watch(
  () => props.modelValue,
  value => {
    if (!view || value === view.state.doc.toString()) return
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: value } })
  },
)

// CodeMirror caches line heights, and a fixed-height editor doesn't resize to tell it.
const { contentTextSize } = useWorkspace()
watch(contentTextSize, () => view?.requestMeasure(), { flush: 'post' })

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
  /** Puts text in its own paragraph, in place of a range. Returns where the text ends. */
  insertParagraph(text: string, from: number, to: number): number {
    if (!view) return from
    const doc = view.state.doc
    const { insert, end } = blockAt(doc.sliceString(0, from), doc.sliceString(to), text)
    view.dispatch({
      changes: { from, to, insert },
      selection: { anchor: from + end },
      scrollIntoView: true,
    })
    view.focus()
    return from + end
  },
  /**
   * Swaps an upload's placeholder for its result, or says it isn't here. Undo skips
   * this, so it can't bring back a placeholder whose upload has finished.
   */
  replacePlaceholder(placeholder: string, insert: string): boolean {
    if (!view) return false
    const changes = placeholderEdit(view.state.doc.toString(), placeholder, insert)
    if (!changes) return false
    view.dispatch({ changes, annotations: Transaction.addToHistory.of(false) })
    return true
  },
} satisfies EditorHandle)
</script>

<template>
  <div
    ref="host"
    class="h-full rounded-md border border-default bg-default focus-within:border-primary"
    :class="{ '[--editor-max-height:none]': fill }"
  />
</template>
