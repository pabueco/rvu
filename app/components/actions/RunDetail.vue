<script setup lang="ts">
const { runs, starting } = useActionRuns()
const { selectedRunId } = useRunPanel()
const { select } = useWorkspace()
const copy = useCopy()

const now = useNow()

const run = computed(() => runs.value.find(r => r.id === selectedRunId.value) ?? null)
</script>

<template>
  <section class="h-full min-h-0 flex flex-col min-w-0" aria-label="Run">
    <p v-if="!run" class="m-auto text-sm text-muted">Select a run to see its output.</p>

    <template v-else>
      <div class="border-b border-default">
        <ActionsRunHeader :run="run" :now="now">
          <div class="flex items-center gap-2 text-xs">
            <ActionsRunPrTitle :run="run" class="min-w-0" />
            <UButton
              label="Open PR"
              icon="i-lucide-git-pull-request"
              variant="soft"
              color="neutral"
              class="shrink-0"
              @click="select({ kind: 'pr', prKey: run.prKey })"
            />
          </div>

          <!-- An agent's command says nothing about the run, as what it got came in variables. -->
          <div v-if="!run.agent" class="flex items-center gap-1">
            <code class="min-w-0 flex-1 truncate font-mono text-xs text-muted select-text" :title="run.command">{{
              run.command
            }}</code>
            <AppTooltip text="Copy command">
              <UButton
                icon="i-lucide-copy"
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
        <p v-if="starting.has(run.id)" class="px-1 text-sm text-muted">Starting…</p>
        <ActionsRunTerminal v-else :key="run.id" :run="run" />
      </div>
    </template>
  </section>
</template>
