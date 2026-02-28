import { existsSync, readFileSync } from 'node:fs'
import { readFile, readdir, writeFile } from 'node:fs/promises'
import { extname, join, parse as parsePath } from 'node:path'
import sharp from 'sharp'
import logger from '../logger'

type OptimizeForLlmInput = {
  outDir: string
  markdownFiles: string[]
}

type VisionProvider = 'ollama' | 'gemini'

type VlmResult = {
  caption: string
  svgCandidate: boolean
  svgReason: string
  semanticSvg: string | null
}

// --- .env loading (minimal, no dependency) ---

function loadDotEnvFromCwd(): void {
  if (process.env.EPUB2MD_NO_DOTENV === '1') return

  // Only load if present; never override existing env
  const envPath = join(process.cwd(), '.env')
  if (!existsSync(envPath)) return

  const raw = readFileSync(envPath, 'utf8')
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq === -1) continue
    const key = trimmed.slice(0, eq).trim()
    let value = trimmed.slice(eq + 1).trim()
    if (!key) continue
    if (value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1)
    if (value.startsWith("'") && value.endsWith("'")) value = value.slice(1, -1)
    if (process.env[key] === undefined) process.env[key] = value
  }
}

// --- Helpers ---

function escapeRegExp(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function normalizeAltText(input: string): string {
  return input
    .replace(/[\r\n]+/g, ' ')
    .replace(/[\[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function extractContextSnippet(markdown: string, matchIndex: number, windowChars: number): string {
  const start = Math.max(0, matchIndex - windowChars)
  const end = Math.min(markdown.length, matchIndex + windowChars)
  const snippet = markdown.slice(start, end)
  return snippet
    .replace(/!\[[^\]]*\]\([^)]+\)/g, ' ') // strip image syntax
    .replace(/\s+/g, ' ')
    .trim()
}

function isLikelySemanticSvg(svg: string, maxBytes: number): boolean {
  if (!svg.trim().startsWith('<svg')) return false
  if (Buffer.byteLength(svg, 'utf8') > maxBytes) return false
  if (/<image\b/i.test(svg)) return false
  if (/href\s*=\s*["']data:image\//i.test(svg)) return false

  const pathCount = (svg.match(/<path\b/gi) || []).length
  if (pathCount > 10) return false

  const hasTextOrShapes = /<(text|rect|circle|line|polyline|polygon)\b/i.test(svg)
  if (!hasTextOrShapes) return false

  return true
}

// --- VLM clients ---

async function callOllama(input: {
  host: string
  model: string
  prompt: string
  imageBase64: string
}): Promise<string> {
  const res = await fetch(new URL('/api/generate', input.host), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      model: input.model,
      prompt: input.prompt,
      images: [input.imageBase64],
      stream: false,
    }),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`Ollama error ${res.status}: ${text || res.statusText}`)
  }
  const data = (await res.json()) as { response?: string }
  return (data.response ?? '').trim()
}

async function callGemini(input: {
  apiKey: string
  model: string
  prompt: string
  imageBase64: string
  mimeType: string
}): Promise<string> {
  const url = new URL(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(input.model)}:generateContent`,
  )
  url.searchParams.set('key', input.apiKey)

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      contents: [
        {
          role: 'user',
          parts: [
            { text: input.prompt },
            { inlineData: { mimeType: input.mimeType, data: input.imageBase64 } },
          ],
        },
      ],
    }),
  })

  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`Gemini error ${res.status}: ${text || res.statusText}`)
  }

  const data = (await res.json()) as any
  const text = data?.candidates?.[0]?.content?.parts?.map((p: any) => p.text).filter(Boolean).join('\n')
  return String(text ?? '').trim()
}

function buildVlmPrompt(input: { context: string; fileName: string }): string {
  return [
    'Return STRICT JSON (no markdown) with keys:',
    '{ "caption": string, "svgCandidate": boolean, "svgReason": string, "semanticSvg": string|null }',
    '',
    'Caption rules:',
    '- 10-30 words, concrete, helpful to a text-only LLM.',
    '- Use the provided context only to disambiguate, and do NOT repeat it.',
    '- Prefer describing visible text/labels if present.',
    '',
    'SVG rules (only if svgCandidate=true):',
    '- semanticSvg must be a COMPLETE <svg>...</svg>.',
    '- Use <text> for text (not vectorized outlines).',
    '- Prefer <rect>/<circle>/<line>/<polyline>/<polygon>; avoid <path> except minimal.',
    '- No embedded raster images, no data URLs.',
    '',
    `file: ${input.fileName}`,
    input.context ? `context: ${input.context}` : 'context: (none)',
  ].join('\n')
}

function tryParseVlmJson(text: string): VlmResult | null {
  const trimmed = text.trim()
  const start = trimmed.indexOf('{')
  const end = trimmed.lastIndexOf('}')
  if (start === -1 || end === -1 || end <= start) return null

  const candidate = trimmed.slice(start, end + 1)
  try {
    const obj = JSON.parse(candidate) as Partial<VlmResult>
    if (typeof obj.caption !== 'string') return null
    return {
      caption: obj.caption,
      svgCandidate: obj.svgCandidate === true,
      svgReason: typeof obj.svgReason === 'string' ? obj.svgReason : '',
      semanticSvg: typeof obj.semanticSvg === 'string' ? obj.semanticSvg : null,
    }
  } catch {
    return null
  }
}

async function analyzeWithVlm(input: {
  provider: VisionProvider
  model: string
  prompt: string
  imageBuffer: Buffer
  mimeType: string
}): Promise<VlmResult> {
  const imageBase64 = input.imageBuffer.toString('base64')
  const raw =
    input.provider === 'gemini'
      ? await callGemini({
          apiKey: process.env.GEMINI_API_KEY ?? '',
          model: input.model,
          prompt: input.prompt,
          imageBase64,
          mimeType: input.mimeType,
        })
      : await callOllama({
          host: process.env.OLLAMA_HOST || 'http://localhost:11434',
          model: input.model,
          prompt: input.prompt,
          imageBase64,
        })

  const parsed = tryParseVlmJson(raw)
  if (!parsed) {
    throw new Error(`VLM did not return valid JSON`)
  }
  return parsed
}

// --- Main ---

export async function optimizeForLlm(input: OptimizeForLlmInput): Promise<void> {
  loadDotEnvFromCwd()

  const maxDimension = Number(process.env.VISION_MAX_DIMENSION) || 1024
  const jpegQuality = Number(process.env.VISION_JPEG_QUALITY) || 85
  const contextChars = Number(process.env.VISION_CAPTION_CONTEXT_CHARS) || 400
  const svgMaxBytes = Number(process.env.VISION_SVG_MAX_BYTES) || 5000

  const provider = (process.env.VISION_PROVIDER as VisionProvider | undefined) || 'ollama'
  const model = process.env.VISION_MODEL
  const vlmEnabled =
    Boolean(model) &&
    (provider === 'ollama' || (provider === 'gemini' && Boolean(process.env.GEMINI_API_KEY)))

  const imagesDir = join(input.outDir, 'images')
  let imageFiles: string[] = []
  try {
    imageFiles = await readdir(imagesDir)
  } catch {
    logger.warn(`No images directory found at ${imagesDir}`)
    return
  }

  const rasterFiles = imageFiles.filter((f) =>
    ['.jpg', '.jpeg', '.png', '.gif', '.webp'].includes(extname(f).toLowerCase()),
  )
  if (rasterFiles.length === 0) return

  logger.info(`--optimize-for-llm: optimizing ${rasterFiles.length} images (max ${maxDimension}px)`)

  const mapping = new Map<string, { optimizedJpg: string; optimizedSvg: string }>()

  await Promise.all(
    rasterFiles.map(async (fileName) => {
      const srcPath = join(imagesDir, fileName)
      const { name } = parsePath(fileName)
      const optimizedJpg = `${name}.llm.jpg`
      const dstPath = join(imagesDir, optimizedJpg)

      const inputBuffer = await readFile(srcPath)
      const outputBuffer = await sharp(inputBuffer)
        .flatten({ background: '#ffffff' })
        .resize({
          width: maxDimension,
          height: maxDimension,
          fit: 'inside',
          withoutEnlargement: true,
        })
        .jpeg({ quality: jpegQuality })
        .toBuffer()

      await writeFile(dstPath, outputBuffer)
      mapping.set(fileName, { optimizedJpg, optimizedSvg: `${name}.llm.svg` })
    }),
  )

  // Update markdown links to point to optimized JPGs
  const updatedMarkdown = new Map<string, string>()
  for (const mdPath of input.markdownFiles) {
    const original = await readFile(mdPath, 'utf8')
    let next = original
    for (const [origFile, { optimizedJpg }] of mapping.entries()) {
      next = next.replace(
        new RegExp(escapeRegExp(`./images/${origFile}`), 'g'),
        `./images/${optimizedJpg}`,
      )
      next = next.replace(
        new RegExp(escapeRegExp(`images/${origFile}`), 'g'),
        `./images/${optimizedJpg}`,
      )
    }
    if (next !== original) updatedMarkdown.set(mdPath, next)
  }

  for (const [mdPath, content] of updatedMarkdown.entries()) {
    await writeFile(mdPath, content, 'utf8')
  }

  if (!vlmEnabled) return

  // Caption + optional semantic SVG conversion (only for images referenced in markdown)
  for (const [origFile, { optimizedJpg, optimizedSvg }] of mapping.entries()) {
    const jpgPath = join(imagesDir, optimizedJpg)
    const jpgRel = `./images/${optimizedJpg}`

    const snippets: string[] = []
    let foundInMarkdown = false
    for (const mdPath of input.markdownFiles) {
      const content = updatedMarkdown.get(mdPath) ?? (await readFile(mdPath, 'utf8'))
      let idx = content.indexOf(jpgRel)
      while (idx !== -1 && snippets.length < 3) {
        foundInMarkdown = true
        snippets.push(extractContextSnippet(content, idx, contextChars))
        idx = content.indexOf(jpgRel, idx + jpgRel.length)
      }
    }

    if (!foundInMarkdown) continue

    const prompt = buildVlmPrompt({
      fileName: optimizedJpg,
      context: snippets.filter(Boolean).join(' | '),
    })

    let vlm: VlmResult
    try {
      const imageBuffer = await readFile(jpgPath)
      vlm = await analyzeWithVlm({
        provider,
        model: model as string,
        prompt,
        imageBuffer,
        mimeType: 'image/jpeg',
      })
    } catch (error) {
      logger.warn(`VLM skipped for ${origFile}: ${error instanceof Error ? error.message : String(error)}`)
      continue
    }

    const caption = normalizeAltText(vlm.caption)
    if (!caption) continue

    // If semantic SVG is valid and small, write it and update markdown to reference it instead of JPG.
    let finalRel = jpgRel
    if (vlm.svgCandidate && typeof vlm.semanticSvg === 'string' && isLikelySemanticSvg(vlm.semanticSvg, svgMaxBytes)) {
      const svgPath = join(imagesDir, optimizedSvg)
      await writeFile(svgPath, vlm.semanticSvg, 'utf8')
      finalRel = `./images/${optimizedSvg}`

      for (const mdPath of input.markdownFiles) {
        const content = await readFile(mdPath, 'utf8')
        const next = content.replace(new RegExp(escapeRegExp(jpgRel), 'g'), finalRel)
        if (next !== content) await writeFile(mdPath, next, 'utf8')
      }
    }

    // Update alt text for occurrences of the final image path
    const altSafe = normalizeAltText(caption)
    for (const mdPath of input.markdownFiles) {
      const content = await readFile(mdPath, 'utf8')
      const pattern = new RegExp(
        `!\\[[^\\]]*\\]\\(\\s*${escapeRegExp(finalRel)}(?:\\s+\\"[^\\"]*\\")?\\s*\\)`,
        'g',
      )
      const next = content.replace(pattern, `![${altSafe}](${finalRel})`)
      if (next !== content) await writeFile(mdPath, next, 'utf8')
    }
  }
}
