<script setup lang="ts" generic="T">
import { groupCollapseKey, prHasHeader, type GroupNode, type PrGroup } from '@core/views/threadGroups'
import type { PrGroupHeader } from '@core/views/threadCard'

const props = defineProps<{
  nodes: GroupNode<T>[]
  itemKey: (item: T) => string
  /** Asked for rather than looked up, because the menu bar's panel has no workspace to look in. */
  headerOf: (prKey: string) => PrGroupHeader | null
}>()
defineSlots<{ item(props: { item: T; withTitle: boolean }): unknown }>()

const { isCollapsed, toggle } = useCollapsed()

const collapsed = (node: GroupNode<T>) => isCollapsed(groupCollapseKey(node), false)
const prsOf = (node: GroupNode<T>): PrGroup<T>[] => (node.kind === 'pr' ? [node] : node.prs)

// Looks each group's header up once, rather than in every place the template shows it.
const groupsOf = (node: GroupNode<T>) => prsOf(node).map(group => ({ group, header: props.headerOf(group.key) }))

/** Under a stack's or a PR's header, its children sit behind a line, so each group reads as one. */
const NESTED = 'ml-[12px] border-l border-default pl-1.5'
</script>

<template>
  <div class="space-y-1.5">
    <div v-for="node in nodes" :key="`${node.kind}:${node.key}`" class="space-y-0.5">
      <CollapseHeader
        v-if="node.kind === 'stack'"
        :collapsed="collapsed(node)"
        chevron-end
        @toggle="toggle(groupCollapseKey(node), false)"
      >
        <UIcon name="i-lucide-layers" class="size-4 shrink-0 text-success" />
        <span class="min-w-0 truncate leading-tight font-medium text-default" :title="node.title">{{
          node.title
        }}</span>
        <InlineTag class="shrink-0 text-muted tabular-nums">{{ node.count }}</InlineTag>
        <span class="flex-1" />
      </CollapseHeader>

      <div
        v-if="node.kind === 'pr' || !collapsed(node)"
        class="space-y-0.5"
        :class="{ [NESTED]: node.kind === 'stack' }"
      >
        <div v-for="{ group, header } in groupsOf(node)" :key="group.key" class="space-y-0.5">
          <template v-if="prHasHeader(group)">
            <CollapseHeader :collapsed="collapsed(group)" chevron-end @toggle="toggle(groupCollapseKey(group), false)">
              <PrGlyph :tone="header?.tone ?? null" :approved="header?.approved" />
              <span class="min-w-0 flex items-baseline gap-1.5" :title="header?.fullTitle ?? group.key">
                <template v-if="header">
                  <span
                    class="truncate font-medium text-default"
                    :class="{ 'first-letter:uppercase': header.capitalize }"
                    >{{ header.title }}</span
                  >
                  <span v-if="header.closed" class="shrink-0 text-sm text-warning">(closed)</span>
                </template>
                <span v-else class="truncate font-medium text-default">{{ group.key }}</span>
              </span>
              <InlineTag class="shrink-0 text-muted tabular-nums">{{ group.items.length }}</InlineTag>
              <span class="flex-1" />
            </CollapseHeader>

            <div v-if="!collapsed(group)" class="space-y-0.5" :class="NESTED">
              <div v-for="item in group.items" :key="itemKey(item)">
                <slot name="item" :item="item" :with-title="false" />
              </div>
            </div>
          </template>

          <div v-for="item in group.items" v-else :key="itemKey(item)">
            <slot name="item" :item="item" :with-title="true" />
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
