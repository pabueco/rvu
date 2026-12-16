import { describe, expect, it } from 'vitest'
import {
  DEFAULT_FOLDER_VIEWS,
  FOLDERS,
  folderById,
  folderEmptyMessage,
  isFilterable,
  isFolderId,
  isThreadFolder,
} from './folders'

describe('FOLDERS', () => {
  it('has each id once', () => {
    const ids = FOLDERS.map(folder => folder.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('gives every folder a default view', () => {
    expect(DEFAULT_FOLDER_VIEWS).toEqual({
      inbox: 'flat',
      waiting: 'flat',
      drafts: 'grouped',
      documents: 'flat',
      actions: 'flat',
    })
  })
})

describe('isFolderId', () => {
  it('knows the folders, and nothing else', () => {
    expect(isFolderId('inbox')).toBe(true)
    expect(isFolderId('trash')).toBe(false)
  })
})

describe('isFilterable', () => {
  it('filters the long lists, not drafts', () => {
    expect(isFilterable('inbox')).toBe(true)
    expect(isFilterable('waiting')).toBe(true)
    expect(isFilterable('actions')).toBe(true)
    expect(isFilterable('drafts')).toBe(false)
    expect(isFilterable('documents')).toBe(false)
  })
})

describe('isThreadFolder', () => {
  it('is true for the folders that list threads', () => {
    expect(isThreadFolder('inbox')).toBe(true)
    expect(isThreadFolder('waiting')).toBe(true)
    expect(isThreadFolder('drafts')).toBe(false)
    expect(isThreadFolder('actions')).toBe(false)
    expect(isThreadFolder('documents')).toBe(false)
  })
})

describe('folderById', () => {
  it('finds a folder', () => {
    expect(folderById('drafts').label).toBe('Drafts')
  })
})

describe('folderEmptyMessage', () => {
  it('keeps the plain wording for All', () => {
    expect(folderEmptyMessage('inbox', 'all')).toBe('Nothing needs you right now.')
    expect(folderEmptyMessage('waiting', 'all')).toBe('You aren’t waiting on anyone.')
  })

  it("says it's only about this tab otherwise", () => {
    expect(folderEmptyMessage('inbox', 'mine')).toContain('your PRs')
    expect(folderEmptyMessage('waiting', 'reviewing')).toContain('reviewing')
  })
})
