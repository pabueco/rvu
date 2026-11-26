<script setup lang="ts">
import { newestOpenPr } from '@core/domain/prStatus'
import { compileTitleFormat, DEFAULT_TITLE_FORMAT } from '@core/domain/prTitle'

const { snapshots } = useWorkspace()
const { titleFormat, setTitleFormat } = usePreferences()

const isValidFormat = (text: string) => compileTitleFormat(text).ok
const { text: format, commit: commitFormat } = useEditedText(() => titleFormat.value, setTitleFormat, isValidFormat)
const compiled = computed(() => compileTitleFormat(format.value))

function resetFormat() {
  format.value = DEFAULT_TITLE_FORMAT
  commitFormat()
}

/** Your newest PR title, so the preview shows what the format does to real data. */
const sampleTitle = computed(
  () => newestOpenPr(snapshots.value.values())?.title ?? 'fix(login): keep the session after a reload',
)

const preview = computed(() => {
  if (!compiled.value.ok) return null
  const parsed = compiled.value.parser(sampleTitle.value)
  return [
    { label: 'Type', value: parsed.type },
    { label: 'Scope', value: parsed.scope },
    { label: 'Description', value: parsed.description },
  ]
})
</script>

<template>
  <SettingsRow v-slot="{ id }" label="PR title format" stacked>
    <div class="flex gap-2">
      <UInput
        :id="id"
        v-model="format"
        class="flex-1"
        :ui="{ base: 'font-mono' }"
        :color="compiled.ok ? undefined : 'error'"
        :highlight="!compiled.ok"
        autocapitalize="off"
        autocomplete="off"
        spellcheck="false"
        @change="commitFormat"
      />
      <UButton
        label="Reset"
        variant="ghost"
        color="neutral"
        :disabled="format === DEFAULT_TITLE_FORMAT"
        @click="resetFormat"
      />
    </div>
    <p v-if="!compiled.ok" class="text-sm text-error">
      {{ compiled.error }}
    </p>
    <div v-else-if="preview" class="space-y-1.5">
      <p class="truncate text-xs text-dimmed" :title="sampleTitle">
        {{ sampleTitle }}
      </p>
      <dl class="flex flex-wrap gap-1.5 text-xs">
        <div v-for="part in preview" :key="part.label" class="flex min-w-0 gap-1.5 rounded bg-elevated px-1.5 py-0.5">
          <dt class="text-muted">
            {{ part.label }}
          </dt>
          <dd class="min-w-0 truncate text-highlighted">
            {{ part.value ?? '–' }}
          </dd>
        </div>
      </dl>
    </div>
    <p class="text-sm text-muted">
      Use &lt;type&gt;, &lt;scope&gt; and &lt;description&gt;. Square brackets mark an optional part. Titles that don’t
      match are shown in full.
    </p>
  </SettingsRow>
</template>
