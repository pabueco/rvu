<script setup lang="ts">
import { defaultAgent } from '@core/agents/agent'

// Changes save at once, through the agent editor or the remove button.
const { agents, setAgents, defaultAgentId, setDefaultAgentId } = usePreferences()
const { agentEdit } = useAppDialogs()

const agentItems = computed(() => agents.value.map(agent => ({ value: agent.id, label: agent.name })))

const chosen = computed(() => defaultAgent(agents.value, defaultAgentId.value)?.id)

async function remove(id: string) {
  await setAgents(agents.value.filter(agent => agent.id !== id))
}
</script>

<template>
  <div class="flex items-center justify-between gap-3">
    <p class="text-sm text-muted">
      Agents run your prompts and answer your questions, and report on a PR’s Agent tab. Each agent is a set of
      commands, which get the session, rvu’s tools and the PR as <code class="font-mono">RVU_*</code> variables. The
      prompt comes on stdin, or in a terminal as <code class="font-mono">$RVU_PROMPT</code>.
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

  <p v-else class="text-sm text-muted">No agents yet. Add one to have it report on a PR, or to ask it about one.</p>

  <SettingsSection v-if="agents.length" label="Default">
    <SettingsRow label="Default agent" description="Answers Ask agent and runs prompts.">
      <template #default="{ id }">
        <USelect
          :id="id"
          :model-value="chosen"
          :items="agentItems"
          class="w-56"
          @update:model-value="setDefaultAgentId"
        />
      </template>
    </SettingsRow>
  </SettingsSection>
</template>
