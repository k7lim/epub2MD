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

export function countDistinctColors(_buffer: Buffer): Promise<number> {
  throw new Error('Not implemented')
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
