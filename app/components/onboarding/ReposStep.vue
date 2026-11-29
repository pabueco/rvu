<script setup lang="ts">
import { plural } from '@core/domain/words'
import { STEP_BADGES } from '~/lib/badges'

const props = defineProps<{ mode: 'setup' | 'add' }>()
const emit = defineEmits<{ sync: [repos: string[]] }>()

const { suggestRepos, resolveRepo, viewer, repos: followed } = useWorkspace()

/** A repo to tick. Ones typed in have no count. */
interface RepoRow {
  repo: string
  openPrs: number | null
}

const rows = ref<RepoRow[]>([])
const ticked = reactive(new Set<string>())
const loadingSuggestions = ref(true)

onMounted(async () => {
  const suggestions = await suggestRepos()
  const suggested = new Set(suggestions.map(s => s.repo))
  // Anything typed in while they loaded stays, below them.
  rows.value = [...suggestions, ...rows.value.filter(row => !suggested.has(row.repo))]
  if (suggestions[0]) ticked.add(suggestions[0].repo)
  loadingSuggestions.value = false
})

const countLabel = (row: RepoRow) => (row.openPrs === null ? undefined : plural(row.openPrs, 'open PR'))

function setTicked(repo: string, on: boolean) {
  if (on) ticked.add(repo)
  else ticked.delete(repo)
}

const input = ref('')
const inputError = ref<string | null>(null)
const resolving = ref(false)

async function addTyped() {
  if (!input.value.trim() || resolving.value) return
  resolving.value = true
  const resolved = await resolveRepo(input.value)
  resolving.value = false

  if ('error' in resolved) {
    inputError.value = resolved.error
    return
  }
  const { repo } = resolved
  // Following it again would start no sync, so the panel would wait for nothing.
  if (followed.value.includes(repo)) {
    inputError.value = `rvu already follows ${repo}.`
    return
  }

  if (!rows.value.some(row => row.repo === repo)) rows.value = [...rows.value, { repo, openPrs: null }]
  ticked.add(repo)
  input.value = ''
  inputError.value = null
}

const syncLabel = computed(() => `Sync ${plural(ticked.size, 'repo')}`)
const hint = computed(() => (props.mode === 'setup' ? 'You can add more later from File › Add Repo' : undefined))

function sync() {
  // In the order they're listed, not the order they were ticked.
  emit(
    'sync',
    rows.value.filter(row => ticked.has(row.repo)).map(row => row.repo),
  )
}
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col">
    <div class="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 pb-5">
      <UAlert
        v-if="mode === 'setup' && viewer"
        :icon="STEP_BADGES.done.icon"
        color="success"
        variant="subtle"
        orientation="horizontal"
        :ui="{ root: 'px-2.5 py-2', title: 'font-normal text-muted', icon: 'size-4' }"
      >
        <template #title>
          Signed in as <span class="font-medium text-highlighted">@{{ viewer.login }}</span> through the GitHub CLI
        </template>
      </UAlert>

      <h3 class="font-semibold text-highlighted">Which repos should rvu follow?</h3>

      <ul
        v-if="loadingSuggestions"
        class="divide-y divide-default rounded-md border border-default"
        aria-label="Loading suggestions"
      >
        <li v-for="n in 3" :key="n" class="flex items-center gap-3 px-3 py-2.5">
          <USkeleton class="size-4 rounded-sm" />
          <USkeleton class="h-4 w-48" />
        </li>
      </ul>
      <ul v-else-if="rows.length" class="divide-y divide-default rounded-md border border-default">
        <li v-for="row in rows" :key="row.repo">
          <UCheckbox
            :model-value="ticked.has(row.repo)"
            :label="row.repo"
            :description="countLabel(row)"
            :ui="{
              root: 'items-center px-3 py-2.5',
              wrapper: 'flex items-baseline gap-3',
              label: 'flex-1 cursor-pointer',
              description: 'text-xs tabular-nums',
            }"
            @update:model-value="setTicked(row.repo, $event === true)"
          />
        </li>
      </ul>

      <form @submit.prevent="addTyped">
        <UFormField :error="inputError ?? undefined">
          <div class="flex gap-2">
            <UInput
              v-model="input"
              class="flex-1"
              placeholder="owner/name or a github.com link"
              autocapitalize="off"
              autocomplete="off"
              spellcheck="false"
            />
            <UButton type="submit" label="Add" variant="soft" color="neutral" :loading="resolving" />
          </div>
        </UFormField>
      </form>
    </div>

    <OnboardingFooter :hint="hint">
      <UButton :label="syncLabel" :disabled="!ticked.size" @click="sync" />
    </OnboardingFooter>
  </div>
</template>
