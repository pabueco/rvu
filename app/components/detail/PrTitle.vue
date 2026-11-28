<script setup lang="ts">
import { descriptionReplacerFor, oneLine } from '@core/domain/prTitle'
import { titleEditRequest } from '~/composables/usePrCommands'

const { currentPr, selection, titleParser } = useWorkspace()
const { titleFormat } = usePreferences()
const commands = usePrCommands()

const parsed = computed(() => (currentPr.value ? titleParser.value(currentPr.value.title) : null))
const inFolder = computed(() => selection.value.kind === 'folder')
/** A type was split off, so the rest starts mid-sentence and reads better capitalized. */
const capitalized = computed(() => ({ 'first-letter:uppercase': Boolean(parsed.value?.type) }))

const heading = ref<HTMLElement | null>(null)
const input = ref<{ textareaRef: HTMLTextAreaElement | null } | null>(null)
const text = ref('')
const saving = ref(false)

// Clicking or tabbing away ends the edit, and saves it. Switching to another app doesn't.
const { composing: editing, onFocusOut } = useComposing(heading)
/** Enter saves in place, Escape throws the edit away, and anything else leaves the field. */
type Ending = 'enter' | 'cancel' | 'away'
let ending: Ending = 'away'

const fieldShown = computed(() => editing.value || saving.value)
const headingClass = computed(() => (fieldShown.value ? undefined : capitalized.value))

async function start() {
  // While a save is going, the field shows what's being saved, not the title to start from.
  if (saving.value || !parsed.value) return
  // As stored: capitalizing it here would change the title's casing on every save.
  text.value = parsed.value.description
  ending = 'away'
  await openField()
}

async function openField() {
  editing.value = true
  await nextTick()
  const field = input.value?.textareaRef
  field?.focus()
  field?.setSelectionRange(field.value.length, field.value.length)
}

watch(titleEditRequest, () => void start())

function onInput(value: string) {
  text.value = oneLine(value)
}

function end(how: Ending) {
  // The field is read-only while it saves, so its keys do nothing.
  if (saving.value) return
  ending = how
  editing.value = false
}

watch(editing, open => {
  if (open) return
  const how = ending
  ending = 'away'
  if (how !== 'cancel') void save(how)
})

async function save(how: Exclude<Ending, 'cancel'>) {
  const pr = currentPr.value
  if (!pr) return
  const description = text.value.trim()
  const title = description ? descriptionReplacerFor(titleFormat.value)(pr.title, description) : pr.title
  if (title === pr.title) return

  saving.value = true
  const saved = await commands.setTitle(pr, title)
  saving.value = false
  // Saved with Enter, the field opens again with the text, to try again. After clicking away,
  // focus is where the person went, so it stays there, and the toast's Retry has the text.
  if (!saved && how === 'enter') await openField()
}

// The heading's type and wrapping: as wide and tall as the text, up to the heading's width.
// `md:text-2xl` is there because the textarea's own size has a `md:` step.
const fieldUi = {
  base: 'field-sizing-content w-auto max-w-full p-0 rounded-none text-2xl md:text-2xl font-semibold leading-snug text-highlighted resize-none',
}
</script>

<template>
  <!-- The end padding holds the pencil, so it never wraps onto a line of its own. -->
  <h2
    ref="heading"
    class="group/title mt-1 pe-8 text-2xl font-semibold leading-snug text-highlighted break-words select-text"
    :class="headingClass"
    @focusout="onFocusOut"
  >
    <UTextarea
      v-if="fieldShown"
      ref="input"
      :model-value="text"
      class="title-field max-w-full"
      variant="none"
      :readonly="saving"
      :ui="fieldUi"
      aria-label="Title"
      @update:model-value="onInput"
      @keydown.enter.prevent="end('enter')"
      @keydown.esc.stop.prevent="end('cancel')"
    />
    <template v-else>
      <button
        v-if="inFolder"
        type="button"
        class="cursor-pointer text-start hover:underline"
        :class="capitalized"
        @click="commands.openPrView"
      >
        {{ parsed?.description }}
      </button>
      <template v-else>{{ parsed?.description }}</template>
      <!-- No width of its own: it hangs into the padding after the last word. -->
      <span class="relative inline-block w-0 align-middle">
        <AppTooltip shortcut="editTitle" text="Edit title">
          <UButton
            icon="i-lucide-pencil"
            size="sm"
            variant="ghost"
            color="neutral"
            aria-label="Edit title"
            class="absolute inset-s-2 top-1/2 -translate-y-1/2 opacity-0 transition-opacity group-hover/title:opacity-100 focus-visible:opacity-100"
            @click="start"
          />
        </AppTooltip>
      </span>
    </template>
  </h2>
</template>

<style scoped>
/* Outside the text, so the title doesn't move when it becomes editable. */
.title-field {
  border-radius: 0.25rem;
  outline: 1px solid var(--ui-border-accented);
  outline-offset: 4px;
}
</style>
