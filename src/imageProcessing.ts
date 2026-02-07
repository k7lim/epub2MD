import sharp from 'sharp'

export interface ImageMetadata {
  dimensions: { width: number; height: number }
  format: string
  filesize: number
  distinctColors: number
  aspectRatio: number
}

export enum ImageStrategy {
  RASTER_OPTIMIZE = 'RASTER_OPTIMIZE',
  CONVERT_TO_SVG = 'CONVERT_TO_SVG',
  KEEP_AS_IS = 'KEEP_AS_IS',
}

export interface ImageAnalysisResult {
  metadata: ImageMetadata
  strategy: ImageStrategy
  confidence: number
}

export function extractMetadata(_buffer: Buffer): Promise<ImageMetadata> {
  throw new Error('Not implemented')
}

export async function countDistinctColors(input: Buffer, sampleSize = 1000): Promise<number> {
  const image = sharp(input).removeAlpha().raw()
  const { data, info } = await image.toBuffer({ resolveWithObject: true })
  if (!info.width || !info.height) {
    throw new Error('Unable to determine image dimensions')
  }
  const totalPixels = info.width * info.height
  const step = Math.max(1, Math.floor(totalPixels / sampleSize))
  const colors = new Set<number>()
  for (let i = 0; i < totalPixels; i += step) {
    const offset = i * 3
    const rgb = (data[offset] << 16) | (data[offset + 1] << 8) | data[offset + 2]
    colors.add(rgb)
  }
  return colors.size
}

export function determineStrategy(_metadata: ImageMetadata): ImageStrategy {
  throw new Error('Not implemented')
}

export function optimizeRasterImage(_buffer: Buffer, _metadata: ImageMetadata): Promise<Buffer> {
  throw new Error('Not implemented')
}

export function analyzeImage(_buffer: Buffer): Promise<ImageAnalysisResult> {
  throw new Error('Not implemented')
}
