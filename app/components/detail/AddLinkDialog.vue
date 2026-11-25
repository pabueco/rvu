<script setup lang="ts">
import { ruleFromDraft, type DraftLink, type RuleDraft } from '@core/domain/commentLinks'
import { errorText } from '~/errorText'

// Makes or changes a rule, so the links a tool posts show above every PR's threads.
const { linkRuleEdit } = useAppDialogs()
const { linkRules, setLinkRules, linkRuleReach, repos } = useWorkspace()
const toast = useToast()

const ALL_REPOS = '*'

const draft = ref<RuleDraft | null>(null)
const scope = ref(ALL_REPOS)
const saving = ref(false)

const editing = computed(() => linkRuleEdit.value?.ruleId != null)

const open = computed({
  get: () => linkRuleEdit.value !== null,
  set: value => {
    if (!value) linkRuleEdit.value = null
  },
})

watch(linkRuleEdit, edit => {
  if (!edit) return
  // A copy, so closing without saving leaves the rule as it was.
  draft.value = structuredClone(toRaw(edit.draft))
  scope.value = edit.draft.repo ?? ALL_REPOS
})

const scopeItems = computed(() => {
  const known = new Set(repos.value)
  if (draft.value?.repo) known.add(draft.value.repo)
  return [{ label: 'All repos', value: ALL_REPOS }, ...[...known].sort().map(repo => ({ label: repo, value: repo }))]
})

const matchItems = [
  { label: 'Text has', value: 'text' },
  { label: 'Address has', value: 'url' },
]
const matchKind = (link: DraftLink) => (link.selector.urlIncludes !== undefined ? 'url' : 'text')
const matchValue = (link: DraftLink) => link.selector.urlIncludes ?? link.selector.textIncludes ?? ''
function setMatch(link: DraftLink, kind: string, value: string) {
  link.selector = kind === 'url' ? { urlIncludes: value } : { textIncludes: value }
}

const rule = computed(() =>
  draft.value
    ? ruleFromDraft(
        { ...draft.value, repo: scope.value === ALL_REPOS ? null : scope.value },
        linkRuleEdit.value?.ruleId ?? 'draft',
      )
    : null,
)

const reach = computed(() => (rule.value ? linkRuleReach(rule.value) : 0))

async function save() {
  if (!rule.value || saving.value) return
  saving.value = true
  try {
    const id = linkRuleEdit.value?.ruleId
    await setLinkRules(
      id
        ? linkRules.value.map(r => (r.id === id ? rule.value! : r))
        : [...linkRules.value, { ...rule.value, id: `rule-${Date.now().toString(36)}` }],
    )
    linkRuleEdit.value = null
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
    :title="editing ? 'Edit PR links' : 'Add to PR links'"
    description="Shows links from comments like this one above the threads of every PR that has one."
  >
    <template #body>
      <form v-if="draft" class="space-y-4" @submit.prevent="save">
        <UFormField label="Name" help="Also used for a link whose text is its address.">
          <UInput v-model="draft.label" class="w-full" placeholder="Storybook" autofocus />
        </UFormField>

        <UFormField label="Links" help="Only ticked links show, each found by what its text or address contains.">
          <p v-if="!draft.links.length" class="text-sm text-muted">This comment has no links.</p>
          <ul class="space-y-3">
            <li v-for="(link, index) in draft.links" :key="index" class="flex items-start gap-2">
              <UCheckbox v-model="link.picked" class="mt-1.5" :aria-label="`Show ${link.text}`" />
              <div class="min-w-0 flex-1 space-y-1">
                <UInput
                  v-model="link.label"
                  size="sm"
                  class="w-full"
                  :placeholder="draft.label || link.text"
                  :disabled="!link.picked"
                />
                <div class="flex gap-1">
                  <USelect
                    :model-value="matchKind(link)"
                    :items="matchItems"
                    size="sm"
                    class="w-32 shrink-0"
                    :disabled="!link.picked"
                    @update:model-value="setMatch(link, $event as string, matchValue(link))"
                  />
                  <UInput
                    :model-value="matchValue(link)"
                    size="sm"
                    class="min-w-0 flex-1 font-mono"
                    :disabled="!link.picked"
                    autocapitalize="off"
                    autocomplete="off"
                    spellcheck="false"
                    @update:model-value="setMatch(link, matchKind(link), String($event))"
                  />
                </div>
                <p v-if="link.url" class="truncate text-xs text-dimmed" :title="link.url">
                  Here: {{ link.text === link.url ? link.url : `${link.text} · ${link.url}` }}
                </p>
              </div>
            </li>
          </ul>
        </UFormField>

        <UFormField
          label="Recognized by"
          :help="`Text that comments by @${draft.author} have to contain. It should be the same on every PR.`"
        >
          <UInput
            v-model="draft.marker"
            class="w-full font-mono"
            autocapitalize="off"
            autocomplete="off"
            spellcheck="false"
          />
        </UFormField>

        <UFormField label="Repos">
          <USelect v-model="scope" :items="scopeItems" class="w-full" />
        </UFormField>

        <div class="flex items-center justify-between gap-3">
          <p class="text-sm text-muted" role="status">
            {{
              rule
                ? `Would show on ${reach} open ${reach === 1 ? 'PR' : 'PRs'}.`
                : 'Needs a name, the text to recognize, and ticked links that say what they match.'
            }}
          </p>
          <UButton type="submit" :label="editing ? 'Save' : 'Add'" :loading="saving" :disabled="!rule" />
        </div>
      </form>
    </template>
  </UModal>
</template>
