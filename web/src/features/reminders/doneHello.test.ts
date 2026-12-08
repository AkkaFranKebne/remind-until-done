import { act, renderHook } from '@testing-library/react'
import { HELLO_MS, sayDoneHello, useDoneHello } from './doneHello'

const ID = 'r-1'

beforeEach(() => jest.useFakeTimers())
afterEach(() => {
  // Whatever a test left behind: a list that opens takes the flag, so the next test starts clean.
  renderHook(() => useDoneHello({ active: false, ready: false })).unmount()
  jest.useRealTimers()
})

test('no hello unless the reminder page asked for one', () => {
  const { result } = renderHook(() => useDoneHello({ active: true, ready: true }))
  expect(result.current).toBeNull()
})

test('the list takes the hello once: a second list gets none', () => {
  sayDoneHello(ID)
  const first = renderHook(() => useDoneHello({ active: true, ready: false }))
  expect(first.result.current).toBe(ID)

  // Back to the list later, a reload, another visit: the flag is gone.
  const second = renderHook(() => useDoneHello({ active: true, ready: false }))
  expect(second.result.current).toBeNull()
})

test('it waits for the rows, then ends HELLO_MS after they show', () => {
  sayDoneHello(ID)
  const { result, rerender } = renderHook((props) => useDoneHello(props), {
    initialProps: { active: true, ready: false },
  })

  // The done list still loading: the hello waits, however long that takes.
  act(() => {
    jest.advanceTimersByTime(HELLO_MS * 3)
  })
  expect(result.current).toBe(ID)

  rerender({ active: true, ready: true })
  act(() => {
    jest.advanceTimersByTime(HELLO_MS - 1)
  })
  expect(result.current).toBe(ID)
  act(() => {
    jest.advanceTimersByTime(1)
  })
  expect(result.current).toBeNull()
})

test('another tile picked: no hello at once, and none when Done is picked again', () => {
  sayDoneHello(ID)
  const { result, rerender } = renderHook((props) => useDoneHello(props), {
    initialProps: { active: true, ready: false },
  })

  rerender({ active: false, ready: false })
  expect(result.current).toBeNull()
  act(() => {
    jest.runOnlyPendingTimers()
  })

  rerender({ active: true, ready: true })
  expect(result.current).toBeNull()
})
