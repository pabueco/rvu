<script setup lang="ts" generic="T">
import { groupCollapseKey, type GroupNode, type PrGroup } from '@core/views/threadGroups'

defineProps<{
  nodes: GroupNode<T>[]
  itemKey: (item: T) => string
}>()
defineSlots<{ item(props: { item: T }): unknown }>()

const { snapshots, titleParser } = useWorkspace()
const { isCollapsed, toggle } = useCollapsed()

const collapsed = (node: GroupNode<T>) => isCollapsed(groupCollapseKey(node), false)
const prsOf = (node: GroupNode<T>): PrGroup<T>[] => node.kind === 'pr' ? [node] : node.prs

const prOf = (group: PrGroup<T>) => snapshots.value.get(group.key)?.pr ?? null
const parsedTitle = (group: PrGroup<T>) => {
  const pr = prOf(group)
  return pr ? titleParser.value(pr.title) : null
}
const fullTitle = (group: PrGroup<T>) => {
  const pr = prOf(group)
  return pr ? `${pr.repo} #${pr.number} ${pr.title}` : group.key
}
</script>

<template>
  <div class="space-y-1.5">
    <div v-for="node in nodes" :key="`${node.kind}:${node.key}`" class="space-y-0.5">
      <SidebarCollapseHeader
        v-if="node.kind === 'stack'"
        :collapsed="collapsed(node)"
        chevron-end
        @toggle="toggle(groupCollapseKey(node), false)"
      >
        <UIcon name="i-lucide-layers" class="size-3.5 shrink-0 text-success" />
        <span class="min-w-0 truncate text-[13px] leading-tight font-medium text-default" :title="node.title">{{ node.title }}</span>
        <span class="shrink-0 rounded bg-elevated px-1 text-[11px] text-muted tabular-nums">{{ node.count }}</span>
        <span class="flex-1" />
      </SidebarCollapseHeader>

      <div
        v-if="node.kind === 'pr' || !collapsed(node)"
        class="space-y-0.5"
        :class="{ 'ml-[12px] border-l border-default pl-1.5': node.kind === 'stack' }"
      >
        <div v-for="group in prsOf(node)" :key="group.key" class="space-y-0.5">
          <SidebarCollapseHeader
            :collapsed="collapsed(group)"
            chevron-end
            @toggle="toggle(groupCollapseKey(group), false)"
          >
            <span class="min-w-0 flex items-baseline gap-1.5 text-xs" :title="fullTitle(group)">
              <template v-if="prOf(group)">
                <span class="shrink-0 text-dimmed tabular-nums">#{{ prOf(group)!.number }}</span>
                <span
                  class="truncate font-medium text-muted"
                  :class="{ 'first-letter:uppercase': parsedTitle(group)?.type }"
                >{{ parsedTitle(group)?.description }}</span>
                <span v-if="prOf(group)!.status !== 'open'" class="shrink-0 text-warning">(closed)</span>
              </template>
              <span v-else class="truncate font-medium text-muted">{{ group.key }}</span>
            </span>
            <span class="shrink-0 rounded bg-elevated px-1 text-[11px] text-muted tabular-nums">{{ group.items.length }}</span>
            <span class="flex-1" />
          </SidebarCollapseHeader>

          <template v-if="!collapsed(group)">
            <div v-for="item in group.items" :key="itemKey(item)">
              <slot name="item" :item="item" />
            </div>
          </template>
        </div>
      </div>
    </div>
  </div>
</template>
