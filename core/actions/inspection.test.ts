import { describe, expect, it } from 'vitest'
import type { AgentResponse, Item, Report } from '../agents/reports'
import { commandAction, item, newRun, pr, promptAction, report } from '../testing/builders'
import {
  branches,
  endedEarly,
  inspectionActions,
  inspectionLine,
  inspectionOpening,
  branchStatus,
  inspectionNotification,
  newInspection,
  stripState,
  withInspectionDefaults,
  type Branch,
  type BranchPhase,
  type Inspection,
} from './inspection'
import { startRun, type ActionRun, type RunEnd } from './run'

const background = (id: string, name: string) => promptAction({ id, name, mode: 'background', takesItems: false })

const behavior = background('behavior', 'Behavior')
const problems = background('problems', 'Problems')
const check = background('check', 'Check')

const codexAgrees: AgentResponse = {
  agent: { id: 'codex', name: 'Codex' },
  kind: 'agree',
  note: '',
  references: [],
  code: null,
  runId: 'check',
  at: '2026-12-20T10:00:00Z',
}

describe('withInspectionDefaults', () => {
  it('adds the three, deletes Review and Explain whatever they say now, and names the new ones', () => {
    const { actions, setting } = withInspectionDefaults(
      [
        commandAction({ id: 'count', name: 'Count' }),
        promptAction({ id: 'r', name: 'Review', prompt: 'mine' }),
        promptAction({ id: 'e', name: 'Explain this PR' }),
      ],
      { steps: [behavior, problems], check },
    )

    expect(actions.map(({ name }) => name)).toEqual(['Count', 'Behavior', 'Problems', 'Check'])
    expect(setting).toEqual({ steps: ['behavior', 'problems'], checkActionId: 'check' })
  })
})

describe('inspectionActions', () => {
  const actions = [behavior, problems, check, promptAction({ id: 'terminal', mode: 'terminal' })]

  it('runs the steps in the setting’s order, and the check', () => {
    const setting = { steps: ['problems', 'behavior'], checkActionId: 'check' }

    expect(inspectionActions(setting, actions)).toEqual({ steps: [problems, behavior], check })
  })

  it('leaves out a deleted action and a terminal prompt, and has no check when its action is gone', () => {
    const setting = { steps: ['behavior', 'gone', 'terminal'], checkActionId: 'gone' }

    expect(inspectionActions(setting, actions)).toEqual({ steps: [behavior], check: null })
  })

  it('has no check for a command', () => {
    const withCommand = [...actions, commandAction({ id: 'count' })]

    expect(inspectionActions({ steps: [], checkActionId: 'count' }, withCommand).check).toBeNull()
  })
})

describe('newInspection', () => {
  it('starts with each step named as its action is, at the PR’s head, with nothing run', () => {
    const inspection = newInspection(pr(1, { headOid: 'h1' }), [behavior, problems], '2026-12-20T10:00:00Z')

    expect(inspection).toEqual({
      prKey: 'o/r#1',
      at: '2026-12-20T10:00:00Z',
      head: 'h1',
      steps: [
        { actionId: 'behavior', name: 'Behavior', runId: null, checkRunId: null },
        { actionId: 'problems', name: 'Problems', runId: null, checkRunId: null },
      ],
    })
  })
})

