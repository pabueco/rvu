<script setup lang="ts">
import { groupByFile, reviewFileComments } from '@core/views/fileComments'
import { HOVER_POPOVER } from '~/lib/hoverPopover'

/**
 * A review's inline comments, on hover. The slot is what's hovered. Reviews read before
 * comments were linked to them have none to list, so only the slot shows.
 */
const props = defineProps<{
  prKey: string
  reviewIds: string[]
  /** Only these of the reviews' comments, by id, where the others already show. */
  only?: readonly string[]
}>()

const { snapshots } = useWorkspace()

const groups = computed(() => {
  const snapshot = snapshots.value.get(props.prKey)
  if (!snapshot) return []

  const comments = reviewFileComments(snapshot, props.reviewIds)
  const { only } = props
  return groupByFile(only ? comments.filter(comment => only.includes(comment.id)) : comments)
})
</script>

<template>
  <UPopover v-if="groups.length" v-bind="HOVER_POPOVER" :content="{ align: 'start' }">
    <slot />
    <template #content>
      <div class="w-md max-w-[90vw] p-1">
        <DetailCommentsByFile :groups="groups" />
      </div>
    </template>
  </UPopover>
  <slot v-else />
</template>
