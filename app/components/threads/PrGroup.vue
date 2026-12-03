<script setup lang="ts" generic="T">
import { capitalizeFirst } from '@core/domain/words'
import { groupCollapseKey, prHasHeader, type PrGroup } from '@core/views/threadGroups'
import type { PrGroupHeader } from '@core/views/threadCard'

// One PR's items in a grouped list. Under the PR's header when it has one, otherwise each
// item says which PR it's on.
const props = defineProps<{
  group: PrGroup<T>
  header: PrGroupHeader | null
  itemKey: (item: T) => string
}>()
defineSlots<{ item(props: { item: T; withTitle: boolean }): unknown }>()

const { isCollapsed, toggle } = useCollapsed()

const collapseKey = computed(() => groupCollapseKey(props.group))
const collapsed = computed(() => isCollapsed(collapseKey.value, false))

const headerTitle = computed(() => {
  const header = props.header
  if (!header) return ''

  return header.capitalize ? capitalizeFirst(header.title) : header.title
})
</script>

<template>
  <NestedGroup v-if="prHasHeader(group)" :open="!collapsed" class="space-y-0.5">
    <template #header>
      <CollapseHeader :collapsed="collapsed" chevron-end @toggle="toggle(collapseKey, false)">
        <PrGlyph :tone="header?.tone ?? null" :approved="header?.approved" />
        <span class="min-w-0 flex items-baseline gap-1.5 text-sm" :title="header?.fullTitle ?? group.key">
          <template v-if="header">
            <span class="truncate font-medium text-default">{{ headerTitle }}</span>
            <span v-if="header.closed" class="shrink-0 text-warning">(closed)</span>
          </template>
          <span v-else class="truncate font-medium text-default">{{ group.key }}</span>
        </span>
        <InlineTag class="shrink-0 text-muted tabular-nums">{{ group.items.length }}</InlineTag>
        <span class="flex-1" />
      </CollapseHeader>
    </template>

    <div class="space-y-0.5">
      <div v-for="item in group.items" :key="itemKey(item)">
        <slot name="item" :item="item" :with-title="false" />
      </div>
    </div>
  </NestedGroup>

  <div v-else class="space-y-0.5">
    <div v-for="item in group.items" :key="itemKey(item)">
      <slot name="item" :item="item" :with-title="true" />
    </div>
  </div>
</template>
