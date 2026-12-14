<script setup lang="ts">
import { validateReviewType, type FindingKind, type ReviewType } from '@core/agents/reviewType'
import { errorText } from '~/lib/errorText'
import { REVIEW_TYPE_PRESETS } from '~/lib/reviewTypePresets'

// Makes or changes a review type. Saving writes the list at once, like the agent editor does.
const { reviewTypeEdit } = useAppDialogs()
const { agents, reviewTypes, setReviewTypes } = usePreferences()
const toast = useToast()

const name = ref('')
const agentId = ref<string | null>(null)
const instructions = ref('')
const kinds = ref<FindingKind[]>([])
const breakdown = ref(false)
const checkBotComments = ref(false)
/** The example the fields were last filled from, by name. */
const presetName = ref<string>()
const saving = ref(false)

const editing = computed(() => reviewTypeEdit.value?.type != null)

const open = computed({
  get: () => reviewTypeEdit.value !== null,
  set: value => {
    if (!value) reviewTypeEdit.value = null
  },
})

watch(
  reviewTypeEdit,
  edit => {
    if (!edit) return
    name.value = edit.type?.name ?? ''
    agentId.value = edit.type?.agentId ?? null
    instructions.value = edit.type?.instructions ?? ''
    kinds.value = edit.type?.kinds.map(kind => ({ ...kind })) ?? [{ name: '', meaning: '' }]
    breakdown.value = edit.type?.breakdown ?? false
    checkBotComments.value = edit.type?.checkBotComments ?? false
    presetName.value = undefined
  },
  { immediate: true },
)

const presetItems = REVIEW_TYPE_PRESETS.map(preset => ({
  value: preset.name,
  label: preset.name,
  description: preset.description,
}))

const agentItems = computed(() => agents.value.map(agent => ({ value: agent.id, label: agent.name })))

/** Replaces what was typed: the examples sit above the fields, so they're picked before typing. */
function applyPreset(picked: string) {
  const preset = REVIEW_TYPE_PRESETS.find(candidate => candidate.name === picked)
  if (!preset) return
  presetName.value = preset.name
  name.value = preset.type.name
  instructions.value = preset.type.instructions
  kinds.value = preset.type.kinds.map(kind => ({ ...kind }))
  breakdown.value = preset.type.breakdown
  checkBotComments.value = preset.type.checkBotComments

  const agent = agents.value.find(candidate => candidate.name === preset.agentName)
  if (agent) agentId.value = agent.id
}

/** The select knows no null: an unpicked agent shows its placeholder. */
const pickedAgentId = computed({
  get: () => agentId.value ?? undefined,
  set: value => {
    agentId.value = value ?? null
  },
})

const addKind = () => kinds.value.push({ name: '', meaning: '' })
const removeKind = (index: number) => kinds.value.splice(index, 1)

const draft = computed<ReviewType>(() => ({
  id: reviewTypeEdit.value?.type?.id ?? '',
  name: name.value.trim(),
  agentId: agentId.value,
  instructions: instructions.value,
  kinds: kinds.value,
  breakdown: breakdown.value,
  checkBotComments: checkBotComments.value,
}))

const problem = computed(() => validateReviewType(draft.value, agents.value))

async function save() {
  if (problem.value || saving.value) return
  saving.value = true
  const type: ReviewType = {
    ...draft.value,
    id: draft.value.id || crypto.randomUUID(),
    kinds: kinds.value.map(kind => ({ name: kind.name.trim(), meaning: kind.meaning.trim() })),
  }
  try {
    await setReviewTypes(
      editing.value
        ? reviewTypes.value.map(existing => (existing.id === type.id ? type : existing))
        : [...reviewTypes.value, type],
    )
    reviewTypeEdit.value = null
  } catch (e) {
    toast.add({ title: errorText(e), color: 'error' })
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UModal
    v-model:open="open"
    :title="editing ? 'Edit review type' : 'Add review type'"
    description="How one kind of review is done: by which agent, looking for what."
    :ui="{ content: 'max-w-xl' }"
  >
    <template #body>
      <form class="space-y-4" @submit.prevent="save">
        <USelectMenu
          v-if="!editing"
          :model-value="presetName"
          :items="presetItems"
          value-key="value"
          placeholder="Start from an example"
          :search-input="false"
          class="w-full"
          @update:model-value="applyPreset"
        />

        <div class="grid grid-cols-2 gap-3">
          <UFormField label="Name">
            <UInput v-model="name" class="w-full" placeholder="Thorough" autofocus />
          </UFormField>

          <UFormField label="Agent">
            <USelect v-model="pickedAgentId" :items="agentItems" placeholder="Pick an agent" class="w-full" />
          </UFormField>
        </div>

        <UFormField label="Instructions">
          <UTextarea v-model="instructions" class="w-full" :rows="8" autoresize />
          <template #help>
            What to look for, what to skip, how to write. rvu adds how to report findings and point at code.
          </template>
        </UFormField>

        <UFormField
          label="Finding kinds"
          description="Each finding carries one of these. A meaning helps the agent pick."
        >
          <div class="space-y-2">
            <div v-for="(kind, index) in kinds" :key="index" class="flex items-center gap-2">
              <UInput
                v-model="kind.name"
                class="w-36 shrink-0"
                placeholder="Name"
                :aria-label="`Kind ${index + 1} name`"
              />
              <UInput
                v-model="kind.meaning"
                class="min-w-0 flex-1"
                placeholder="What it means, optional"
                :aria-label="`Kind ${index + 1} meaning`"
              />
              <UButton
                icon="i-lucide-trash-2"
                variant="ghost"
                color="neutral"
                :aria-label="`Remove kind ${index + 1}`"
                @click="removeKind(index)"
              />
            </div>
            <UButton label="Add kind" icon="i-lucide-plus" variant="soft" color="neutral" size="sm" @click="addKind" />
          </div>
        </UFormField>

        <UFormField
          label="Break down the PR"
          description="Maps its parts against the description, before looking for findings."
          orientation="horizontal"
        >
          <USwitch v-model="breakdown" />
        </UFormField>

        <UFormField
          label="Check bot comments"
          description="Says on each open bot thread whether its point holds."
          orientation="horizontal"
        >
          <USwitch v-model="checkBotComments" />
        </UFormField>

        <div class="flex items-center justify-between gap-3">
          <p class="text-sm text-muted" role="status">
            {{ problem ?? '' }}
          </p>
          <UButton type="submit" :label="editing ? 'Save' : 'Add'" :loading="saving" :disabled="problem !== null" />
        </div>
      </form>
    </template>
  </UModal>
</template>
