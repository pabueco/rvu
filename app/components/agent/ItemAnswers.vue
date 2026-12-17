<script setup lang="ts">
import { commentTarget } from '@core/agents/itemText'
import { awaitsYou, ownAnswer, ownNote, type Item, type ItemAnswer } from '@core/agents/reports'
import { DRAFT_BADGES, ITEM_ANSWER_BADGES } from '~/lib/badges'
import type { ShortcutId } from '~/lib/shortcuts'

/** What the user says to an item, under its Ask box: comment on the PR, agree, done or dismiss, and a note. */
const props = defineProps<{ item: Item }>()

const { answer, setNote } = useReports()
const { draftOf, commentOnPr } = useItemActions()
const attempt = useAttempt()

// Its commits may have to be fetched first.
const { busy, run } = useBusy<'comment'>()
const startComment = () =>
  run('comment', async () => {
    await attempt(() => commentOnPr(props.item))
  })

const ANSWERS: { kind: ItemAnswer['kind']; label: string; shortcut: ShortcutId }[] = [
  { kind: 'agree', label: 'Agree', shortcut: 'agree' },
  { kind: 'done', label: 'Done', shortcut: 'markDone' },
  { kind: 'dismiss', label: 'Dismiss', shortcut: 'toggleSelecting' },
]

const answers = computed(() =>
  ANSWERS.map(({ kind, label, shortcut }) => {
    const chosen = props.item.answer?.kind === kind
    const variant = chosen ? ('solid' as const) : ('soft' as const)
    return { kind, label, shortcut, chosen, variant, icon: ITEM_ANSWER_BADGES[kind].icon }
  }),
)

/** Blue only while the item needs the user. None for an item that points at nothing a comment could go on. */
const comment = computed(() => {
  if (draftOf(props.item)) {
    const { icon, color } = DRAFT_BADGES.held
    return { label: 'Open your draft', icon, color }
  }
  if (!commentTarget(props.item)) return null

  const color = awaitsYou(props.item) ? ('primary' as const) : ('neutral' as const)
  return { label: 'Comment on the PR', icon: 'i-lucide-message-square-plus', color }
})

const note = ref(ownNote(props.item))
const hasUnsavedNote = computed(() => note.value.trim() !== ownNote(props.item))
// What's being typed stays, as an agent can mark the item done meanwhile.
watch(
  () => ownNote(props.item),
  (stored, before) => {
    if (note.value.trim() === before) note.value = stored
  },
)

function saveNote() {
  if (hasUnsavedNote.value) void attempt(() => setNote(props.item, note.value.trim()))
}
// Leaving the item takes the field away before it loses the focus.
onBeforeUnmount(saveNote)
</script>

<template>
  <div class="mt-3 space-y-2.5">
    <div class="flex flex-wrap items-center gap-2">
      <AppTooltip v-if="comment" :text="comment.label" shortcut="reply">
        <UButton
          :label="comment.label"
          :icon="comment.icon"
          :color="comment.color"
          size="sm"
          variant="soft"
          :loading="busy === 'comment'"
          @click="startComment"
        />
      </AppTooltip>
      <AppTooltip v-for="each in answers" :key="each.kind" :text="each.label" :shortcut="each.shortcut">
        <UButton
          :label="each.label"
          :icon="each.icon"
          :variant="each.variant"
          :aria-pressed="each.chosen"
          size="sm"
          color="neutral"
          :class="{ 'ms-auto': each.kind === 'dismiss' }"
          @click="attempt(() => answer(item, each.kind))"
        />
      </AppTooltip>
    </div>

    <UTextarea
      v-if="ownAnswer(item) || hasUnsavedNote"
      v-model="note"
      :rows="1"
      autoresize
      :maxrows="6"
      placeholder="Add a note…"
      aria-label="Note"
      class="w-full"
      @blur="saveNote"
    />
  </div>
</template>
