import { describe, expect, it } from 'vitest'
import { useAppDialogs } from '~/composables/useAppDialogs'

describe('confirm', () => {
  it('answers a question with no when another takes its place', async () => {
    const { confirm, confirmRequest } = useAppDialogs()

    const first = confirm({ title: 'Switch?', confirm: 'Switch' })
    const second = confirm({ title: 'Remove?', confirm: 'Remove' })
    expect(confirmRequest.value).toMatchObject({ title: 'Remove?' })
    confirmRequest.value!.answer(true)

    expect(await Promise.all([first, second])).toEqual([false, true])
    expect(confirmRequest.value).toBeNull()
  })
})
