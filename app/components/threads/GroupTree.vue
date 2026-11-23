<script setup lang="ts" generic="T">
import { groupCollapseKey, prHasHeader, type GroupNode, type PrGroup } from '@core/views/threadGroups'
import type { PrGroupHeader } from '@core/views/threadCard'

defineProps<{
  nodes: GroupNode<T>[]
  itemKey: (item: T) => string
  /** Asked for rather than looked up, because the menu bar's panel has no workspace to look in. */
  headerOf: (prKey: string) => PrGroupHeader | null
}>()
defineSlots<{ item(props: { item: T; withTitle: boolean }): unknown }>()

const { isCollapsed, toggle } = useCollapsed()

const collapsed = (node: GroupNode<T>) => isCollapsed(groupCollapseKey(node), false)
const prsOf = (node: GroupNode<T>): PrGroup<T>[] => (node.kind === 'pr' ? [node] : node.prs)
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
        <span class="min-w-0 truncate text-sm leading-tight font-medium text-default" :title="node.title">{{
          node.title
        }}</span>
        <span class="shrink-0 rounded bg-elevated px-1 text-xs text-muted tabular-nums">{{ node.count }}</span>
        <span class="flex-1" />
      </SidebarCollapseHeader>

      <div
        v-if="node.kind === 'pr' || !collapsed(node)"
        class="space-y-0.5"
        :class="{ 'ml-[12px] border-l border-default pl-1.5': node.kind === 'stack' }"
      >
        <div v-for="group in prsOf(node)" :key="group.key" class="space-y-0.5">
          <template v-if="prHasHeader(group)">
            <SidebarCollapseHeader
              :collapsed="collapsed(group)"
              chevron-end
              @toggle="toggle(groupCollapseKey(group), false)"
            >
              <span
                class="min-w-0 flex items-baseline gap-1.5 text-xs"
                :title="headerOf(group.key)?.fullTitle ?? group.key"
              >
                <template v-if="headerOf(group.key)">
                  <span
                    class="truncate font-medium text-default"
                    :class="{ 'first-letter:uppercase': headerOf(group.key)!.capitalize }"
                    >{{ headerOf(group.key)!.title }}</span
                  >
                  <span class="shrink-0 text-dimmed tabular-nums">#{{ headerOf(group.key)!.number }}</span>
                  <span v-if="headerOf(group.key)!.closed" class="shrink-0 text-warning">(closed)</span>
                </template>
                <span v-else class="truncate font-medium text-default">{{ group.key }}</span>
              </span>
              <span class="shrink-0 rounded bg-elevated px-1 text-xs text-muted tabular-nums">{{
                group.items.length
              }}</span>
              <span class="flex-1" />
            </SidebarCollapseHeader>

            <template v-if="!collapsed(group)">
              <div v-for="item in group.items" :key="itemKey(item)">
                <slot name="item" :item="item" :with-title="false" />
              </div>
            </template>
          </template>

          <div v-for="item in group.items" v-else :key="itemKey(item)">
            <slot name="item" :item="item" :with-title="true" />
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
