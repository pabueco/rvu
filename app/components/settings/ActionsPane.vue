<script setup lang="ts">
import type { Action } from '@core/actions/action'

// Changes save at once, through the action editor or the remove button.
const { actions, setActions } = useActionRuns()
const { actionEdit } = useAppDialogs()

const sorted = computed(() => [...actions.value].sort((a, b) => a.name.localeCompare(b.name)))

const scopeLabel = (action: Action) => (action.repos?.length ? action.repos.join(', ') : 'All repos')

async function remove(id: string) {
  await setActions(actions.value.filter(action => action.id !== id))
}
</script>

<template>
  <div class="flex items-center justify-between gap-3">
    <p class="text-xs text-muted">
      Each one runs in the repo’s checkout with your terminal’s environment, and gets the PR’s number, branch and more
      as
      <code class="font-mono">CODECOMMS_*</code> variables.
    </p>
    <UButton
      label="Add action…"
      icon="i-lucide-plus"
      size="sm"
      variant="soft"
      color="neutral"
      class="shrink-0"
      @click="actionEdit = { action: null }"
    />
  </div>
  <SettingsSection v-if="sorted.length">
    <div v-for="action in sorted" :key="action.id" class="flex items-center gap-2 px-3 py-1.5 text-sm">
      <UIcon
        :name="action.mode === 'interactive' ? 'i-lucide-square-terminal' : 'i-lucide-play'"
        class="size-4 shrink-0 text-muted"
        :aria-label="action.mode === 'interactive' ? 'Interactive' : 'Background'"
      />
      <span class="min-w-0 flex-1 truncate">
        <span class="font-medium text-highlighted">{{ action.name }}</span>
        <span class="text-muted"> · {{ scopeLabel(action) }}</span>
      </span>
      <UBadge
        size="sm"
        variant="subtle"
        color="neutral"
        :label="action.mode === 'interactive' ? 'Interactive' : 'Background'"
      />
      <UButton
        icon="i-lucide-pencil"
        variant="ghost"
        color="neutral"
        :aria-label="`Edit ${action.name}`"
        @click="actionEdit = { action }"
      />
      <UButton
        icon="i-lucide-trash-2"
        variant="ghost"
        color="neutral"
        :aria-label="`Remove ${action.name}`"
        @click="remove(action.id)"
      />
    </div>
  </SettingsSection>
  <p v-else class="text-sm text-muted">No actions yet. Add one to run it from a PR’s header.</p>
</template>
