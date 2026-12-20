import { describe, expect, it } from 'vitest'
import type { AgentResponse, Item, Report } from '../agents/reports'
import { commandAction, item, newRun, pr, promptAction, report } from '../testing/builders'
import { branches, inspectionActions, newInspection, withInspectionDefaults, type Inspection } from './inspection'
import { startRun, type ActionRun, type RunEnd } from './run'

const background = (id: string, name: string) => promptAction({ id, name, mode: 'background', takesItems: false })

const behavior = background('behavior', 'Behavior')
const problems = background('problems', 'Problems')
const check = background('check', 'Check')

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
  const response: AgentResponse = {
    agent: { id: 'codex', name: 'Codex' },
    kind: 'agree',
    note: '',
    references: [],
    code: null,
    runId: 'check',
    at: AT,
  }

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

  it('a run that responded to items counts as reporting them', () => {
    const responded = item({ runId: 'other', responses: [{ ...response, runId: 'step' }] })
    const known = { runs: [succeeded('step')], reports: [report({ runId: 'other' })], items: [responded] }

    expect(phaseOf(inspectionWith('step'), known, false).phase).toBe('done')
  })

  it('has the step’s name, run, report and only that report’s items', () => {
    const elsewhere = item({ key: 'i2', reportKey: 'r2' })
    const known = { runs: [succeeded('step')], reports: [reported, report({ key: 'r2' })], items: [itsItem, elsewhere] }

    expect(branches(inspectionWith('step'), known, false)).toEqual([
      { name: 'Behavior', phase: 'done', runId: 'step', report: reported, items: [itsItem], problem: null },
    ])
  })
})
