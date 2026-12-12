import { describe, expect, it } from 'vitest'
import type { PullRequest } from '../domain/types'
import { followUpPrompt, questionPrompt, subjectText, type QuestionPromptInput } from './prompt'

const input: QuestionPromptInput = {
  pr: { number: 7, repo: 'o/r', title: 'Add plans' } as PullRequest,
  base: 'bbbbbbb',
  head: 'hhhhhhh',
  runDir: '/data/run 1',
  subject: 'plans.ts:12 (PR #7)',
  question: 'why the lock?',
  earlier: [],
  own: false,
  review: null,
}

describe('questionPrompt', () => {
  it('asks for markers right after the statement they back', () => {
    expect(questionPrompt(input)).toContain('right after the statement they back')
  })

  it('puts the fixed rules first, the question next, then the data, and Always last', () => {
    const prompt = questionPrompt(input)
    const headings = [
      '## What you can trust',
      '## Where you are',
      '## How to answer',
      '## Pointing at code',
      '## The question is about',
      '## The question',
      "## The PR's data",
      '## Always',
    ]
    const positions = headings.map(heading => prompt.indexOf(`\n${heading}`))

    expect(positions.every(position => position > 0)).toBe(true)
    expect([...positions].sort((a, b) => a - b)).toEqual(positions)
    expect(prompt.slice(prompt.indexOf('## Always'))).toMatch(
      /^## Always\n\nAnswer only with the answer tool[^]*say\.$/,
    )
  })

  it('fills in the PR, the commits, the subject and the question', () => {
    const prompt = questionPrompt(input)

    expect(prompt).toContain('pull request #7 in o/r, "Add plans"')
    expect(prompt).toContain('checked out at HEAD (hhhhhhh). BASE is the merge base (bbbbbbb)')
    expect(prompt).toContain('## The question is about\n\nplans.ts:12 (PR #7)')
    expect(prompt).toContain("## The question\n\nwhy the lock?\n\n## The PR's data, in /data/run 1\n")
  })

  it("in the viewer's own folder, the prompt says it's theirs and only to read", () => {
    const prompt = questionPrompt({ ...input, own: true })

    expect(prompt).toContain("the developer's own checkout")
    expect(prompt).toContain('HEAD here means hhhhhhh')
    expect(prompt).toContain("Don't change, commit or stash anything")
    expect(prompt).not.toContain("rvu's own worktree")
    expect(prompt).not.toContain('worktree')
  })

  it('puts earlier messages before the question, in order, when starting again', () => {
    const prompt = questionPrompt({
      ...input,
      earlier: [
        { question: 'q1', answer: 'a1' },
        { question: 'q2', answer: 'a2' },
      ],
    })

    const order = [
      '## The conversation so far',
      'asked:\nq1',
      'answered:\na1',
      'asked:\nq2',
      'answered:\na2',
      '## The question\n',
    ]
    const positions = order.map(part => prompt.indexOf(part))

    expect(positions.every(position => position > 0)).toBe(true)
    expect([...positions].sort((a, b) => a - b)).toEqual(positions)
    expect(questionPrompt(input)).not.toContain('The conversation so far')
  })

  it('tells what the last review found, after the rules on pointing at code', () => {
    const prompt = questionPrompt({
      ...input,
      review: {
        summary: 'Adds plans.',
        findings: [
          { key: 'f1', kind: 'Regression', section: 'to-check', title: 'A failure halfway saves a cut-off file' },
        ],
      },
    })

    expect(prompt).toContain(
      '## What the last review found\n\nAdds plans.\n\nIts findings, by key:\n- f1 (Regression, to check): A failure halfway saves a cut-off file',
    )
    expect(prompt.indexOf('## What the last review found')).toBeGreaterThan(prompt.indexOf('## Pointing at code'))
    expect(prompt.indexOf('## What the last review found')).toBeLessThan(prompt.indexOf('## The question is about'))
    expect(questionPrompt(input)).not.toContain('What the last review found')
  })

  it('leaves out the list of findings when the last review found none', () => {
    const prompt = questionPrompt({ ...input, review: { summary: 'Adds plans.', findings: [] } })

    expect(prompt).toContain('## What the last review found\n\nAdds plans.\n\n## The question is about')
    expect(prompt).not.toContain('Its findings')
  })

  it('has no variables or commands', () => {
    expect(questionPrompt(input)).not.toMatch(/\$RVU_/)
  })
})

describe('followUpPrompt', () => {
  const followUp = { question: 'why?', base: 'b2', head: 'h2', runDir: '/data/run 2' }

  it('is the question and a short reminder', () => {
    expect(followUpPrompt(followUp)).toMatch(/^The developer asks:\nwhy\?\n\n\(Same rules/)
  })

  it("names this run's head, base and data, which may have moved since the session began", () => {
    expect(followUpPrompt(followUp).split('\n').at(-1)).toBe(
      "HEAD is now h2 and BASE b2. This message's data is in /data/run 2.",
    )
  })
})

describe('subjectText', () => {
  const anchor = {
    path: 'a.ts',
    commit: 'h',
    place: { subject: 'lines', side: 'old', startSide: 'old', start: 2, end: 3 },
  } as const

  it('gives lines with their place, version and text', () => {
    expect(subjectText({ kind: 'lines', anchor }, { thread: null, lines: 'x\ny', finding: null, part: null })).toBe(
      'a.ts:2-3 at BASE\n\n```\nx\ny\n```',
    )
  })

  it('is the finding as text', () => {
    expect(
      subjectText({ kind: 'finding', findingKey: 'f1' }, { thread: null, lines: null, finding: 'TEXT', part: null }),
    ).toBe('TEXT')
  })

  it('is the part as text', () => {
    const subject = { kind: 'part', reviewId: 'r1', partId: 'p1', title: 'Moves the CSV helpers' } as const

    expect(subjectText(subject, { thread: null, lines: null, finding: null, part: 'TEXT' })).toBe('TEXT')
  })
})
