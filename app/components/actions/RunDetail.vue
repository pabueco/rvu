<script setup lang="ts">
// The Actions folder's detail pane: the selected run, with its terminal filling the rest.
const { runs, selectedRunId, starting } = useActionRuns()
const { select } = useWorkspace()
const copy = useCopy()

const now = useNow()

const run = computed(() => runs.value.find(r => r.id === selectedRunId.value) ?? null)
</script>

<template>
  <section class="h-full min-h-0 flex flex-col min-w-0" aria-label="Run">
    <p v-if="!run" class="m-auto text-sm text-muted">
      Select a run to see its output.
    </p>
    <template v-else>
      <div class="border-b border-default">
        <ActionsRunHeader :run="run" :now="now">
          <div class="flex items-center gap-2 text-xs">
            <ActionsRunPrTitle :run="run" class="min-w-0" />
            <UButton
              label="Open PR"
              icon="i-lucide-git-pull-request"
              size="xs"
              variant="soft"
              color="neutral"
              class="shrink-0"
              @click="select({ kind: 'pr', prKey: run.prKey })"
            />
          </div>
          <div class="flex items-center gap-1">
            <code class="min-w-0 flex-1 truncate font-mono text-xs text-muted select-text" :title="run.command">{{ run.command }}</code>
            <AppTooltip text="Copy command">
              <UButton
                icon="i-lucide-copy"
                size="xs"
                variant="ghost"
                color="neutral"
                aria-label="Copy command"
                @click="copy(run.command, 'command', { showText: false })"
              />
            </AppTooltip>
          </div>
        </ActionsRunHeader>
      </div>
      <div class="flex-1 min-h-0 p-2">
        <p v-if="starting.has(run.id)" class="px-1 text-xs text-muted">
          Starting…
        </p>
        <ActionsRunTerminal v-else :key="run.id" :run="run" />
      </div>
    </template>
  </section>
</template>
