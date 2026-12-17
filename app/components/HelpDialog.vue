<script setup lang="ts">
import { STATE_LABELS, STATE_ORDER, type ThreadState } from '@core/domain/threadState'
import { shortcutKeys } from '~/lib/shortcuts'

const open = defineModel<boolean>('open', { required: true })
const { shortcutsOpen } = useAppDialogs()

const STATE_MEANINGS: Record<ThreadState, string> = {
  needs_you: 'It’s your turn. Someone wrote to you, or your review was requested.',
  pending: 'You wrote it in your review. Nobody sees it until you submit the review.',
  waiting: 'You’ve had your say, and it’s someone else’s turn.',
  addressed: 'The code under the thread changed and nobody has written since, so it may be handled.',
  done: 'You marked it done here. It’s still open on GitHub until someone resolves it, and a new message brings it back.',
  resolved: 'Resolved on GitHub.',
  quiet: 'You aren’t part of this one, or there’s nothing to answer.',
}

function showShortcuts() {
  open.value = false
  shortcutsOpen.value = true
}
</script>

<template>
  <UModal v-model:open="open" title="Help" description="How to set rvu up and what it shows you.">
    <template #body>
      <div class="space-y-5 text-sm text-default">
        <section class="space-y-1.5">
          <h3 class="text-sm font-semibold text-highlighted">Setup</h3>
          <ul class="list-disc space-y-1.5 pl-4">
            <li>
              <strong class="font-medium">GitHub:</strong> the app signs in through
              <code class="font-mono text-xs">gh</code>. Run <code class="font-mono text-xs">gh auth login</code> if it
              can’t see your account.
            </li>
            <li>
              <strong class="font-medium">Repos:</strong> add one with File › Add Repo… Only PRs you’re involved in load
              up front. The rest load when you open them.
            </li>
            <li>
              <strong class="font-medium">Local checkout:</strong> set it from a repo’s ⋯ menu to open a thread’s file
              in your editor and see the repo’s worktrees. With <code class="font-mono text-xs">gt</code> set up there,
              it also lists your unsubmitted branches.
            </li>
            <li>
              <strong class="font-medium">Actions:</strong> prompts and commands to run on a PR, from the Run menu in
              its header. Change them or add your own in Settings › Actions. They run where the PR is checked out,
              except for prompts in the background, which don’t need that.
            </li>
            <li>
              <strong class="font-medium">Agents:</strong> prompts and questions need one, which you add in Settings ›
              Agents. What agents report about a PR and your questions to them are on its Agent tab, which only you see.
              What they report about specific lines shows in the diff too.
            </li>
            <li>
              <strong class="font-medium">Provider:</strong> where a repo’s PRs get reviewed. Graphite is detected from
              your checkout or from its stack comments on PRs, and you can overrule that in a repo’s ⋯ menu. With
              Graphite, links lead there and the checkout commands use <code class="font-mono text-xs">gt get</code> and
              <code class="font-mono text-xs">gt co</code>.
            </li>
            <li>
              <strong class="font-medium">Stack names:</strong> install <code class="font-mono text-xs">apfel</code> and
              turn on Apple Intelligence to have them named on this Mac. It’s optional.
            </li>
          </ul>
        </section>

        <section class="space-y-1.5">
          <h3 class="text-sm font-semibold text-highlighted">What the states mean</h3>
          <dl class="space-y-2">
            <div v-for="state in STATE_ORDER" :key="state" class="flex items-start gap-2">
              <dt class="w-24 shrink-0">
                <StateBadge :state="state" :aria-label="STATE_LABELS[state]" />
              </dt>
              <dd>{{ STATE_MEANINGS[state] }}</dd>
            </div>
          </dl>
          <p class="text-xs text-muted">Hover over a thread or its state to see why it’s there.</p>
        </section>

        <div class="flex items-center justify-between gap-4 border-t border-default pt-4">
          <UButton
            icon="i-lucide-keyboard"
            label="Keyboard shortcuts"
            variant="soft"
            color="neutral"
            @click="showShortcuts"
          />
          <ShortcutKeys :keys="shortcutKeys('showShortcuts')" />
        </div>
      </div>
    </template>
  </UModal>
</template>