describe('branches', () => {
  const AT = '2026-12-20T10:00:00Z'
  const running = (id: string) => startRun(newRun(), id, AT)
  const ended = (id: string, end: RunEnd) => ({ ...running(id), end })
  const succeeded = (id: string) => ended(id, { status: 'succeeded', at: AT })

  /** One step, Behavior, as far as it got. */
  const inspectionWith = (runId: string | null, checkRunId: string | null = null): Inspection => ({
    ...newInspection(pr(1), [behavior], AT),
    steps: [{ actionId: 'behavior', name: 'Behavior', runId, checkRunId }],
  })

  const reported = report({ runId: 'step' })
  const itsItem = item({ runId: 'step' })

  function phaseOf(
    inspection: Inspection,
    known: { runs?: ActionRun[]; reports?: Report[]; items?: Item[] },
    going: boolean,
  ) {
    const [branch] = branches(inspection, { runs: [], reports: [], items: [], ...known }, going)
    return { phase: branch!.phase, problem: branch!.problem }
  }

  it('a step that hasn’t started waits while the inspection goes', () => {
    expect(phaseOf(inspectionWith(null), {}, true)).toEqual({ phase: 'waiting', problem: null })
  })

  it('a step that never started is stopped once the inspection isn’t going', () => {
    expect(phaseOf(inspectionWith(null), {}, false)).toEqual({ phase: 'stopped', problem: null })
  })

  it('a step whose run is running works, going or not', () => {
    expect(phaseOf(inspectionWith('step'), { runs: [running('step')] }, true).phase).toBe('working')
    expect(phaseOf(inspectionWith('step'), { runs: [running('step')] }, false).phase).toBe('working')
  })

  it('a step whose run was cancelled is stopped', () => {
    const runs = [ended('step', { status: 'cancelled', at: AT })]

    expect(phaseOf(inspectionWith('step'), { runs, reports: [reported] }, false).phase).toBe('stopped')
  })

  it('a step whose run failed or was cut off failed, report or not', () => {
    const failed = ended('step', { status: 'failed', at: AT, exitCode: 1, error: null })
    const interrupted = ended('step', { status: 'interrupted', at: AT })
    const known = { reports: [reported], items: [itsItem] }

    expect(phaseOf(inspectionWith('step'), { ...known, runs: [failed] }, true)).toEqual({
      phase: 'failed',
      problem: 'failed',
    })
    expect(phaseOf(inspectionWith('step'), { ...known, runs: [interrupted] }, false).phase).toBe('failed')
  })

  it('a step whose run succeeded without a report failed, and its check never waits', () => {
    expect(phaseOf(inspectionWith('step'), { runs: [succeeded('step')] }, true)).toEqual({
      phase: 'failed',
      problem: 'ended without a report',
    })
  })

  it('a report without items is done, with nothing to check', () => {
    const known = { runs: [succeeded('step')], reports: [reported] }

    expect(phaseOf(inspectionWith('step'), known, true).phase).toBe('done')
  })

  it('a report with items is checked while the inspection goes, until its check has ended', () => {
    const known = { runs: [succeeded('step')], reports: [reported], items: [itsItem] }

    expect(phaseOf(inspectionWith('step'), known, true).phase).toBe('checking')
    expect(phaseOf(inspectionWith('step'), known, false).phase).toBe('done')
    expect(
      phaseOf(inspectionWith('step', 'check'), { ...known, runs: [...known.runs, running('check')] }, true).phase,
    ).toBe('checking')
    expect(
      phaseOf(inspectionWith('step', 'check'), { ...known, runs: [...known.runs, succeeded('check')] }, true).phase,
    ).toBe('done')
  })

  it('a report whose check failed or was cut off is failed, and keeps its items', () => {
    const known = { runs: [succeeded('step')], reports: [reported], items: [itsItem] }
    const failedCheck = ended('check', { status: 'failed', at: AT, exitCode: 1, error: null })
    const interruptedCheck = ended('check', { status: 'interrupted', at: AT })

    for (const check of [failedCheck, interruptedCheck]) {
      const [branch] = branches(
        inspectionWith('step', 'check'),
        { reports: [reported], items: [itsItem], runs: [succeeded('step'), check] },
        false,
      )

      expect(branch).toMatchObject({
        phase: 'failed',
        problem: 'check failed',
        items: [itsItem],
        problemRunId: 'check',
      })
      expect(branchStatus(branch!)).toBe('1, check failed')
    }
    expect(
      phaseOf(inspectionWith('step', 'check'), { ...known, runs: [...known.runs, running('check')] }, true).phase,
    ).toBe('checking')
  })

  it('a report whose check was cancelled is stopped, and keeps its items', () => {
    const cancelled = ended('check', { status: 'cancelled', at: AT })
    const [branch] = branches(
      inspectionWith('step', 'check'),
      { reports: [reported], items: [itsItem], runs: [succeeded('step'), cancelled] },
      false,
    )

    expect(branch).toMatchObject({
      phase: 'stopped',
      problem: 'check stopped',
      items: [itsItem],
      problemRunId: 'check',
    })
    expect(branchStatus(branch!)).toBe('1, check stopped')
  })

  it('a run that responded to items counts as reporting them', () => {
    const responded = item({ runId: 'other', responses: [{ ...codexAgrees, runId: 'step' }] })
    const known = { runs: [succeeded('step')], reports: [report({ runId: 'other' })], items: [responded] }

    expect(phaseOf(inspectionWith('step'), known, false).phase).toBe('done')
  })

  it('has the step’s name, run, report and only that report’s items', () => {
    const elsewhere = item({ key: 'i2', reportKey: 'r2' })
    const known = { runs: [succeeded('step')], reports: [reported, report({ key: 'r2' })], items: [itsItem, elsewhere] }

    expect(branches(inspectionWith('step'), known, false)).toEqual([
      {
        name: 'Behavior',
        phase: 'done',
        runId: 'step',
        report: reported,
        items: [itsItem],
        problem: null,
        problemRunId: 'step',
      },
    ])
  })
})

