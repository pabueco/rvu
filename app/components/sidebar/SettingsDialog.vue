<script setup lang="ts">
import { parseLogins } from '@core/compose/editing'
import { draftFromRule, type LinkRule } from '@core/domain/commentLinks'
import { compileTitleFormat, DEFAULT_TITLE_FORMAT } from '@core/domain/prTitle'
import type { PrListDensity, ReplyPlacement } from '~/composables/useWorkspace'
import { CONTENT_TEXT_SIZE, IMAGE_MAX_WIDTH } from '~/displaySize'
import { openAtLogin } from '~/platform/tauri'

const open = defineModel<boolean>('open', { required: true })
const {
  ignoredLogins, setIgnoredLogins, countedBots, setCountedBots, reviewBots, setReviewBots, titleFormat, setTitleFormat, prListDensity, setPrListDensity,
  replyPlacement, setReplyPlacement, splitPreview, setSplitPreview, showAvatars, setShowAvatars, showInMenuBar, setShowInMenuBar, snapshots,
  contentTextSize, setContentTextSize, imageMaxWidth, setImageMaxWidth, linkRules, setLinkRules,
} = useWorkspace()
const { autoSend, setAutoSend } = useDrafts()
const { providers, providerId, status, ready, setProvider, refreshStatus } = useLlm()
const { regenerateStackNames } = useStackNames()
const toast = useToast()

const startsAtLogin = ref(false)
async function setStartsAtLogin(on: boolean) {
  try {
    await openAtLogin.set(on)
    startsAtLogin.value = on
  }
  catch (e) {
    toast.add({ title: `Couldn’t change this: ${e instanceof Error ? e.message : String(e)}`, color: 'error' })
  }
}

const ignored = ref('')
const bots = ref('')
const verdictBots = ref('')
const format = ref('')
watch(open, (isOpen) => {
  if (!isOpen) return
  ignored.value = ignoredLogins.value.join('\n')
  bots.value = countedBots.value.join('\n')
  verdictBots.value = reviewBots.value.join('\n')
  format.value = titleFormat.value
  void openAtLogin.get().then((on) => { startsAtLogin.value = on })
  // It may have been installed or turned on since the app started.
  void refreshStatus()
})

const providerOptions = computed(() => [
  ...providers.map(p => ({ label: p.label, value: p.id })),
  { label: 'Off', value: LLM_OFF },
])

const providerHelp = computed(() => {
  if (providerId.value === LLM_OFF) return 'Stacks keep their numbered names.'
  switch (status.value?.kind) {
    case 'ready': return 'Names stacks from their PR titles. Titles stay on this Mac.'
    case 'not_installed': return `Needs the apfel tool. ${status.value.hint}`
    case 'unavailable': return status.value.reason
    default: return 'Checking…'
  }
})

const densityOptions: { label: string, value: PrListDensity, description: string }[] = [
  { label: 'Default', value: 'default', description: 'Two lines: the title, then its status' },
  { label: 'Compact', value: 'compact', description: 'One line, without the status text' },
]

const placementOptions: { label: string, value: ReplyPlacement, description: string }[] = [
  { label: 'Below the thread', value: 'bottom', description: 'The preview sits to the right of the editor' },
  { label: 'Right of the thread', value: 'right', description: 'A taller editor, with the preview below it' },
]

const compiled = computed(() => compileTitleFormat(format.value))

/** Your newest PR title, so the preview shows what the format does to real data. */
const sampleTitle = computed(() => {
  let newest: { number: number, title: string } | null = null
  for (const { pr } of snapshots.value.values()) {
    if (pr.status === 'open' && (!newest || pr.number > newest.number)) newest = pr
  }
  return newest?.title ?? 'fix(login): keep the session after a reload'
})

const preview = computed(() => compiled.value.ok ? compiled.value.parser(sampleTitle.value) : null)

const { linkRuleEdit } = useAppDialogs()

type ListedRule = LinkRule & { builtIn?: boolean }
const LINEAR: ListedRule = { id: 'linear', label: 'Linear issues', repo: null, author: 'linear-code', marker: '', links: [{ label: null }], builtIn: true }

