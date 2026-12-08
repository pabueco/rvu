<script setup lang="ts">
import { groupByFile, reviewFileComments } from '@core/views/fileComments'
import { HOVER_POPOVER } from '~/lib/hoverPopover'

/**
 * A review's inline comments, on hover. The slot is what's hovered. Reviews read before
 * comments were linked to them have none to list, so it stays closed.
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

// Closed rather than left out while there's nothing to list, so the slot stays the same
// element, and keeps focus, when what's listed runs out. Running out closes it for good, so
// the list only comes back with the next hover.
const open = ref(false)
watch(
  () => groups.value.length === 0,
  empty => {
    if (empty) open.value = false
  },
)
</script>

<template>
  <UPopover
    v-bind="HOVER_POPOVER"
    :open="open && groups.length > 0"
    :content="{ align: 'start' }"
    @update:open="open = $event"
  >
    <slot />
    <template #content>
      <div class="w-md max-w-[90vw] p-1">
        <DetailCommentsByFile :groups="groups" />
      </div>
    </template>
  </UPopover>
</template>
