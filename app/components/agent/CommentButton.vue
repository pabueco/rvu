<script setup lang="ts">
import { commentTarget } from '@core/agents/itemText'
import { awaitsYou, type Item } from '@core/agents/reports'
import { DRAFT_BADGES } from '~/lib/badges'

/** Drafts a comment on the PR from an item, or opens the one drafted. Nothing for an item a comment could go nowhere from. */
const props = defineProps<{
  item: Item
  /** On the Agent tab, where the key works. */
  shortcut?: 'reply'
}>()

const { draftOf, commentBlocker, commentOnPr } = useItemActions()
const attempt = useAttempt()

// Its commits may have to be fetched first.
const { busy, run } = useBusy<'comment'>()
const startComment = () =>
  run('comment', async () => {
    await attempt(() => commentOnPr(props.item))
  })

/** Blue only while the item needs the user. */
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
</script>

<template>
  <AppTooltip v-if="comment" :text="comment.blocker ?? comment.label" :shortcut="shortcut">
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
</template>
