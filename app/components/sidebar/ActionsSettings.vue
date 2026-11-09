<script setup lang="ts">
import type { Action } from '@core/actions/action'

// Changes save at once, like the PR links, not through the dialog's Save button.
const { actions, setActions } = useActionRuns()
const { actionEdit } = useAppDialogs()

const sorted = computed(() => [...actions.value].sort((a, b) => a.name.localeCompare(b.name)))

const scopeLabel = (action: Action) => action.repos?.length ? action.repos.join(', ') : 'All repos'

async function remove(id: string) {
  await setActions(actions.value.filter(action => action.id !== id))
}
</script>

<template>
  <div class="space-y-2">
    <ul v-if="sorted.length" class="divide-y divide-default rounded-md border border-default">
      <li v-for="action in sorted" :key="action.id" class="flex items-center gap-2 px-2.5 py-1.5 text-sm">
        <UIcon
          :name="action.mode === 'interactive' ? 'i-lucide-square-terminal' : 'i-lucide-play'"
          class="size-4 shrink-0 text-muted"
          :aria-label="action.mode === 'interactive' ? 'Interactive' : 'Background'"
        />
        <span class="min-w-0 flex-1 truncate">
          <span class="font-medium">{{ action.name }}</span>
          <span class="text-muted"> · {{ scopeLabel(action) }}</span>
        </span>
        <UBadge size="sm" variant="subtle" color="neutral" :label="action.mode === 'interactive' ? 'Interactive' : 'Background'" />
        <UButton icon="i-lucide-pencil" size="xs" variant="ghost" color="neutral" :aria-label="`Edit ${action.name}`" @click="actionEdit = { action }" />
        <UButton icon="i-lucide-trash-2" size="xs" variant="ghost" color="neutral" :aria-label="`Remove ${action.name}`" @click="remove(action.id)" />
      </li>
    </ul>
    <UButton label="Add action…" icon="i-lucide-plus" size="xs" variant="soft" color="neutral" @click="actionEdit = { action: null }" />
  </div>
</template>
