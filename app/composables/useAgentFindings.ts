import { sectionOf, sortFindings, type Finding } from '@core/agents/findings'
import { agentSegmentPreference } from './preferences/settings'
import { usePreferences } from './usePreferences'
import { useWorkspace } from './useWorkspace'
import { services, whenReady } from './workspace/services'

const { setAgentSegment } = usePreferences()

const findings = shallowRef<Finding[]>([])
/** One for the whole app: the finding Agent › Findings shows. */
const selectedKey = ref<string | null>(null)

const isOf = (prKey: string, key: string) => (finding: Finding) => finding.prKey === prKey && finding.key === key

const findingOf = (prKey: string, key: string) => findings.value.find(isOf(prKey, key)) ?? null

const findingsOf = (prKey: string) => findings.value.filter(finding => finding.prKey === prKey)

const toCheckCount = (prKey: string) => findingsOf(prKey).filter(finding => sectionOf(finding) === 'to-check').length

/** In memory at once, so a key taken by `nextKey` is taken before anything is awaited. Kept in the order reported. */
async function save(finding: Finding) {
  const same = isOf(finding.prKey, finding.key)
  const known = findings.value.some(same)
  findings.value = known ? findings.value.map(other => (same(other) ? finding : other)) : [...findings.value, finding]
  await services().store.saveFinding(finding)
}

/** Changes the finding as it is now, which a review may have changed since it was read. Null once it's gone. */
async function change(prKey: string, key: string, edit: (finding: Finding) => Finding): Promise<Finding | null> {
  const finding = findingOf(prKey, key)
  if (!finding) return null

  const changed = edit(finding)
  await save(changed)
  return changed
}

/** The current PR's findings, as the list orders them. */
const prFindings = computed(() => {
  const prKey = useWorkspace().currentPr.value?.key
  return prKey ? sortFindings(findingsOf(prKey)) : []
})

const selectedFinding = computed(() => prFindings.value.find(finding => finding.key === selectedKey.value) ?? null)

/** From a notification or a link: Agent › Findings on its PR, with it selected. */
export function openFinding(prKey: string, key: string) {
  const { openPr, prTab } = useWorkspace()
  openPr(prKey)
  prTab.value = 'agent'
  void setAgentSegment('findings')
  selectedKey.value = key
}

/** Puts these in place of the findings in memory, without storing them. For stories. */
export function setFindings(seeded: Finding[]) {
  findings.value = seeded
}

async function load() {
  findings.value = await services().store.listFindings()
  await agentSegmentPreference.load()

  // A PR's findings open on the first one to check, and so does losing the one shown.
  watch(
    [prFindings, selectedKey],
    ([list, selected]) => {
      if (list.some(finding => finding.key === selected)) return
      const firstToCheck = list.find(finding => sectionOf(finding) === 'to-check')
      selectedKey.value = (firstToCheck ?? list[0])?.key ?? null
    },
    { immediate: true },
  )
}

let initialized = false

function init() {
  if (initialized) return
  initialized = true
  whenReady(load)
}

/** What reviews found on each PR, and the one Agent › Findings shows. */
export function useAgentFindings() {
  init()
  return {
    findings: shallowReadonly(findings),
    prFindings,
    selectedKey,
    selectedFinding,
    findingOf,
    findingsOf,
    toCheckCount,
    add: save,
    change,
  }
}
