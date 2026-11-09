<script setup lang="ts">
import { groupByStackAndPr } from '@core/views/threadGroups'

const { drafts } = useDrafts()
const { folderViews, stackOf, prHeaderOf, repos } = useWorkspace()

const written = computed(() => [...drafts.value.values()]
  .filter(draft => draft.body.trim())
  .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)))

const nodes = computed(() => groupByStackAndPr(written.value, draft => draft.prKey, stackOf.value))
</script>

<template>
  <section class="h-full min-h-0 flex flex-col min-w-0" aria-label="Drafts">
    <ThreadsFolderHeader folder-id="drafts" :count="written.length" :role-counts="null" />
    <div class="flex-1 min-h-0 overflow-y-auto p-1.5 space-y-2">
      <p v-if="!written.length" class="px-2 py-6 text-center text-sm text-muted">
        {{ repos.length ? 'No drafts.' : 'Add a repo to see its threads.' }}
      </p>
      <ThreadsGroupTree
        v-else-if="folderViews.drafts === 'grouped'"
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
    </div>
  </section>
</template>
