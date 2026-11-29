<script setup lang="ts">
// First-run setup, and File › Add Repo. Setup can't be dismissed and ends on the done
// step. Adding is a normal dialog that closes once its repos are synced.
const props = defineProps<{ mode: 'setup' | 'add' }>()
const open = defineModel<boolean>('open', { required: true })

const { addRepo, syncStates } = useWorkspace()
const toast = useToast()

const step = ref<'repos' | 'sync' | 'done'>('repos')
const chosen = ref<string[]>([])

const setup = computed(() => props.mode === 'setup')

const title = computed(() => {
  if (step.value === 'repos') return setup.value ? 'Set up rvu' : 'Add repos'
  if (step.value === 'sync') return 'Getting your PRs'
  return 'You’re set'
})

const description = computed(() => {
  if (step.value === 'sync') return new Intl.ListFormat('en', { type: 'conjunction' }).format(chosen.value)
  if (step.value === 'repos' && setup.value) return 'Your PR conversations, sorted by whose turn it is.'
  return undefined
})

function sync(repos: string[]) {
  chosen.value = repos
  for (const repo of repos) void follow(repo)
  step.value = 'sync'
}

/** Drops a repo that couldn't be followed, so the sync step doesn't wait on it. */
async function follow(repo: string) {
  const error = await addRepo(repo, { initial: true })
  if (!error) return

  toast.add({ title: `Couldn’t add ${repo}`, description: error, color: 'error' })
  chosen.value = chosen.value.filter(r => r !== repo)
  if (!chosen.value.length) step.value = 'repos'
}

const synced = computed(
  () => chosen.value.length > 0 && chosen.value.every(repo => syncStates.value[repo]?.progress?.stage === 'done'),
)

watch(synced, done => {
  if (!done || step.value !== 'sync') return
  if (setup.value) step.value = 'done'
  else open.value = false
})
</script>

<template>
  <UModal
    v-model:open="open"
    :title="title"
    :description="description"
    :dismissible="!setup"
    :ui="{ content: 'divide-y-0', overlay: setup ? 'backdrop-blur-sm' : undefined }"
  >
    <template #content="{ close }">
      <header v-if="step !== 'done'" class="space-y-4 px-6 pt-5 pb-4">
        <div class="flex items-start justify-between gap-3">
          <OnboardingHeading :title="title" :description="description" />
          <UButton
            v-if="!setup"
            icon="i-lucide-x"
            variant="ghost"
            color="neutral"
            aria-label="Close"
            class="-me-2"
            @click="close"
          />
        </div>
        <OnboardingStepRow v-if="setup" :current="step" />
      </header>

      <OnboardingReposStep v-if="step === 'repos'" :mode="mode" @sync="sync" />
      <OnboardingSyncStep v-else-if="step === 'sync'" :repos="chosen" :mode="mode" @keep-working="close" />
      <OnboardingDoneStep v-else :repos="chosen" />
    </template>
  </UModal>
</template>
