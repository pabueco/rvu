<script setup lang="ts">
import { WORKTREE_GROUP_LABELS } from '@core/views/worktrees'
import { WORKTREE_COLUMNS } from './columns'

// Every folder the added repos are checked out in, and what each one holds. Only
// reads: worktrees are made and removed in a terminal, or with an action.
const { checkouts } = useWorkspace()
const page = useWorktreesPage()
const { groups, cursor, lookUpError } = page

const hasCheckout = computed(() => Object.keys(checkouts.value).length > 0)
const refreshing = ref(false)

async function refresh() {
  refreshing.value = true
  try {
    await page.refresh()
  } finally {
    refreshing.value = false
  }
}

onMounted(() => void refresh())
</script>

<template>
  <section class="@container min-h-0 flex-1 overflow-y-auto px-5 py-4" aria-label="Worktrees">
    <header class="flex items-center gap-2 pb-1 mb-6">
      <h2 class="flex-1 text-xl font-semibold text-highlighted">Worktrees</h2>
      <AppTooltip v-if="hasCheckout" text="Check again">
        <UButton
          icon="i-lucide-refresh-cw"
          size="md"
          variant="ghost"
          color="neutral"
          :loading="refreshing"
          aria-label="Check again"
          @click="refresh"
        />
      </AppTooltip>
    </header>

    <p v-if="!hasCheckout" class="py-6 text-center text-sm text-muted">
      Set a local checkout for a repo to see its worktrees.
    </p>
    <template v-else-if="groups.length">
      <p v-if="lookUpError" class="mb-3 px-3 text-sm text-error">
        {{ lookUpError }}
      </p>
      <!-- Stays in view while scrolling. Sticking stops short of the page's padding, so it's offset by that padding. -->
      <div :class="[WORKTREE_COLUMNS, 'sticky -top-4 z-10 h-8 border-b border-default bg-default text-xs text-muted']">
        <span>Folder</span>
        <span>PR or branch</span>
        <span>PR</span>
        <span>Local</span>
        <span class="text-right">Last commit</span>
        <span />
      </div>
      <div v-for="group in groups" :key="group.id" class="pt-3">
        <ThreadsSectionHeader :label="WORKTREE_GROUP_LABELS[group.id]" :count="group.rows.length" />
        <div class="space-y-1">
          <WorktreesRow
            v-for="row in group.rows"
            :key="row.key"
            :row="row"
            :current="cursor === row.key"
            @open="page.open(row)"
          />
        </div>
      </div>
    </template>
    <p v-else class="py-6 text-center text-sm text-muted">
      {{ refreshing ? 'Reading the worktrees…' : 'No worktrees found in the checkouts.' }}
    </p>
  </section>
</template>
