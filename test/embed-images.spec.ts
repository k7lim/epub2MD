import { execSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

function safeExecSync(command: string, options?: { timeout?: number }): string {
  try {
    return execSync(command, options).toString();
  } catch (error) {
    return `Error: ${error instanceof Error ? error.message : String(error)}`;
  }
}

const cli = './lib/bin/cli.cjs'

describe('Embed Images Tests', () => {

  it('embeds images as base64 data URIs', async () => {
    const epubPath = './fixtures/wells.epub'
    const outputDir = './fixtures/wells'

    try {
      if (fs.existsSync(outputDir)) {
        fs.rmSync(outputDir, { recursive: true, force: true })
      }

      const res = safeExecSync(`node ${cli} ${epubPath} --embed-images`)
      expect(res).toMatch('Conversion successful!')

      // Verify NO images directory created
      expect(fs.existsSync(path.join(outputDir, 'images'))).toBe(false)

      // Verify markdown contains data URIs (check all md files)
      const mdFiles = fs.readdirSync(outputDir).filter(f => f.endsWith('.md'))
      expect(mdFiles.length).toBeGreaterThan(0)

      // Find first file with an image
      let foundImageDataUri = false
      for (const mdFile of mdFiles) {
        const content = fs.readFileSync(path.join(outputDir, mdFile), 'utf8')
        if (content.includes('data:image/')) {
          foundImageDataUri = true
          expect(content).toMatch(/!\[.*\]\(data:image\/[a-z+]+;base64,/)
          expect(content).not.toMatch(/!\[.*\]\(\.\/images\/.*\)/)
          break
        }
      }
      expect(foundImageDataUri).toBe(true)

    } finally {
      try {
        if (fs.existsSync(outputDir)) {
          fs.rmSync(outputDir, { recursive: true, force: true })
        }
      } catch (e) {
        // Ignore cleanup errors
      }
    }
  })

  it('embeds images with merge option', async () => {
    const epubPath = './fixtures/wells.epub'
    const outputDir = './fixtures/wells'
    const mergedFile = path.join(outputDir, 'wells-merged.md')

    try {
      if (fs.existsSync(outputDir)) {
        fs.rmSync(outputDir, { recursive: true, force: true })
      }

      const res = safeExecSync(`node ${cli} ${epubPath} --embed-images --merge`)
      expect(res).toMatch('Merging successful!')

      // Verify merged file exists
      expect(fs.existsSync(mergedFile)).toBe(true)

      // Verify NO images directory
      expect(fs.existsSync(path.join(outputDir, 'images'))).toBe(false)

      // Verify merged content has embedded images (if epub has any)
      const content = fs.readFileSync(mergedFile, 'utf8')
      if (content.includes('data:image/')) {
        expect(content).toMatch(/!\[.*\]\(data:image\/[a-z+]+;base64,/)
        // Should not have local image references when embedded
        expect(content).not.toMatch(/!\[.*\]\(\.\/images\/[^\)]+\)/)
      }

    } finally {
      try {
        if (fs.existsSync(outputDir)) {
          fs.rmSync(outputDir, { recursive: true, force: true })
        }
      } catch (e) {
        // Ignore cleanup errors
      }
    }
  })

  it('keeps remote URLs as-is (cannot embed)', async () => {
    const epubPath = './fixtures/online-imgs.epub'
    const outputDir = './fixtures/online-imgs'

    try {
      if (fs.existsSync(outputDir)) {
        fs.rmSync(outputDir, { recursive: true, force: true })
      }

      const res = safeExecSync(`node ${cli} ${epubPath} --embed-images`)
      expect(res).toMatch('Conversion successful!')

      const mdFiles = fs.readdirSync(outputDir).filter(f => f.endsWith('.md'))

      // Check all markdown files - internal images should be embedded as base64
      let hasRemoteUrls = false
      let hasEmbeddedImages = false
      for (const mdFile of mdFiles) {
        const content = fs.readFileSync(path.join(outputDir, mdFile), 'utf8')

        // Check for embedded images (internal epub images)
        if (content.includes('data:image/')) {
          hasEmbeddedImages = true
          expect(content).toMatch(/!\[.*\]\(data:image\/[a-z+]+;base64,/)
        }

        // Check for remote URLs - these should remain as URLs, not be embedded
        if (content.includes('http://') || content.includes('https://')) {
          hasRemoteUrls = true
          // Remote image URLs should still be present (not attempted to be embedded)
          expect(content).toMatch(/!\[.*\]\(https?:\/\/.*\)/)
        }
      }

      // At minimum, the epub should have some images (either internal or external)
      expect(hasEmbeddedImages || hasRemoteUrls).toBe(true)

    } finally {
      try {
        if (fs.existsSync(outputDir)) {
          fs.rmSync(outputDir, { recursive: true, force: true })
        }
      } catch (e) {
        // Ignore cleanup errors
      }
    }
  }, 60000)

  it('embed-images takes precedence over localize', async () => {
    const epubPath = './fixtures/online-imgs.epub'
    const outputDir = './fixtures/online-imgs'

    try {
      // Cleanup from any previous test runs
      if (fs.existsSync(outputDir)) {
        fs.rmSync(outputDir, { recursive: true, force: true })
      }
      // Also cleanup images directory specifically if it exists
      const imagesDir = path.join(outputDir, 'images')
      if (fs.existsSync(imagesDir)) {
        fs.rmSync(imagesDir, { recursive: true, force: true })
      }

      const res = safeExecSync(`node ${cli} ${epubPath} --embed-images --localize`)
      expect(res).toMatch('Conversion successful!')

      // Should NOT create images directory (embed wins)
      expect(fs.existsSync(path.join(outputDir, 'images'))).toBe(false)

    } finally {
      try {
        if (fs.existsSync(outputDir)) {
          fs.rmSync(outputDir, { recursive: true, force: true })
        }
      } catch (e) {
        // Ignore cleanup errors
      }
    }
  }, 50000)

  it('works without images (empty case)', async () => {
    const epubPath = './fixtures/zhihu.epub'
    const outputDir = './fixtures/zhihu'

    try {
      if (fs.existsSync(outputDir)) {
        fs.rmSync(outputDir, { recursive: true, force: true })
      }

      const res = safeExecSync(`node ${cli} ${epubPath} --embed-images`)
      expect(res).toMatch('Conversion successful!')

      // Should complete without errors even with no/few images
      const mdFiles = fs.readdirSync(outputDir).filter(f => f.endsWith('.md'))
      expect(mdFiles.length).toBeGreaterThan(0)

    } finally {
      try {
        if (fs.existsSync(outputDir)) {
          fs.rmSync(outputDir, { recursive: true, force: true })
        }
      } catch (e) {
        // Ignore cleanup errors
      }
    }
  })
})