describe('inspectionLine and inspectionNotification', () => {
  const branch = (name: string, phase: BranchPhase, extra: Partial<Branch> = {}): Branch => ({
    name,
    phase,
    runId: `${name}-run`,
    report: null,
    items: [],
    problem: null,
    problemRunId: `${name}-run`,
    ...extra,
  })
  const itemsOf = (count: number, disagreeing = 0): Item[] =>
    Array.from({ length: count }, (_, n) =>
      item({
        key: `i${n + 1}`,
        responses: [n < disagreeing ? { ...codexAgrees, kind: 'disagree' } : codexAgrees],
      }),
    )

  describe('inspectionLine', () => {
    it('says each step’s phase', () => {
      const line = inspectionLine([
        branch('Behavior', 'checking', { items: itemsOf(9) }),
        branch('Problems', 'working'),
        branch('Tests', 'waiting'),
      ])

      expect(line).toBe('Behavior 9, checking · Problems working · Tests waiting')
    })

    it('counts what a step that’s done found, and says why one failed', () => {
      const line = inspectionLine([
        branch('Behavior', 'done', { items: itemsOf(9) }),
        branch('Problems', 'failed', { problem: 'ended without a report' }),
        branch('Tests', 'stopped'),
      ])

      expect(line).toBe('Behavior 9 · Problems ended without a report · Tests stopped')
    })

    it('ends with the disagreements, when there are any', () => {
      expect(
        inspectionLine([
          branch('Behavior', 'done', { items: itemsOf(9, 1) }),
          branch('Problems', 'failed', { problem: 'failed' }),
        ]),
      ).toBe('Behavior 9 · Problems failed · 1 disagreement')
      expect(
        inspectionLine([
          branch('Behavior', 'done', { items: itemsOf(9, 1) }),
          branch('Problems', 'done', { items: itemsOf(3, 1) }),
        ]),
      ).toBe('Behavior 9 · Problems 3 · 2 disagreements')
    })
  })

  describe('inspectionOpening', () => {
    const reported = report({ key: 'r2' })

    it('is the first report there is, not only the first step’s', () => {
      const all = [
        branch('Behavior', 'failed', { problem: 'failed' }),
        branch('Problems', 'done', { report: reported }),
      ]

      expect(inspectionOpening('o/r#1', all)).toEqual({
        kind: 'agent',
        prKey: 'o/r#1',
        entry: { kind: 'report', key: 'r2' },
      })
    })

    it('is the first step’s run without any report, and nothing without a run', () => {
      expect(inspectionOpening('o/r#1', [branch('Behavior', 'working')])).toEqual({
        kind: 'run',
        runId: 'Behavior-run',
      })
      expect(inspectionOpening('o/r#1', [branch('Behavior', 'waiting', { runId: null })])).toBeNull()
    })
  })

  describe('branchStatus', () => {
    it('is what follows the step’s name in the line', () => {
      expect(branchStatus(branch('Behavior', 'checking', { items: itemsOf(3) }))).toBe('3, checking')
      expect(branchStatus(branch('Behavior', 'failed', { problem: 'failed' }))).toBe('failed')
      expect(branchStatus(branch('Behavior', 'stopped'))).toBe('stopped')
    })
  })

  describe('inspectionNotification', () => {
    const fixLogin = { key: 'o/r#1', number: 1, title: 'Fix login' }
    const reported = report({ key: 'r1' })
    const done = [branch('Behavior', 'done', { report: reported, items: itemsOf(9) }), branch('Problems', 'done')]

    it('says how it went, and opens the first report', () => {
      expect(inspectionNotification(fixLogin, done, 'always')).toEqual({
        title: 'Inspection of #1',
        body: 'Fix login · Behavior 9 · Problems 0',
        target: { kind: 'agent', prKey: 'o/r#1', entry: { kind: 'report', key: 'r1' } },
      })
    })

    it('opens the first step’s run when it has no report', () => {
      const failed = [branch('Behavior', 'failed', { problem: 'failed' })]

      expect(inspectionNotification(fixLogin, failed, 'always')?.target).toEqual({ kind: 'run', runId: 'Behavior-run' })
    })

    it('under “only when they fail or need you”, only for a failed step or a disagreement', () => {
      const failed = [branch('Behavior', 'failed', { problem: 'failed' })]
      const disagreed = [branch('Behavior', 'done', { items: itemsOf(2, 1) })]

      expect(inspectionNotification(fixLogin, done, 'failures')).toBeNull()
      expect(inspectionNotification(fixLogin, failed, 'failures')?.body).toBe('Fix login · Behavior failed')
      expect(inspectionNotification(fixLogin, disagreed, 'failures')?.body).toBe(
        'Fix login · Behavior 2 · 1 disagreement',
      )
    })

    it('says nothing when Settings asks for quiet', () => {
      expect(inspectionNotification(fixLogin, done, 'never')).toBeNull()
    })
  })
})

