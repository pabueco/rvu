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
let cancelled = false

async function start() {
  if (!commands.canEdit.value || !parsed.value) return
  // As stored: capitalizing it here would change the title's casing on every save.
  text.value = parsed.value.description
  cancelled = false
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

function cancel() {
  cancelled = true
  editing.value = false
}

function onEnter(event: KeyboardEvent) {
  // Enter also confirms a character being composed, such as with a Japanese keyboard.
  if (event.isComposing) return
  event.preventDefault()
  editing.value = false
}

watch(editing, open => {
  if (open) return
  if (cancelled) cancelled = false
  else void save()
})

async function save() {
  const pr = currentPr.value
  if (!pr) return
  const description = oneLine(text.value).trim()
  const title = description ? descriptionReplacerFor(titleFormat.value)(pr.title, description) : pr.title
  if (title === pr.title) return

  saving.value = true
  const saved = await commands.setTitle(pr, title)
  saving.value = false
  // The field opens again with the text, to try again. If another PR opened meanwhile, this
  // title is gone with its PR, and the toast's Retry is what's left.
  if (!saved) await reopen()
}

async function reopen() {
  editing.value = true
  await nextTick()
  input.value?.textareaRef?.focus()
}

// The heading's type, at every width: the textarea's own size has a `md:` step of its own.
const fieldUi = {
  base: 'p-0 rounded-none text-2xl md:text-2xl font-semibold leading-snug text-highlighted resize-none',
}
</script>

<template>
  <h2
    ref="heading"
    class="group/title mt-1 text-2xl font-semibold leading-snug text-highlighted break-words select-text"
    :class="editing || saving ? undefined : capitalized"
    @focusout="onFocusOut"
  >
    <UTextarea
      v-if="editing || saving"
      ref="input"
      :model-value="text"
      class="title-field w-full"
      variant="none"
      :rows="1"
      autoresize
      :readonly="saving"
      :ui="fieldUi"
      aria-label="Title"
      @update:model-value="onInput"
      @keydown.enter="onEnter"
      @keydown.esc.stop.prevent="cancel"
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
      <AppTooltip v-if="commands.canEdit.value" shortcut="editTitle" text="Edit title">
        <UButton
          icon="i-lucide-pencil"
          size="sm"
          variant="ghost"
          color="neutral"
          aria-label="Edit title"
          class="ms-1 align-middle opacity-0 transition-opacity group-hover/title:opacity-100 focus-visible:opacity-100"
          @click="start"
        />
      </AppTooltip>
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
