import sharp from 'sharp'
import {
  countDistinctColors,
  determineStrategy,
  optimizeRasterImage,
  ImageStrategy,
  ImageMetadata,
} from '../src/imageProcessing'

// Create a small solid-color image (1 distinct color)
async function makeSolidImage(width: number, height: number, color: { r: number; g: number; b: number }): Promise<Buffer> {
  return sharp({
    create: { width, height, channels: 3, background: color },
  }).png().toBuffer()
}

// Create a multi-color image with distinct horizontal stripes
async function makeStripedImage(width: number, height: number, colors: Array<{ r: number; g: number; b: number }>): Promise<Buffer> {
  const stripeHeight = Math.floor(height / colors.length)
  const pixels = Buffer.alloc(width * height * 3)
  for (let y = 0; y < height; y++) {
    const colorIndex = Math.min(Math.floor(y / stripeHeight), colors.length - 1)
    const c = colors[colorIndex]
    for (let x = 0; x < width; x++) {
      const offset = (y * width + x) * 3
      pixels[offset] = c.r
      pixels[offset + 1] = c.g
      pixels[offset + 2] = c.b
    }
  }
  return sharp(pixels, { raw: { width, height, channels: 3 } }).png().toBuffer()
}

describe('ImageProcessing', () => {
  describe('countDistinctColors', () => {
    it('returns 1 for a solid-color image', async () => {
      const img = await makeSolidImage(10, 10, { r: 255, g: 0, b: 0 })
      const count = await countDistinctColors(img)
      expect(count).toBe(1)
    })

    it('counts multiple distinct colors in a simple diagram', async () => {
      const colors = [
        { r: 255, g: 0, b: 0 },
        { r: 0, g: 255, b: 0 },
        { r: 0, g: 0, b: 255 },
      ]
      // Use a 30x30 image with 3 stripes of 10px each
      const img = await makeStripedImage(30, 30, colors)
      const count = await countDistinctColors(img)
      expect(count).toBe(3)
    })

    it('samples large images instead of reading every pixel', async () => {
      // Create a 200x200 image (40,000 pixels) with sampleSize=100
      // With step = floor(40000/100) = 400, only ~100 pixels are sampled
      const img = await makeSolidImage(200, 200, { r: 128, g: 128, b: 128 })
      const count = await countDistinctColors(img, 100)
      // Even with sampling, a solid image should still yield 1 color
      expect(count).toBe(1)
    })

    it('respects sampleSize parameter', async () => {
      const colors = [
        { r: 255, g: 0, b: 0 },
        { r: 0, g: 255, b: 0 },
      ]
      const img = await makeStripedImage(100, 100, colors)
      // With a very small sample size we still detect at least some colors
      const count = await countDistinctColors(img, 10)
      expect(count).toBeGreaterThanOrEqual(1)
      expect(count).toBeLessThanOrEqual(2)
    })
  })

  describe('determineStrategy', () => {
    it('returns KEEP_AS_IS for SVG format', () => {
      const metadata: ImageMetadata = {
        dimensions: { width: 100, height: 100 },
        format: 'svg',
        filesize: 5000,
        distinctColors: 10,
        aspectRatio: 1,
      }
      expect(determineStrategy(metadata)).toBe(ImageStrategy.KEEP_AS_IS)
    })

    it('returns RASTER_OPTIMIZE for high color count (>10,000)', () => {
      const metadata: ImageMetadata = {
        dimensions: { width: 800, height: 600 },
        format: 'png',
        filesize: 50_000,
        distinctColors: 15_000,
        aspectRatio: 800 / 600,
      }
      expect(determineStrategy(metadata)).toBe(ImageStrategy.RASTER_OPTIMIZE)
    })

    it('returns RASTER_OPTIMIZE for large file size (>1MB)', () => {
      const metadata: ImageMetadata = {
        dimensions: { width: 1920, height: 1080 },
        format: 'jpeg',
        filesize: 2_000_000,
        distinctColors: 100,
        aspectRatio: 1920 / 1080,
      }
      expect(determineStrategy(metadata)).toBe(ImageStrategy.RASTER_OPTIMIZE)
    })

    it('returns CONVERT_TO_SVG for low color count and small file', () => {
      const metadata: ImageMetadata = {
        dimensions: { width: 200, height: 200 },
        format: 'png',
        filesize: 10_000,
        distinctColors: 16,
        aspectRatio: 1,
      }
      expect(determineStrategy(metadata)).toBe(ImageStrategy.CONVERT_TO_SVG)
    })

    it('returns RASTER_OPTIMIZE when colors < 256 but file is large', () => {
      const metadata: ImageMetadata = {
        dimensions: { width: 500, height: 500 },
        format: 'png',
        filesize: 500_000,
        distinctColors: 100,
        aspectRatio: 1,
      }
      // distinctColors < 256 but filesize >= 200_000 → falls through to RASTER_OPTIMIZE
      expect(determineStrategy(metadata)).toBe(ImageStrategy.RASTER_OPTIMIZE)
    })

    it('returns RASTER_OPTIMIZE as default for mid-range images', () => {
      const metadata: ImageMetadata = {
        dimensions: { width: 400, height: 300 },
        format: 'png',
        filesize: 150_000,
        distinctColors: 5_000,
        aspectRatio: 400 / 300,
      }
      expect(determineStrategy(metadata)).toBe(ImageStrategy.RASTER_OPTIMIZE)
    })
  })

  describe('optimizeRasterImage', () => {
    it('resizes large images to fit within maxDimension', async () => {
      const img = await makeSolidImage(2000, 1500, { r: 100, g: 150, b: 200 })
      const result = await optimizeRasterImage(img, 768)
      const meta = await sharp(result).metadata()
      expect(meta.width).toBeLessThanOrEqual(768)
      expect(meta.height).toBeLessThanOrEqual(768)
    })

    it('preserves aspect ratio when resizing', async () => {
      const img = await makeSolidImage(2000, 1000, { r: 50, g: 50, b: 50 })
      const result = await optimizeRasterImage(img, 768)
      const meta = await sharp(result).metadata()
      // 2000x1000 → 768x384 (width is limiting dimension)
      expect(meta.width).toBe(768)
      expect(meta.height).toBe(384)
    })

    it('does not enlarge small images', async () => {
      const img = await makeSolidImage(100, 80, { r: 200, g: 100, b: 50 })
      const result = await optimizeRasterImage(img, 768)
      const meta = await sharp(result).metadata()
      expect(meta.width).toBe(100)
      expect(meta.height).toBe(80)
    })

    it('converts output to JPEG format', async () => {
      const img = await makeSolidImage(500, 500, { r: 0, g: 0, b: 255 })
      const result = await optimizeRasterImage(img)
      const meta = await sharp(result).metadata()
      expect(meta.format).toBe('jpeg')
    })

    it('uses custom maxDimension and quality', async () => {
      const img = await makeSolidImage(1000, 1000, { r: 128, g: 128, b: 128 })
      const result = await optimizeRasterImage(img, 500, 50)
      const meta = await sharp(result).metadata()
      expect(meta.width).toBeLessThanOrEqual(500)
      expect(meta.height).toBeLessThanOrEqual(500)
      expect(meta.format).toBe('jpeg')
    })
  })
})