describe('stripState', () => {
  const inspection: Inspection = { prKey: 'o/r#1', at: '2026-12-20T10:00:00Z', head: 'h1', steps: [] }

  it('is not run without an inspection', () => {
    expect(stripState(null, false, 'h1')).toBe('notRun')
  })

  it('is running while it goes, whatever was pushed', () => {
    expect(stripState(inspection, true, 'h1')).toBe('running')
    expect(stripState(inspection, true, 'h2')).toBe('running')
  })

  it('is done when the head is still the one it read', () => {
    expect(stripState(inspection, false, 'h1')).toBe('done')
  })

  it('says a push came in once the head isn’t the one it read', () => {
    expect(stripState(inspection, false, 'h2')).toBe('pushedSince')
  })
})

describe('endedEarly', () => {
  const branch = (phase: BranchPhase): Branch => ({
    name: 'Behavior',
    phase,
    runId: null,
    report: null,
    items: [],
    problem: null,
    problemRunId: null,
  })

  it('is true when a step was stopped or failed', () => {
    expect(endedEarly([branch('done'), branch('stopped')])).toBe(true)
    expect(endedEarly([branch('failed')])).toBe(true)
  })

  it('is false when every step finished', () => {
    expect(endedEarly([branch('done'), branch('done')])).toBe(false)
  })
})
