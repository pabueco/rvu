<script setup lang="ts" generic="T">
import { groupCollapseKey, type GroupNode, type StackGroup } from '@core/views/threadGroups'
import type { PrGroupHeader } from '@core/views/threadCard'

defineProps<{
  nodes: GroupNode<T>[]
  itemKey: (item: T) => string
  /** Asked for rather than looked up, because the menu bar's panel has no workspace to look in. */
  headerOf: (prKey: string) => PrGroupHeader | null
}>()
defineSlots<{ item(props: { item: T; withTitle: boolean }): unknown }>()

const { isCollapsed, toggle } = useCollapsed()

const collapsed = (stack: StackGroup<T>) => isCollapsed(groupCollapseKey(stack), false)
</script>

<template>
  <div class="space-y-1.5">
    <template v-for="node in nodes" :key="`${node.kind}:${node.key}`">
      <NestedGroup v-if="node.kind === 'stack'" :open="!collapsed(node)" class="space-y-0.5">
        <template #header>
          <CollapseHeader :collapsed="collapsed(node)" chevron-end @toggle="toggle(groupCollapseKey(node), false)">
            <UIcon name="i-lucide-layers" class="size-3.5 shrink-0 text-success" />
            <span class="min-w-0 truncate text-sm leading-tight font-medium text-default" :title="node.title">{{
              node.title
            }}</span>
            <InlineTag class="shrink-0 text-muted tabular-nums">{{ node.count }}</InlineTag>
            <span class="flex-1" />
          </CollapseHeader>
        </template>

        <div class="space-y-0.5">
          <ThreadsPrGroup
            v-for="group in node.prs"
            :key="group.key"
            :group="group"
            :header="headerOf(group.key)"
            :item-key="itemKey"
          >
            <template #item="{ item, withTitle }">
              <slot name="item" :item="item" :with-title="withTitle" />
            </template>
          </ThreadsPrGroup>
        </div>
      </NestedGroup>

      <ThreadsPrGroup v-else :group="node" :header="headerOf(node.key)" :item-key="itemKey">
        <template #item="{ item, withTitle }">
          <slot name="item" :item="item" :with-title="withTitle" />
        </template>
      </ThreadsPrGroup>
    </template>
  </div>
</template>