/** Rules for every repo first, then one group per repo. */
const linkRuleGroups = computed(() => {
  const byRepo = new Map<string, ListedRule[]>([['All repos', [LINEAR]]])
  for (const rule of [...linkRules.value].sort((a, b) => a.label.localeCompare(b.label))) {
    const key = rule.repo ?? 'All repos'
    byRepo.set(key, [...byRepo.get(key) ?? [], rule])
  }
  const [all, ...repos] = [...byRepo.entries()]
  return [all!, ...repos.sort(([a], [b]) => a.localeCompare(b))].map(([label, rules]) => ({ label, rules }))
})

const linksLabel = (count: number) => count === 1 ? '1 link' : `${count} links`

function editLinkRule(rule: LinkRule) {
  linkRuleEdit.value = { draft: draftFromRule(rule), ruleId: rule.id }
}

async function removeLinkRule(id: string) {
  await setLinkRules(linkRules.value.filter(rule => rule.id !== id))
}

async function save() {
  if (!compiled.value.ok) return
  await setIgnoredLogins(parseLogins(ignored.value))
  await setCountedBots(parseLogins(bots.value))
  await setReviewBots(parseLogins(verdictBots.value))
  await setTitleFormat(format.value)
  open.value = false
}
</script>

<template>
  <UModal v-model:open="open" title="Settings" description="Stored on this machine only.">
    <template #body>
      <form class="space-y-4" @submit.prevent="save">
        <UCheckbox
          :model-value="autoSend"
          label="Send queued drafts automatically after a push"
          description="Pushes that look like a restack still ask first."
          @update:model-value="setAutoSend($event === true)"
        />
        <UCheckbox
          :model-value="showInMenuBar"
          label="Show in the menu bar"
          description="The inbox and its count, a click away from any app."
          @update:model-value="setShowInMenuBar($event === true)"
        />
        <UCheckbox
          :model-value="startsAtLogin"
          label="Open at login"
          description="Starts in the background, without opening the window."
          @update:model-value="setStartsAtLogin($event === true)"
        />
        <UFormField label="PR list">
          <URadioGroup
            :model-value="prListDensity"
            :items="densityOptions"
            @update:model-value="setPrListDensity($event as PrListDensity)"
          />
        </UFormField>
        <UFormField label="Reply section">
          <URadioGroup
            :model-value="replyPlacement"
            :items="placementOptions"
            @update:model-value="setReplyPlacement($event as ReplyPlacement)"
          />
        </UFormField>
        <UCheckbox
          :model-value="splitPreview"
          label="Show the preview next to the editor"
          description="You can still switch to just the editor or just the preview."
          @update:model-value="setSplitPreview($event === true)"
        />
        <UCheckbox
          :model-value="showAvatars"
          label="Show profile pictures in threads"
          description="Loaded from GitHub. Without them, each person gets their initial."
          @update:model-value="setShowAvatars($event === true)"
        />
        <UFormField
          label="Thread text size"
          help="Comments, code and the editor, in pixels. The rest of the app stays the same."
        >
          <UInputNumber
            :model-value="contentTextSize"
            :min="CONTENT_TEXT_SIZE.min"
            :max="CONTENT_TEXT_SIZE.max"
            :step="CONTENT_TEXT_SIZE.step"
            @update:model-value="setContentTextSize($event ?? CONTENT_TEXT_SIZE.default)"
          />
        </UFormField>
        <UFormField
          label="Image max width"
          help="The widest an image in a comment gets, in pixels. Click an image to see it full size."
        >
          <UInputNumber
            :model-value="imageMaxWidth"
            :min="IMAGE_MAX_WIDTH.min"
            :max="IMAGE_MAX_WIDTH.max"
            :step="IMAGE_MAX_WIDTH.step"
            @update:model-value="setImageMaxWidth($event ?? IMAGE_MAX_WIDTH.default)"
          />
        </UFormField>
        <UFormField
          label="PR title format"
          :error="compiled.ok ? undefined : compiled.error"
          help="Use <type>, <scope> and <description>. Square brackets mark an optional part. Titles that don’t match are shown in full."
        >
          <div class="flex gap-2">
            <UInput
              v-model="format"
              class="flex-1 font-mono"
              autocapitalize="off"
              autocomplete="off"
              spellcheck="false"
            />
            <UButton
              type="button"
              color="neutral"
              variant="ghost"
              label="Reset"
              :disabled="format === DEFAULT_TITLE_FORMAT"
              @click="format = DEFAULT_TITLE_FORMAT"
            />
          </div>
          <dl v-if="preview" class="mt-2 rounded-md border border-default px-2.5 py-2 text-xs space-y-1">
            <div class="truncate text-dimmed" :title="sampleTitle">{{ sampleTitle }}</div>
            <div class="flex gap-2"><dt class="w-20 text-muted">Type</dt><dd class="min-w-0 truncate">{{ preview.type ?? '–' }}</dd></div>
            <div class="flex gap-2"><dt class="w-20 text-muted">Scope</dt><dd class="min-w-0 truncate">{{ preview.scope ?? '–' }}</dd></div>
            <div class="flex gap-2"><dt class="w-20 text-muted">Description</dt><dd class="min-w-0 truncate">{{ preview.description }}</dd></div>
          </dl>
        </UFormField>
        <UFormField label="AI provider" :help="providerHelp">
          <div class="flex gap-2">
            <USelect
              :model-value="providerId"
              :items="providerOptions"
              class="flex-1"
              @update:model-value="setProvider($event as string)"
            />
            <UButton
              v-if="ready && providerId !== LLM_OFF"
              type="button"
              color="neutral"
              variant="ghost"
              label="Regenerate stack names"
              @click="regenerateStackNames"
            />
          </div>
        </UFormField>
        <UFormField
          label="Ignored people"
          help="Their comments never put a thread in your inbox. One login per line."
        >
          <UTextarea
            v-model="ignored"
            class="w-full"
            :rows="4"
            autoresize
            :maxrows="10"
            placeholder="some-bot&#10;another-login"
            autocapitalize="off"
            autocomplete="off"
            spellcheck="false"
          />
        </UFormField>
        <UFormField
          label="Bots to treat as people"
          help="Their comments and review summaries count like anyone else’s, so they can put a thread in your inbox. One login per line, as shown on their comments."
        >
          <UTextarea
            v-model="bots"
            class="w-full"
            :rows="2"
            autoresize
            :maxrows="10"
            placeholder="some-review-bot"
            autocapitalize="off"
            autocomplete="off"
            spellcheck="false"
          />
        </UFormField>
        <UFormField
          label="Bots whose reviews count"
          help="Their approvals and change requests count toward a PR’s review state like a person’s. Other bot reviews are only listed. One login per line."
        >
          <UTextarea
            v-model="verdictBots"
            class="w-full"
            :rows="2"
            autoresize
            :maxrows="10"
            placeholder="some-review-bot"
            autocapitalize="off"
            autocomplete="off"
            spellcheck="false"
          />
        </UFormField>
        <UFormField
          label="PR links"
          help="Links that tools post as comments, shown above a PR’s threads. Add one from a bot’s comment in the main thread."
        >
          <div class="space-y-2">
            <section v-for="group in linkRuleGroups" :key="group.label">
              <h3 class="mb-1 text-xs font-medium text-muted">
                {{ group.label }}
              </h3>
              <ul class="divide-y divide-default rounded-md border border-default">
                <li v-for="rule in group.rules" :key="rule.id" class="flex items-center gap-2 px-2.5 py-1.5 text-sm">
                  <span class="min-w-0 flex-1 truncate">
                    <span class="font-medium">{{ rule.label }}</span>
                    <span class="text-muted"> · @{{ rule.author }} · {{ rule.builtIn ? 'every linked issue' : linksLabel(rule.links.length) }}</span>
                  </span>
                  <template v-if="rule.builtIn">
                    <span class="text-xs text-dimmed">Built in</span>
                  </template>
                  <template v-else>
                    <UButton icon="i-lucide-pencil" size="xs" variant="ghost" color="neutral" :aria-label="`Edit ${rule.label}`" @click="editLinkRule(rule)" />
                    <UButton icon="i-lucide-trash-2" size="xs" variant="ghost" color="neutral" :aria-label="`Remove ${rule.label}`" @click="removeLinkRule(rule.id)" />
                  </template>
                </li>
              </ul>
            </section>
          </div>
        </UFormField>
        <UFormField
          label="Actions"
          help="Commands to run on a PR from its header, in the repo’s local checkout."
        >
          <SidebarActionsSettings />
        </UFormField>
        <div class="flex justify-end">
          <UButton type="submit" label="Save" :disabled="!compiled.ok" />
        </div>
      </form>
    </template>
  </UModal>
</template>
