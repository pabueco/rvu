<script setup lang="ts">
import { draftFromRule, type LinkRule } from '@core/domain/commentLinks'

// Rules save at once. They're made from a bot's comment, so there's no Add button here.
const { linkRules, setLinkRules } = useWorkspace()
const { linkRuleEdit } = useAppDialogs()

type ListedRule = LinkRule & { builtIn?: boolean }
const LINEAR: ListedRule = {
  id: 'linear',
  label: 'Linear issues',
  repo: null,
  author: 'linear-code',
  marker: '',
  links: [{ label: null }],
  builtIn: true,
}

/** Rules for every repo first, then one group per repo. */
const groups = computed(() => {
  const byRepo = new Map<string, ListedRule[]>([['All repos', [LINEAR]]])
  for (const rule of [...linkRules.value].sort((a, b) => a.label.localeCompare(b.label))) {
    const key = rule.repo ?? 'All repos'
    byRepo.set(key, [...(byRepo.get(key) ?? []), rule])
  }
  const [all, ...repos] = [...byRepo.entries()]
  return [all!, ...repos.sort(([a], [b]) => a.localeCompare(b))].map(([label, rules]) => ({ label, rules }))
})

const linksLabel = (count: number) => (count === 1 ? '1 link' : `${count} links`)

const detailOf = (rule: ListedRule) =>
  `@${rule.author} · ${rule.builtIn ? 'every linked issue' : linksLabel(rule.links.length)}`

function edit(rule: LinkRule) {
  linkRuleEdit.value = { draft: draftFromRule(rule), ruleId: rule.id }
}

async function remove(id: string) {
  await setLinkRules(linkRules.value.filter(rule => rule.id !== id))
}
</script>

<template>
  <SettingsSection v-for="group in groups" :key="group.label" :label="group.label">
    <div v-for="rule in group.rules" :key="rule.id" class="flex items-center gap-2 px-3 py-1.5 text-sm">
      <span class="min-w-0 flex-1 truncate">
        <span class="font-medium text-highlighted">{{ rule.label }}</span>
        <span class="text-muted"> · {{ detailOf(rule) }}</span>
      </span>
      <span v-if="rule.builtIn" class="text-xs text-dimmed">Built in</span>
      <template v-else>
        <UButton
          icon="i-lucide-pencil"
          variant="ghost"
          color="neutral"
          :aria-label="`Edit ${rule.label}`"
          @click="edit(rule)"
        />
        <UButton
          icon="i-lucide-trash-2"
          variant="ghost"
          color="neutral"
          :aria-label="`Remove ${rule.label}`"
          @click="remove(rule.id)"
        />
      </template>
    </div>
  </SettingsSection>

  <p class="text-sm text-muted">
    To add one, open a PR’s main thread, find the bot’s comment with the link, and choose
    <span class="text-highlighted">Add to PR links…</span> from its menu. The rule finds that link on every PR that gets
    one.
  </p>
</template>
