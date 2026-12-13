<script setup lang="ts">
import { reviewTypeSummary } from '@core/agents/reviewType'
import { TERMINAL_COMMAND_VARIABLES } from '@core/agents/variables'
import { REVIEW_ICON } from '~/lib/badges'

// Changes save at once, through the agent editor or the remove button.
const {
  agents,
  setAgents,
  reviewTypes,
  setReviewTypes,
  questionAgentId,
  setQuestionAgentId,
  terminalCommand,
  setTerminalCommand,
} = usePreferences()
const { agentEdit, reviewTypeEdit } = useAppDialogs()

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

async function removeReviewType(id: string) {
  await setReviewTypes(reviewTypes.value.filter(type => type.id !== id))
}

const { text: terminalText, commit: commitTerminalCommand } = useEditedText(
  () => terminalCommand.value,
  text => setTerminalCommand(text.trim()),
)
</script>

<template>
  <div class="flex items-center justify-between gap-3">
    <p class="text-sm text-muted">
      Agents answer your questions and review PRs, in a worktree of rvu’s own. Each agent is a set of commands. rvu
      passes the prompt on stdin, and the session, its tools and the PR’s data as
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

  <div class="flex items-center justify-between gap-3">
    <h3 class="px-0.5 text-xs font-medium text-muted">Review types</h3>
    <UButton
      label="Add review type…"
      icon="i-lucide-plus"
      variant="soft"
      color="neutral"
      class="shrink-0"
      @click="reviewTypeEdit = { type: null }"
    />
  </div>

  <SettingsSection v-if="reviewTypes.length">
    <div v-for="type in reviewTypes" :key="type.id" class="flex items-center gap-2 px-3 py-1.5 text-sm">
      <UIcon :name="REVIEW_ICON" class="size-4 shrink-0 text-muted" />
      <span class="min-w-0 flex-1 truncate">
        <span class="font-medium text-highlighted">{{ type.name }}</span>
        <span class="text-muted"> · </span>
        <span class="text-muted">{{ reviewTypeSummary(type, agents) }}</span>
      </span>
      <UButton
        icon="i-lucide-pencil"
        variant="ghost"
        color="neutral"
        :aria-label="`Edit ${type.name}`"
        @click="reviewTypeEdit = { type }"
      />
      <UButton
        icon="i-lucide-trash-2"
        variant="ghost"
        color="neutral"
        :aria-label="`Remove ${type.name}`"
        @click="removeReviewType(type.id)"
      />
    </div>
  </SettingsSection>

  <SettingsSection v-if="agents.length" label="Questions">
    <SettingsRow label="Questions use" description="Answers Ask agent on threads, lines and parts.">
      <template #default="{ id }">
        <USelect :id="id" :model-value="chosen" :items="questionItems" class="w-56" @update:model-value="choose" />
      </template>
    </SettingsRow>
  </SettingsSection>

  <SettingsSection v-if="agents.length" label="Sessions">
    <SettingsRow
      v-slot="{ id }"
      label="Open a session in a terminal"
      description="For Continue in terminal. Without it, a session’s command can only be copied."
      stacked
    >
      <UInput
        :id="id"
        v-model="terminalText"
        class="w-full"
        :ui="{ base: 'font-mono text-xs' }"
        placeholder='open -na Ghostty --args -e "$RVU_SESSION_COMMAND"'
        autocapitalize="off"
        autocomplete="off"
        spellcheck="false"
        @change="commitTerminalCommand"
      />
      <p class="text-sm text-muted">Runs with your shell in the session’s folder. It gets:</p>
      <dl class="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        <template v-for="variable in TERMINAL_COMMAND_VARIABLES" :key="variable.name">
          <dt class="font-mono text-highlighted">${{ variable.name }}</dt>
          <dd class="text-muted">
            {{ variable.description }}
          </dd>
        </template>
      </dl>
    </SettingsRow>
  </SettingsSection>
</template>
