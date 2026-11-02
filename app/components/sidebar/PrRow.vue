<script setup lang="ts">
import type { SidebarPr } from '@core/views/sidebar'

const props = defineProps<{ item: SidebarPr, nested?: boolean }>()
const { selection, select } = useWorkspace()
const selected = computed(() =>
  selection.value.kind === 'pr' && selection.value.prKey === props.item.pr.key)
</script>

<template>
  <button
    type="button"
    class="relative w-full flex items-center gap-1.5 rounded px-1.5 py-1 text-left text-[13px] leading-tight hover:bg-elevated"
    :class="selected ? 'bg-accented text-highlighted' : 'text-default'"
    :style="{ marginLeft: `${item.branchDepth * 10}px`, width: `calc(100% - ${item.branchDepth * 10}px)` }"
    :title="`#${item.pr.number} ${item.pr.title}`"
    :aria-current="selected ? 'true' : undefined"
    @click="select({ kind: 'pr', prKey: item.pr.key })"
  >
    <UIcon
      :name="item.pr.isDraft ? 'i-lucide-git-pull-request-draft' : 'i-lucide-git-pull-request'"
      class="size-3.5 shrink-0"
      :class="item.pr.isDraft ? 'text-dimmed' : 'text-success'"
    />
    <span class="truncate flex-1">{{ item.pr.title }}</span>
    <span class="shrink-0 text-xs text-dimmed tabular-nums">#{{ item.pr.number }}</span>
    <span
      v-if="item.needsYou"
      class="shrink-0 rounded-full bg-primary px-1.5 text-[11px] font-medium text-inverted tabular-nums"
    >{{ item.needsYou }}</span>
  </button>
</template>
