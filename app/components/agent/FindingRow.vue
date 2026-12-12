<script setup lang="ts">
import type { Finding } from '@core/agents/findings'
import { rowDetail, rowMark } from '@core/views/findingList'
import { FINDING_MARK_BADGES } from '~/lib/badges'

/** One finding in Agent › Findings: its kind, its title, and where it stands or is. */
const props = defineProps<{ finding: Finding; selected: boolean }>()

const { handoffState } = useAgentFindings()
const { findThread } = useWorkspace()

const root = ref<HTMLElement | null>(null)
useScrollIntoView(root, () => props.selected)

const handoff = computed(() => handoffState(props.finding))
// The thread the finding repeats, where a reply to it goes.
const thread = computed(() => findThread(props.finding.threadKey)?.thread ?? null)
const detail = computed(() => rowDetail(props.finding, handoff.value, thread.value))
const mark = computed(() => {
  const kind = rowMark(props.finding, handoff.value)
  return kind ? FINDING_MARK_BADGES[kind] : null
})
// One to check is the viewer's to decide, so it stands out from those decided.
const titleClass = computed(() => (mark.value ? 'text-default' : 'font-medium text-highlighted'))
</script>

<template>
  <button
    ref="root"
    type="button"
    class="block w-full rounded-md px-2.5 py-1.5 text-left text-sm transition-colors"
    :class="selected ? 'list-item-selected' : 'hover:bg-elevated/50'"
    :aria-current="selected ? 'true' : undefined"
  >
    <span class="line-clamp-2" :class="titleClass">
      <InlineTag class="me-1.5 font-normal text-toned">{{ finding.kind }}</InlineTag>
      <span>{{ finding.title }}</span>
    </span>
    <span class="mt-0.5 flex items-center gap-1.5" :class="mark?.text ?? 'text-muted'">
      <UIcon v-if="mark" :name="mark.icon" class="size-3.5 shrink-0" />
      <span class="truncate">{{ detail }}</span>
    </span>
  </button>
</template>
