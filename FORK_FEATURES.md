# epub2MD Fork Features (v2.0.0)

This document describes the LLM-optimized features added to this fork of [epub2md](https://github.com/uxiew/epub2MD). All changes are after commit `f96b0ce7a452993100592d86eed073a5c95c7e89`.

## Overview

This fork transforms epub2md into a tool optimized for preparing ebook content for LLM consumption. The key innovation is the integration with **img4llm** - a companion package that intelligently processes images for vision model consumption.

## Feature Summary

| Flag | Description | Dependencies |
|------|-------------|--------------|
| `--embed-images` | Embed images as base64 data URIs | None |
| `--optimize-images` | Optimize and embed images for LLM vision models | sharp, img4llm |
| `--generate-captions` | Generate AI captions for image alt text | ollama + vision model |

## Feature Details

### 1. `--embed-images`

Converts EPUB images to base64 data URIs embedded directly in the markdown output.

**Why it matters for LLMs:**
- Creates self-contained markdown files with no external dependencies
- Images travel with the text - no broken links when processing
- Enables vision-capable LLMs to see book illustrations/diagrams

**Usage:**
```bash
epub2md book.epub --embed-images
```

**Output format:**
```markdown
![Alt text](data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAA...)
```

### 2. `--optimize-images`

Intelligently optimizes embedded images for LLM vision model consumption. This flag **implies `--embed-images`**.

**What it does:**
- Resizes photos to max 768px (optimal for most vision models)
- Converts to JPEG at 85% quality (reduces token count significantly)
- Classifies image types (photos vs diagrams) for appropriate processing
- Preserves smaller images that don't need optimization

**Why it matters for LLMs:**
- Reduces image token count by 60-80% in most cases
- Maintains visual quality sufficient for comprehension
- Standardizes image format for consistent processing
- Lower cost per image analyzed

**Usage:**
```bash
epub2md book.epub --optimize-images
epub2md book.epub --merge --optimize-images  # Common pattern
```

**Processing pipeline:**
1. Extract image from EPUB
2. Analyze metadata (dimensions, colors, format)
3. Determine strategy (resize? convert? keep?)
4. Apply optimization
5. Embed as base64 data URI

### 3. `--generate-captions`

Generates AI-powered image descriptions using Ollama's vision capabilities. **Independent of embedding flags** - works with or without `--embed-images`.

**What it does:**
- Sends images to Ollama for captioning
- Uses `qwen3-vl:4b` by default (efficient, capable vision model)
- Inserts captions into markdown image alt text
- Preserves original image references unless `--embed-images` or `--optimize-images` is also set

**Why it matters for LLMs:**
- Provides textual context for images (critical for text-only models)
- Creates searchable image descriptions
- Improves RAG retrieval for illustrated content
- Can be used alone for text-only workflows (no base64 bloat)

**Requirements:**
```bash
# Install Ollama
curl -fsSL https://ollama.ai/install.sh | sh

# Pull the vision model
ollama pull qwen3-vl:4b
```

**Usage:**
```bash
# Text-only LLM: captions only, no image embedding
epub2md book.epub --generate-captions

# Multimodal LLM: captions + optimized images
epub2md book.epub --optimize-images --generate-captions

# Captions + raw embedded images
epub2md book.epub --embed-images --generate-captions
```

**Output format (caption-only):**
```markdown
![Caption: A diagram showing the software architecture with three layers](./images/diagram.png)
```

**Output format (caption + embed):**
```markdown
![Caption: A diagram showing the software architecture with three layers](data:image/jpeg;base64,/9j/4AAQ...)
```

## Integration with img4llm

The `--optimize-images` and `--generate-captions` features delegate to the [img4llm](../img4llm) package.

**API consumed:**
```typescript
import { optimizeForLLM, getImageMimeType } from 'img4llm'

const result = await optimizeForLLM(imageBuffer, {
  generateCaption: boolean,  // enables captioning
  maxDimension: 768,         // max width/height
  quality: 85                // JPEG quality
})

// result.buffer    - optimized image Buffer
// result.mimeType  - 'image/jpeg'
// result.strategy  - classification used
// result.caption   - AI caption (if requested)
```

**Image resolution strategies (convert.ts:209-231):**
1. Relative to chapter file path (`../images/foo.png`)
2. Direct path from OPF root (`assets/foo.png`)
3. Manifest lookup by filename (fallback)

## Common Workflows

### For Text-Only LLMs

**Prepare book for text-only LLM analysis:**
```bash
epub2md book.epub --merge --generate-captions
```
Output: Single markdown file with AI-generated image descriptions, images as local file references (no base64 bloat). Ideal for text-only models like GPT-4-turbo, Claude without vision, etc.

### For Multimodal LLMs

**Prepare book for multimodal LLM analysis:**
```bash
epub2md book.epub --merge --optimize-images
```
Output: Single self-contained markdown file with optimized embedded images.

**Full pipeline with captions:**
```bash
# Ensure Ollama is running
ollama serve &

epub2md book.epub --merge --optimize-images --generate-captions
```
Output: Single markdown file with AI-captioned, optimized embedded images.

### Batch Processing

```bash
epub2md "books/*.epub" --merge --optimize-images
```
Output: One merged markdown file per EPUB, all with optimized images.

## Technical Notes

### Dependency Chain
```
epub2MD
  └── img4llm (linked:../img4llm)
        └── sharp (image processing)
        └── ollama (vision API, optional)
```

### MIME Type Detection
Images are classified by extension via `getImageMimeType()`:
- `.png` → `image/png`
- `.jpg/.jpeg` → `image/jpeg`
- `.gif` → `image/gif`
- `.webp` → `image/webp`
- `.svg` → `image/svg+xml`

### Error Handling
The pipeline degrades gracefully:
1. If img4llm fails → falls back to raw base64 embedding
2. If caption generation fails → embeds without caption
3. If image not found in EPUB → warns and skips

## Files Modified

| File | Changes |
|------|---------|
| `src/bin/convert.ts` | Image embedding, optimization pipeline, caption integration |
| `src/bin/cli.ts` | New CLI flags |
| `src/bin/helper.ts` | `getImageMimeType` helper |
| `package.json` | Dependencies: img4llm, sharp |

## Installation

```bash
git clone https://github.com/k7lim/epub2MD.git
cd epub2MD
pnpm install
pnpm run build
pnpm link --global
```

macOS users can use the provided installer:
```bash
./install-mac.sh
```
