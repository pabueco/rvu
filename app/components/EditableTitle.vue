<script setup lang="ts">
import { oneLine } from '@core/domain/prTitle'
import type { ShortcutId } from '~/lib/shortcuts'

// A page's title that edits in place, as the PR's and the stack's headers have it.
const props = withDefaults(
  defineProps<{
    /** What the field starts with. */
    value: string
    /** Each change opens the field, for the shortcut. */
    editRequest: number
    tag: 'h1' | 'h2'
    /** The pencil's label and tooltip. */
    editLabel: string
    /** The field's label, naming what it holds. */
    fieldLabel: string
    shortcut?: ShortcutId
  }>(),
  { shortcut: 'editTitle' },
)
/** The trimmed text, unless the edit was thrown away. The caller decides what an unchanged one means. */
const emit = defineEmits<{ save: [text: string] }>()
const slots = defineSlots<{ default(): unknown; actions?(): unknown }>()

const heading = ref<HTMLElement | null>(null)
const input = ref<{ textareaRef: HTMLTextAreaElement | null } | null>(null)
const text = ref('')

// Clicking or tabbing away ends the edit, and saves it. Switching to another app doesn't.
const { composing: editing, onFocusOut } = useComposing(heading)
/** Enter saves in place, Escape throws the edit away, and anything else leaves the field. */
type Ending = 'enter' | 'cancel' | 'away'
let ending: Ending = 'away'

async function start() {
  text.value = props.value
  ending = 'away'
  editing.value = true
  await nextTick()
  const field = input.value?.textareaRef
  field?.focus()
  field?.setSelectionRange(field.value.length, field.value.length)
}

watch(
  () => props.editRequest,
  () => void start(),
)

function onInput(value: string) {
  text.value = oneLine(value)
}

function end(how: Ending) {
  ending = how
  editing.value = false
}

watch(editing, open => {
  if (open) return
  const how = ending
  ending = 'away'
  if (how !== 'cancel') emit('save', text.value.trim())
})

// The end padding holds the buttons that hang after the last word, so they never wrap onto a line of their own.
// Read while rendering, not in a computed: slots aren't reactive in production builds, so a computed
// would keep the padding from before the parent's `actions` came or went.
const paddingClass = () => (slots.actions ? 'pe-16' : 'pe-8')

// The heading's type and wrapping: as wide and tall as the text, up to the heading's width.
// `md:text-2xl` is there because the textarea's own size has a `md:` step.
const fieldUi = {
  base: 'field-sizing-content w-auto max-w-full p-0 rounded-none text-2xl md:text-2xl font-semibold leading-snug text-highlighted resize-none',
}
</script>

<template>
  <component
    :is="tag"
    ref="heading"
    class="group/title text-2xl font-semibold leading-snug text-highlighted break-words select-text"
    :class="paddingClass()"
    @focusout="onFocusOut"
  >
    <UTextarea
      v-if="editing"
      ref="input"
      :model-value="text"
      class="title-field max-w-full"
      variant="none"
      :ui="fieldUi"
      :aria-label="fieldLabel"
      @update:model-value="onInput"
      @keydown.enter.prevent="end('enter')"
      @keydown.esc.stop.prevent="end('cancel')"
    />
    <template v-else>
      <slot />
      <!-- No width of its own: the buttons hang into the padding after the last word. -->
      <span class="relative inline-block w-0 align-middle">
        <!-- Buttons in `actions` show on hover the same way, with `group-hover/title:opacity-100`. -->
        <span class="absolute inset-s-2 top-1/2 flex -translate-y-1/2 items-center gap-0.5">
          <AppTooltip :shortcut="shortcut" :text="editLabel">
            <UButton
              icon="i-lucide-pencil"
              size="sm"
              variant="ghost"
              color="neutral"
              :aria-label="editLabel"
              class="opacity-0 transition-opacity group-hover/title:opacity-100 focus-visible:opacity-100"
              @click="start"
            />
          </AppTooltip>
          <slot name="actions" />
        </span>
      </span>
    </template>
  </component>
</template>

<style scoped>
/* Outside the text, so the title doesn't move when it becomes editable. */
.title-field {
  border-radius: 0.25rem;
  outline: 1px solid var(--ui-border-accented);
  outline-offset: 4px;
}
</style>
