import { getImageMimeType } from '../src/bin/helper'

describe('getImageMimeType', () => {
  it('returns correct MIME types for all supported formats', () => {
    expect(getImageMimeType('photo.png')).toBe('image/png')
    expect(getImageMimeType('photo.jpg')).toBe('image/jpeg')
    expect(getImageMimeType('photo.jpeg')).toBe('image/jpeg')
    expect(getImageMimeType('photo.gif')).toBe('image/gif')
    expect(getImageMimeType('photo.webp')).toBe('image/webp')
    expect(getImageMimeType('photo.svg')).toBe('image/svg+xml')
  })

  it('handles uppercase extensions', () => {
    expect(getImageMimeType('photo.PNG')).toBe('image/png')
    expect(getImageMimeType('photo.JPG')).toBe('image/jpeg')
  })

  it('handles paths with directories', () => {
    expect(getImageMimeType('../images/photo.png')).toBe('image/png')
    expect(getImageMimeType('./assets/img.jpeg')).toBe('image/jpeg')
  })

  it('handles fragment identifiers', () => {
    expect(getImageMimeType('photo.png#anchor')).toBe('application/octet-stream')
    expect(getImageMimeType('image.jpg#section')).toBe('application/octet-stream')
  })

  it('returns fallback for unknown extensions', () => {
    expect(getImageMimeType('photo.unknown')).toBe('application/octet-stream')
    expect(getImageMimeType('photo')).toBe('application/octet-stream')
  })
})
