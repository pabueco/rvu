<script setup lang="ts">
import { descriptionReplacerFor, shownDescription } from '@core/domain/prTitle'
import { titleEditRequest } from '~/composables/usePrCommands'

const { currentPr, selection, titleParser } = useWorkspace()
const { titleFormat } = usePreferences()
const commands = usePrCommands()

const parsed = computed(() => (currentPr.value ? titleParser.value(currentPr.value.title) : null))
const inFolder = computed(() => selection.value.kind === 'folder')
const description = computed(() => (parsed.value ? shownDescription(parsed.value) : ''))
// As stored: capitalizing it here would change the title's casing on every save.
const stored = computed(() => parsed.value?.description ?? '')

function save(text: string) {
  const pr = currentPr.value
  if (!pr) return
  const title = text ? descriptionReplacerFor(titleFormat.value)(pr.title, text) : pr.title
  if (title === pr.title) return

  // A refusal comes back as a toast with Retry, which has the text.
  commands.setTitle(pr, title)
}
</script>

<template>
  <EditableTitle
    tag="h2"
    class="mt-1"
    :value="stored"
    :edit-request="titleEditRequest"
    edit-label="Edit title"
    field-label="Title"
    @save="save"
  >
    <button
      v-if="inFolder"
      type="button"
      class="cursor-pointer text-start hover:underline"
      @click="commands.openPrView"
    >
      <span>{{ description }}</span>
    </button>
    <template v-else>{{ description }}</template>
  </EditableTitle>
</template>
