<script setup lang="ts">
import { noteOf, type Item } from '@core/agents/reports'

/** The user's note to their answer, saved when they leave it. */
const props = defineProps<{ item: Item }>()

const { setNote } = useReports()
const attempt = useAttempt()

const note = ref(noteOf(props.item))
watch(
  () => noteOf(props.item),
  stored => (note.value = stored),
)

function saveNote() {
  const typed = note.value.trim()
  if (typed !== noteOf(props.item)) void attempt(() => setNote(props.item, typed))
}
// Leaving the item takes the field away before it loses the focus.
onBeforeUnmount(saveNote)
</script>

<template>
  <UTextarea
    v-model="note"
    :rows="1"
    autoresize
    :maxrows="6"
    placeholder="Add a note…"
    aria-label="Note"
    class="w-full"
    @blur="saveNote"
  />
</template>
