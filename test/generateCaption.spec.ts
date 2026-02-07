import { generateCaption } from '../src/imageProcessing'

const OLLAMA_BASE = 'http://localhost:11434'

// Small 1x1 red PNG for testing
const TEST_IMAGE = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==',
  'base64'
)

describe('generateCaption', () => {
  const originalFetch = globalThis.fetch

  afterEach(() => {
    globalThis.fetch = originalFetch
  })

  it('throws when ollama is unavailable', async () => {
    globalThis.fetch = jest.fn().mockRejectedValue(new Error('ECONNREFUSED'))
    await expect(generateCaption(TEST_IMAGE)).rejects.toThrow('ollama is unavailable')
  })

  it('throws when health check returns non-ok', async () => {
    globalThis.fetch = jest.fn().mockResolvedValue({ ok: false, status: 500 })
    await expect(generateCaption(TEST_IMAGE)).rejects.toThrow('ollama is unavailable')
  })

  it('returns trimmed caption on success', async () => {
    globalThis.fetch = jest.fn().mockImplementation((url: string) => {
      if (url === `${OLLAMA_BASE}/api/tags`) {
        return Promise.resolve({ ok: true })
      }
      if (url === `${OLLAMA_BASE}/api/generate`) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ response: '  A red pixel image.  ' }),
        })
      }
      return Promise.reject(new Error('unexpected url'))
    })

    const result = await generateCaption(TEST_IMAGE)
    expect(result).toBe('A red pixel image.')
  })

  it('sends correct payload to ollama', async () => {
    const mockFetch = jest.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url === `${OLLAMA_BASE}/api/tags`) {
        return Promise.resolve({ ok: true })
      }
      if (url === `${OLLAMA_BASE}/api/generate`) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ response: 'caption' }),
        })
      }
      return Promise.reject(new Error('unexpected url'))
    })
    globalThis.fetch = mockFetch

    await generateCaption(TEST_IMAGE, 'custom-model')

    // Verify the generate call
    const generateCall = mockFetch.mock.calls.find(
      (c: [string, ...unknown[]]) => c[0] === `${OLLAMA_BASE}/api/generate`
    )
    expect(generateCall).toBeDefined()
    const body = JSON.parse(generateCall![1].body as string)
    expect(body.model).toBe('custom-model')
    expect(body.prompt).toContain('Under 100 words')
    expect(body.images).toHaveLength(1)
    expect(body.images[0]).toBe(TEST_IMAGE.toString('base64'))
    expect(body.stream).toBe(false)
  })

  it('returns empty string when generate endpoint fails', async () => {
    globalThis.fetch = jest.fn().mockImplementation((url: string) => {
      if (url === `${OLLAMA_BASE}/api/tags`) {
        return Promise.resolve({ ok: true })
      }
      return Promise.resolve({ ok: false, status: 500 })
    })

    const result = await generateCaption(TEST_IMAGE)
    expect(result).toBe('')
  })

  it('returns empty string when response field is missing', async () => {
    globalThis.fetch = jest.fn().mockImplementation((url: string) => {
      if (url === `${OLLAMA_BASE}/api/tags`) {
        return Promise.resolve({ ok: true })
      }
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({}),
      })
    })

    const result = await generateCaption(TEST_IMAGE)
    expect(result).toBe('')
  })

  it('uses default model qwen3-vl:4b', async () => {
    const mockFetch = jest.fn().mockImplementation((url: string) => {
      if (url === `${OLLAMA_BASE}/api/tags`) {
        return Promise.resolve({ ok: true })
      }
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ response: 'test' }),
      })
    })
    globalThis.fetch = mockFetch

    await generateCaption(TEST_IMAGE)

    const generateCall = mockFetch.mock.calls.find(
      (c: [string, ...unknown[]]) => c[0] === `${OLLAMA_BASE}/api/generate`
    )
    const body = JSON.parse(generateCall![1].body as string)
    expect(body.model).toBe('qwen3-vl:4b')
  })
})
