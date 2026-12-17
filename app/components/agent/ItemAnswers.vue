<script setup lang="ts">
import { commentTarget } from '@core/agents/itemText'
import { awaitsYou, noteOf, type Item, type ItemAnswer } from '@core/agents/reports'
import { DRAFT_BADGES, ITEM_ANSWER_BADGES } from '~/lib/badges'
import type { ShortcutId } from '~/lib/shortcuts'

/** What the user says to an item, under its Ask box: comment on the PR, agree, done or dismiss, and a note. */
const props = defineProps<{ item: Item }>()

const { answer, setNote } = useReports()
const { draftOf, commentBlocker, commentOnPr } = useItemActions()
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
    return { label: 'Open your draft', icon, color, blocker: null }
  }
  if (!commentTarget(props.item)) return null

  const color = awaitsYou(props.item) ? ('primary' as const) : ('neutral' as const)
  const blocker = commentBlocker(props.item)
  return { label: 'Comment on the PR', icon: 'i-lucide-message-square-plus', color, blocker }
})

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
  <div class="mt-3 space-y-2.5">
    <div class="flex flex-wrap items-center gap-2">
      <AppTooltip v-if="comment" :text="comment.blocker ?? comment.label" shortcut="reply">
        <!-- The tooltip goes on this, because a disabled button gets no pointer events. -->
        <span class="inline-flex">
          <UButton
            :label="comment.label"
            :icon="comment.icon"
            :color="comment.color"
            size="sm"
            variant="soft"
            :loading="busy === 'comment'"
            :disabled="comment.blocker !== null"
            @click="startComment"
          />
        </span>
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
      v-if="item.answer"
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
