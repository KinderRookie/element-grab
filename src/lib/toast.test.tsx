// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TOAST_DEFAULT_DURATION_MS, Toaster, toast } from './toast'

beforeEach(() => {
  vi.useFakeTimers()
  render(<Toaster />)
})

afterEach(() => {
  act(() => toast.dismiss())
  cleanup()
  vi.useRealTimers()
})

describe('toast stand-in', () => {
  it('shows each variant with its description and auto-closes after the default duration', () => {
    const onAutoClose = vi.fn()
    const onDismiss = vi.fn()
    act(() => {
      toast('Plain')
      toast.message('Message')
      toast.info('Info')
      toast.error('Error')
      toast.success('Saved', { description: 'All good', onAutoClose, onDismiss })
    })
    for (const text of ['Plain', 'Message', 'Info', 'Error', 'Saved', 'All good']) {
      expect(screen.getByText(text)).toBeTruthy()
    }

    act(() => vi.advanceTimersByTime(TOAST_DEFAULT_DURATION_MS))

    expect(screen.queryByText('Saved')).toBeNull()
    expect(onAutoClose).toHaveBeenCalledTimes(1)
    expect(onDismiss).not.toHaveBeenCalled()
  })

  it('returns ids, and an existing id is replaced in place with a fresh timer', () => {
    let first: string | number = ''
    act(() => {
      first = toast('First', { duration: 1000 })
    })
    expect(typeof first).toBe('number')

    act(() => vi.advanceTimersByTime(900))
    let second: string | number = ''
    act(() => {
      second = toast.success('Second', { id: first, duration: 1000 })
    })
    expect(second).toBe(first)
    expect(screen.queryByText('First')).toBeNull()
    expect(screen.getAllByRole('status')).toHaveLength(1)

    act(() => vi.advanceTimersByTime(900))
    expect(screen.getByText('Second')).toBeTruthy()
    act(() => vi.advanceTimersByTime(100))
    expect(screen.queryByText('Second')).toBeNull()
  })

  it('runs the action and closes the toast without calling onDismiss', () => {
    const onClick = vi.fn()
    const onDismiss = vi.fn()
    const onAutoClose = vi.fn()
    act(() => {
      toast('Drawing discarded', {
        duration: 5000,
        action: { label: 'Undo', onClick },
        onDismiss,
        onAutoClose
      })
    })

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))

    expect(onClick).toHaveBeenCalledTimes(1)
    expect(onDismiss).not.toHaveBeenCalled()
    expect(screen.queryByText('Drawing discarded')).toBeNull()
    act(() => vi.advanceTimersByTime(5000))
    expect(onAutoClose).not.toHaveBeenCalled()
  })

  it('dismisses one toast by id, or all of them, calling onDismiss', () => {
    const onDismissA = vi.fn()
    const onDismissB = vi.fn()
    let a: string | number = ''
    act(() => {
      a = toast('A', { id: 'a', onDismiss: onDismissA })
      toast('B', { onDismiss: onDismissB })
    })
    expect(a).toBe('a')

    act(() => toast.dismiss('a'))
    expect(screen.queryByText('A')).toBeNull()
    expect(screen.getByText('B')).toBeTruthy()
    expect(onDismissA).toHaveBeenCalledTimes(1)

    act(() => toast.dismiss())
    expect(screen.queryByText('B')).toBeNull()
    expect(onDismissB).toHaveBeenCalledTimes(1)
  })
})
