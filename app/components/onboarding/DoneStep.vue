<script setup lang="ts">
import { CHECK_BADGES, STEP_BADGES } from '~/lib/badges'

const props = defineProps<{ repos: string[] }>()

const { yourMoves, folderCounts } = useWorkspace()
const { checkouts } = usePreferences()
const { finish } = useOnboarding()

const counts = computed(() => [
  { label: 'Action needed', value: yourMoves.value, class: 'text-primary' },
  { label: 'Inbox threads', value: folderCounts.value.inbox, class: 'text-highlighted' },
  { label: 'Waiting on others', value: folderCounts.value.waiting, class: CHECK_BADGES.waiting.text },
])

const FOLDERS = [
  { name: 'Inbox', meaning: 'Threads that need your attention, newest first.' },
  { name: 'Waiting', meaning: 'Threads waiting on someone else.' },
  { name: 'Overview', meaning: 'PRs and stacks grouped by next action.' },
]

// Taken once, so a repo given a checkout here stays in the list with its tick.
const withoutCheckout = props.repos.filter(repo => !checkouts.value[repo])
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col">
    <header class="flex items-center gap-3 px-6 pt-5 pb-4">
      <UIcon :name="STEP_BADGES.done.icon" class="size-8 shrink-0" :class="STEP_BADGES.done.text" />
      <h2 class="font-semibold text-highlighted">Setup complete</h2>
    </header>

    <div class="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 pb-5">
      <ul class="grid grid-cols-3 gap-2">
        <li v-for="count in counts" :key="count.label" class="flex flex-col rounded-md border border-default px-3 py-2">
          <span class="text-xl font-semibold tabular-nums" :class="count.class">{{ count.value }}</span>
          <span class="text-xs text-muted">{{ count.label }}</span>
        </li>
      </ul>

      <dl class="space-y-1.5 text-sm">
        <div v-for="folder in FOLDERS" :key="folder.name" class="flex gap-2">
          <dt class="w-20 shrink-0 font-medium text-highlighted">{{ folder.name }}</dt>
          <dd class="text-muted">{{ folder.meaning }}</dd>
        </div>
      </dl>

      <section v-if="withoutCheckout.length" class="space-y-2 border-t border-default pt-4">
        <h3 class="font-semibold text-highlighted">Add local checkouts (optional)</h3>
        <OnboardingCheckoutRows :repos="withoutCheckout" />
      </section>
    </div>

    <OnboardingFooter>
      <UButton label="Open inbox" @click="finish" />
    </OnboardingFooter>
  </div>
</template>
