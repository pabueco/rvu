<script setup lang="ts">
import { isBackgroundPrompt } from '@core/actions/action'
import { inspectionActions } from '@core/actions/inspection'

// Changes save at once. An action is edited in Settings › Actions.
const { actions, inspection, setInspection } = usePreferences()

const current = computed(() => inspectionActions(inspection.value, actions.value))
const backgroundPrompts = computed(() => actions.value.filter(isBackgroundPrompt))

const addable = computed(() =>
  backgroundPrompts.value
    .filter(action => !current.value.steps.some(step => step.id === action.id))
    .map(action => ({ value: action.id, label: action.name })),
)
const checkItems = computed(() => backgroundPrompts.value.map(action => ({ value: action.id, label: action.name })))

/** Saves the steps by id, which also drops the ones that are gone. */
function saveSteps(stepIds: string[]) {
  return setInspection({ ...inspection.value, steps: stepIds })
}

const stepIds = computed(() => current.value.steps.map(step => step.id))

function move(index: number, by: -1 | 1) {
  const ids = [...stepIds.value]
  const [moved] = ids.splice(index, 1)
  ids.splice(index + by, 0, moved!)
  return saveSteps(ids)
}

const isLast = (index: number) => index === current.value.steps.length - 1

const remove = (id: string) => saveSteps(stepIds.value.filter(stepId => stepId !== id))
const add = (id: string) => saveSteps([...stepIds.value, id])
const setCheck = (id: string) => setInspection({ ...inspection.value, checkActionId: id })
</script>

<template>
  <SettingsSection label="Steps">
    <div v-for="(step, index) in current.steps" :key="step.id" class="flex items-center gap-2 px-3 py-1.5 text-sm">
      <span class="min-w-0 flex-1 truncate">
        <span class="font-medium text-highlighted">{{ step.name }}</span>
        <span v-if="index === 0" class="text-muted"> · </span>
        <span v-if="index === 0" class="text-muted">Maps the PR · the others link to it</span>
      </span>
      <!-- The first row's up and the last row's down stay in place, hidden, so the rows' buttons line up. -->
      <UButton
        icon="i-lucide-arrow-up"
        variant="ghost"
        color="neutral"
        :disabled="index === 0"
        :class="{ invisible: index === 0 }"
        :aria-label="`Move ${step.name} up`"
        @click="move(index, -1)"
      />
      <UButton
        icon="i-lucide-arrow-down"
        variant="ghost"
        color="neutral"
        :disabled="isLast(index)"
        :class="{ invisible: isLast(index) }"
        :aria-label="`Move ${step.name} down`"
        @click="move(index, 1)"
      />
      <UButton
        icon="i-lucide-trash-2"
        variant="ghost"
        color="neutral"
        :aria-label="`Remove ${step.name}`"
        @click="remove(step.id)"
      />
    </div>

    <p v-if="!current.steps.length" class="px-3 py-2.5 text-sm text-muted">No steps. Inspect has nothing to run.</p>
  </SettingsSection>

  <USelectMenu
    :model-value="undefined"
    :items="addable"
    value-key="value"
    :disabled="!addable.length"
    placeholder="Add step…"
    icon="i-lucide-plus"
    variant="soft"
    color="neutral"
    :search-input="false"
    class="w-48"
    @update:model-value="add"
  />

  <SettingsSection label="Check">
    <SettingsRow label="Action" description="The agent of this action checks every item, in a fresh session.">
      <template #default="{ id }">
        <USelect
          :id="id"
          :model-value="current.check?.id"
          :items="checkItems"
          value-key="value"
          placeholder="Choose an action"
          class="w-48"
          @update:model-value="setCheck"
        />
      </template>
    </SettingsRow>
  </SettingsSection>
</template>
