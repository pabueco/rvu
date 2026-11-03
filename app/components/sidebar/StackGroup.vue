<script setup lang="ts">
import type { SidebarItem } from '@core/views/sidebar'

const props = defineProps<{
  stack: Extract<SidebarItem, { kind: 'stack' }>
  collapsedByDefault: boolean
}>()

const { isCollapsed, toggle } = useCollapsed()
const key = computed(() => `stack:${props.stack.key}`)
const collapsed = computed(() => isCollapsed(key.value, props.collapsedByDefault))
const { prListDensity } = useWorkspace()
</script>

<template>
  <div>
    <SidebarCollapseHeader :collapsed="collapsed" @toggle="toggle(key, collapsedByDefault)">
      <UIcon name="i-lucide-layers" class="size-3.5 shrink-0 text-success" />
      <span
        class="min-w-0 text-[13px] leading-tight font-medium text-default"
        :class="prListDensity === 'compact' ? 'truncate' : 'break-words'"
        :title="stack.title"
      >{{ stack.title }}</span>
      <span class="shrink-0 rounded bg-elevated px-1 text-[11px] text-muted tabular-nums">{{ stack.members.length }}</span>
      <span class="flex-1" />
      <span
        v-if="stack.needsYou"
        class="shrink-0 rounded-full bg-primary px-1.5 text-[11px] font-medium text-inverted tabular-nums"
      >{{ stack.needsYou }}</span>
    </SidebarCollapseHeader>
    <div v-if="!collapsed" class="ml-[11px] border-l border-default pl-1.5">
      <SidebarPrRow v-for="member in stack.members" :key="member.pr.key" :item="member" nested />
    </div>
  </div>
</template>
