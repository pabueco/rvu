import { beforeEach, describe, expect, it, vi } from 'vitest'
import { item, report } from '@core/testing/builders'
import type { Item, Report } from '@core/agents/reports'

const stored = vi.hoisted(() => ({
  reports: [] as Report[],
  items: [] as Item[],
  usedKeys: [] as { prKey: string; key: string }[],
  failing: false,
  loaded: Promise.resolve(),
}))

vi.mock('./workspace/services', () => {
  const write = async (record: () => void) => {
    if (stored.failing) throw new Error('disk full')
    record()
  }
  const store = {
    listReports: async () => stored.reports,
    listItems: async () => stored.items,
    listUsedKeys: async () => stored.usedKeys,
    saveReport: (saved: Report) => write(() => stored.reports.push(saved)),
    saveItem: (saved: Item) => write(() => stored.items.push(saved)),
    deleteReport: () => write(() => {}),
  }
  const whenReady = (load: () => Promise<void>) => {
    stored.loaded = load()
  }
  return { services: () => ({ store }), whenReady }
})

vi.mock('./useWorkspace', async () => {
  const { ref } = await import('vue')
  return { useWorkspace: () => ({ repos: ref(['o/r']) }) }
})

const codeAt = vi.hoisted(() => vi.fn())
vi.mock('./workspace/history', () => ({ codeAt }))

const PR = 'o/r#1'

/** The app started on what's stored. */
async function start() {
  vi.resetModules()
  const reports = (await import('./useReports')).useReports()
  await stored.loaded
  return reports
}

describe('useReports', () => {
  beforeEach(() => {
    Object.assign(stored, { reports: [], items: [], usedKeys: [], failing: false })
    codeAt.mockReset()
  })

  it('takes a key before the item is stored, so items reported together get their own', async () => {
    const { itemsOf, nextKeyOn, saveItem } = await start()

    await Promise.all([saveItem(item({ key: nextKeyOn(PR, 'i') })), saveItem(item({ key: nextKeyOn(PR, 'i') }))])

    expect(itemsOf(PR).map(({ key }) => key)).toEqual(['i1', 'i2'])
    expect(nextKeyOn('o/r#2', 'i')).toBe('i1')
  })

  it('never gives out the keys of a deleted report again, also after a restart', async () => {
    Object.assign(stored, { reports: [report({ key: 'r2' })], usedKeys: [{ prKey: PR, key: 'r3' }] })
    const { items, nextKeyOn, remove, reports, reportOf, saveItem } = await start()
    await saveItem(item({ key: 'i4', reportKey: 'r2' }))
    expect(nextKeyOn(PR, 'r')).toBe('r4')

    await remove(reportOf(PR, 'r2')!)

    expect(reports.value).toEqual([])
    expect(items.value).toEqual([])
    expect(nextKeyOn(PR, 'r')).toBe('r4')
    expect(nextKeyOn(PR, 'i')).toBe('i5')
  })

  it('deletes a report with its items, and leaves those of other reports and PRs', async () => {
    const otherReport = report({ key: 'r2' })
    const otherPr = report({ prKey: 'o/r#2' })
    const itemOfOtherReport = item({ key: 'i2', reportKey: 'r2' })
    const itemOfOtherPr = item({ prKey: 'o/r#2' })
    stored.reports = [report(), otherReport, otherPr]
    stored.items = [item(), itemOfOtherReport, itemOfOtherPr]
    const { items, remove, reports } = await start()

    await remove(report())

    expect(reports.value).toEqual([otherReport, otherPr])
    expect(items.value).toEqual([itemOfOtherReport, itemOfOtherPr])
  })

  it('says when an item could not be stored, keeps it, and stores all of it with the next save', async () => {
    const { answer, itemOf, saveItem } = await start()
    stored.failing = true

    await expect(saveItem(item())).rejects.toThrow('disk full')
    expect(itemOf(PR, 'i1')).toEqual(item())

    stored.failing = false
    await answer(item(), 'agree')
    expect(stored.items).toEqual([itemOf(PR, 'i1')])
    expect(stored.items[0]).toMatchObject({ title: item().title, answer: { kind: 'agree' } })
  })

  it('answers the item as it is now, not as it was when it was drawn', async () => {
    const { answer, itemOf, needsYouCount, saveItem } = await start()
    const drawn = item()
    await saveItem(drawn)
    await saveItem({ ...drawn, title: 'Changed since' })
    expect(needsYouCount(PR)).toBe(1)

    await answer(drawn, 'dismiss')

    expect(itemOf(PR, 'i1')).toMatchObject({ title: 'Changed since', answer: { kind: 'dismiss' } })
    expect(needsYouCount(PR)).toBe(0)
  })

  it("reads an item's code at the commits its agent read", async () => {
    codeAt.mockResolvedValue({ kind: 'diff', hunk: '@@ -20 +20 @@\n+now' })
    const { textForAgent } = await start()
    const reported = item()

    expect(await textForAgent(reported, { repo: 'o/r', number: 1 })).toContain('+now')
    expect(codeAt).toHaveBeenCalledWith('o/r', reported.code, reported.references[0])

    codeAt.mockClear()
    expect(await textForAgent(item({ code: null }), { repo: 'o/r', number: 1 })).toContain('`server/export.ts:20`')
    expect(codeAt).not.toHaveBeenCalled()
  })
})
