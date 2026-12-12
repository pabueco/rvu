<script setup lang="ts">
// Changes save at once, through the agent editor or the remove button.
const { agents, setAgents, questionAgentId, setQuestionAgentId } = usePreferences()
const { agentEdit } = useAppDialogs()

const FIRST_AGENT = 'first'

/** Agents keep the order they were added in, since "the first agent" answers until one is chosen. */
const questionItems = computed(() => [
  { value: FIRST_AGENT, label: 'The first agent' },
  ...agents.value.map(agent => ({ value: agent.id, label: agent.name })),
])

const chosen = computed(() =>
  agents.value.some(agent => agent.id === questionAgentId.value) ? questionAgentId.value! : FIRST_AGENT,
)

const choose = (value: string) => setQuestionAgentId(value === FIRST_AGENT ? null : value)

async function remove(id: string) {
  await setAgents(agents.value.filter(agent => agent.id !== id))
}
</script>

<template>
  <div class="flex items-center justify-between gap-3">
    <p class="text-sm text-muted">
      Agents answer your questions about PRs, in a worktree of rvu’s own. Each agent is a set of commands. rvu passes the
      prompt on stdin, and the session, its tools and the PR’s data as
      <code class="font-mono">RVU_*</code> variables.
    </p>
    <UButton
      label="Add agent…"
      icon="i-lucide-plus"
      variant="soft"
      color="neutral"
      class="shrink-0"
      @click="agentEdit = { agent: null }"
    />
  </div>

  <SettingsSection v-if="agents.length">
    <div v-for="agent in agents" :key="agent.id" class="flex items-center gap-2 px-3 py-1.5 text-sm">
      <UIcon name="i-lucide-bot" class="size-4 shrink-0 text-muted" />
      <span class="min-w-0 flex-1">
        <span class="block truncate font-medium text-highlighted">{{ agent.name }}</span>
        <span class="block truncate font-mono text-xs text-muted">{{ agent.startCommand }}</span>
      </span>
      <UButton
        icon="i-lucide-pencil"
        variant="ghost"
        color="neutral"
        :aria-label="`Edit ${agent.name}`"
        @click="agentEdit = { agent }"
      />
      <UButton
        icon="i-lucide-trash-2"
        variant="ghost"
        color="neutral"
        :aria-label="`Remove ${agent.name}`"
        @click="remove(agent.id)"
      />
    </div>
  </SettingsSection>

  <p v-else class="text-sm text-muted">No agents yet. Add one to ask it about a PR.</p>

  <SettingsSection v-if="agents.length" label="Questions">
    <SettingsRow label="Questions use" description="Answers Ask agent on threads and lines.">
      <template #default="{ id }">
        <USelect :id="id" :model-value="chosen" :items="questionItems" class="w-56" @update:model-value="choose" />
      </template>
    </SettingsRow>
  </SettingsSection>
</template>
