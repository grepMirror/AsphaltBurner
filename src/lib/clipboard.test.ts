import { afterEach, describe, expect, it, vi } from 'vitest'
import { copyText } from './clipboard'

afterEach(() => {
  vi.unstubAllGlobals()
})

function fakeDocument(copied: boolean) {
  const area = { value: '', style: { cssText: '' }, setAttribute: vi.fn(), select: vi.fn(), setSelectionRange: vi.fn(), remove: vi.fn() }
  const doc = {
    body: { appendChild: vi.fn() },
    createElement: vi.fn(() => area),
    getSelection: () => null,
    execCommand: vi.fn(() => copied),
  }
  return { doc, area }
}

describe('copyText', () => {
  it('uses the Clipboard API in a secure context', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('window', { isSecureContext: true })
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    await expect(copyText('hello')).resolves.toBe(true)
    expect(writeText).toHaveBeenCalledWith('hello')
  })

  it('falls back to a hidden textarea over plain http', async () => {
    const { doc, area } = fakeDocument(true)
    vi.stubGlobal('window', { isSecureContext: false })
    vi.stubGlobal('navigator', {})
    vi.stubGlobal('document', doc)
    await expect(copyText('lap 1')).resolves.toBe(true)
    expect(area.value).toBe('lap 1')
    expect(doc.execCommand).toHaveBeenCalledWith('copy')
    expect(area.remove).toHaveBeenCalled()
  })

  it('falls back when the Clipboard API refuses, and reports a failed copy', async () => {
    const { doc } = fakeDocument(false)
    vi.stubGlobal('window', { isSecureContext: true })
    vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) } })
    vi.stubGlobal('document', doc)
    await expect(copyText('x')).resolves.toBe(false)
    expect(doc.execCommand).toHaveBeenCalledWith('copy')
  })
})
