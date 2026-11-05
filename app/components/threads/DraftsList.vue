<script setup lang="ts">
import { groupByStackAndPr } from '@core/views/threadGroups'

const { drafts } = useDrafts()
const { folderViews, stackOf, prHeaderOf } = useWorkspace()

const written = computed(() => [...drafts.value.values()]
  .filter(draft => draft.body.trim())
  .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)))

const nodes = computed(() => groupByStackAndPr(written.value, draft => draft.prKey, stackOf.value))
</script>

<template>
  <ThreadsGroupTree
    v-if="folderViews.drafts === 'grouped'"
    :nodes="nodes"
    :item-key="draft => draft.threadKey"
    :header-of="prHeaderOf"
  >
    <template #item="{ item: draft, withTitle }">
      <ThreadsDraftCard :draft="draft" :with-title="withTitle" />
    </template>
  </ThreadsGroupTree>
  <div v-else class="space-y-0.5">
    <ThreadsDraftCard v-for="draft in written" :key="draft.threadKey" :draft="draft" with-title />
  </div>
</template>
