<script setup lang="ts">
import type { SidebarPr } from '@core/views/sidebar'

const props = defineProps<{ item: SidebarPr, nested?: boolean }>()
const { selection, select, prListDensity } = useWorkspace()
const { unread } = useActionRuns()
const hasUnreadRun = computed(() => unread.value.prs.has(props.item.pr.key))
const selected = computed(() =>
  selection.value.kind === 'pr' && selection.value.prKey === props.item.pr.key)
const compact = computed(() => prListDensity.value === 'compact')
const meta = computed(() => [props.item.title.type, props.item.title.scope].filter(Boolean).join(' · '))
</script>

<template>
  <button
    type="button"
    class="relative w-full flex gap-1.5 rounded px-1.5 text-left text-[13px] leading-tight"
    :class="[
      selected ? 'bg-accented text-highlighted' : 'text-default hover:bg-elevated',
      compact ? 'items-center py-1' : 'items-start py-1.5',
    ]"
    :style="{ marginLeft: `${item.branchDepth * 10}px`, width: `calc(100% - ${item.branchDepth * 10}px)` }"
    :title="`#${item.pr.number} ${item.pr.title}`"
    :aria-current="selected ? 'true' : undefined"
    @click="select({ kind: 'pr', prKey: item.pr.key })"
  >
    <UIcon
      :name="item.pr.isDraft ? 'i-lucide-git-pull-request-draft' : 'i-lucide-git-pull-request'"
      class="size-3.5 shrink-0"
      :class="[item.pr.isDraft ? 'text-dimmed' : 'text-success', compact ? '' : 'mt-px']"
    />

    <template v-if="compact">
      <span class="truncate flex-1" :class="{ 'first-letter:uppercase': item.title.type }">{{ item.title.description }}</span>
      <span class="shrink-0 text-xs text-dimmed tabular-nums">#{{ item.pr.number }}</span>
      <UnreadDot v-if="hasUnreadRun" />
      <SidebarCountBadge v-if="item.needsYou" :count="item.needsYou" />
    </template>

    <span v-else class="flex-1 min-w-0 space-y-0.5">
      <span class="flex items-start gap-1.5">
        <span class="flex-1 min-w-0 break-words" :class="{ 'first-letter:uppercase': item.title.type }">{{ item.title.description }}</span>
        <UnreadDot v-if="hasUnreadRun" class="mt-1" />
        <SidebarCountBadge v-if="item.needsYou" :count="item.needsYou" />
      </span>
      <span class="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-dimmed">
        <SidebarPrStatus :item="item" />
        <span v-if="meta" class="min-w-0 max-w-full truncate">{{ meta }}</span>
        <span class="ms-auto shrink-0 tabular-nums">#{{ item.pr.number }}</span>
      </span>
    </span>
  </button>
</template>
