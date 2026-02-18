# epub2MD — Open Bugs

## Bug 1: `--embed-images` skips images using `assets/` paths

### Summary

When `--embed-images` is used, only images referenced via `./images/...` paths are embedded as base64 data URIs. Images referenced via `assets/...` paths (common in O'Reilly EPUBs) are silently skipped. Since `--embed-images` also suppresses creation of the `images/` directory, the unembedded `assets/` references become **broken links** in the output — the files they point to don't exist.

### Steps to Reproduce

```sh
epub2md -c --embed-images "AI Engineering -- Chip Huyen -- O'Reilly Media.epub"
```

### Expected Behavior

All images in the EPUB — regardless of their internal path convention — should be resolved from the EPUB archive and embedded as `data:image/...;base64,...` URIs.

### Actual Behavior

- Images with `./images/aien_02XX.png` paths: **embedded correctly** (26 in ch02, 21 in ch10).
- Images with `assets/aien_01XX.png` paths: **not embedded** (113 across 8 chapters). The Markdown output still contains `](assets/aien_0101.png)` etc., but no `assets/` directory exists in the output.

### Root Cause

In `src/bin/convert.ts` around line 279, the embed logic sits inside a branch that handles image links. It calls `this.epub!.resolve(resolvedImagePath)` using `posixPath.join(posixPath.dirname(filepath), link)` to resolve the image. The `assets/...` path convention likely doesn't resolve correctly against the EPUB's internal file structure because the relative path from the XHTML chapter to the image differs from what `posixPath.join` computes.

The core issue is that two different path conventions coexist within the same EPUB (`./images/` vs `assets/`), and only one is handled.

### Impact

| Path format | Files affected | Image refs | Embedded? |
|---|---|---|---|
| `./images/` | ch02, ch05 (1 ref), ch10, cover | 49 | Yes |
| `assets/` | ch01, ch03, ch04, ch05 (15 refs), ch06–ch09 | 113 | **No — broken** |

**70% of images in the AI Engineering EPUB are broken** when using `--embed-images`.

### Suggested Fix

Normalize all image paths against the EPUB's OPF manifest before resolving. Instead of relying on `posixPath.join(dirname, link)`, look up the image's canonical path in the EPUB's internal manifest/spine. Alternatively, try multiple resolution strategies and fall back to scanning the archive for a matching filename.

---

## Bug 2: `--optimize-images` does not convert image formats

### Summary

The `--optimize-images` flag is documented to "optimize images for LLM vision models" (resizing photos to ~768px, classifying diagrams vs photos). In practice, no format conversion or resizing occurs — all embedded images remain as raw PNGs with their original dimensions.

### Steps to Reproduce

```sh
epub2md -c --embed-images --optimize-images "AI Engineering -- Chip Huyen -- O'Reilly Media.epub"
```

Then inspect the output:

```sh
grep -o 'data:image/[^;]*' 08-ch02.md | sort | uniq -c
#   26 data:image/png    <-- all PNG, zero JPEG/WebP
```

### Expected Behavior

Photos should be resized to ~768px and converted to JPEG. Diagrams/line art should be kept as PNG but potentially downscaled. The `img4llm` dependency should classify each image and apply the appropriate strategy.

### Actual Behavior

- Every embedded image uses MIME type `data:image/png;base64,...`
- Zero `image/jpeg` or `image/webp` conversions occur
- The base64 `iVBORw0KGgo` prefix (PNG magic bytes) appears on every image
- File sizes suggest no resizing: ch10 grows from 90 KB to 8.1 MB (avg 382 KB/image), and the cover image is 1.9 MB — both consistent with unoptimized originals

### Root Cause (Probable)

The `--optimize-images` flag calls `optimizeForLLM()` from the `img4llm` package (linked via `file:../img4llm` in package.json). Likely causes:

1. **`img4llm` is not built or not installed correctly.** The `file:../img4llm` link requires the sibling directory to exist and be built. If the package fails to load, the code catches the error silently and falls back to raw embedding (see the `catch` block around line 310 in `convert.ts`).

2. **`sharp` is not installed.** The `img4llm` package depends on `sharp` for image manipulation. If `sharp` is missing or fails to load (common on some platforms), the optimization pipeline silently degrades.

3. **All images classified as diagrams.** If `determineStrategy()` classifies every image as a diagram/line-art (which should be kept as PNG), no JPEG conversion would occur — but resizing should still happen, and the file sizes suggest it doesn't.

### Diagnostic Steps

```sh
# 1. Check if img4llm is accessible
node -e "const m = require('/Users/kevin/Development/sandbox/external/epub2MD/node_modules/img4llm'); console.log(Object.keys(m))"

# 2. Check if sharp loads
node -e "require('sharp'); console.log('sharp OK')"

# 3. Add logging to optimizeForLLM to see what it returns
```

### Impact

Without working optimization, embedded images are raw full-resolution PNGs. This causes:
- ch10 to balloon from 90 KB to **8.1 MB** (90x growth)
- The cover image alone is **1.9 MB** of base64 text
- Math-heavy chapters like Pragmatic Programmer Topic 39 grow **16.8x** with repeated inline PNGs

These file sizes are impractical for LLM context windows, which is the primary use case for `--optimize-images`.

---

## Bug 3: `--optimize-images` requires `--embed-images` (undocumented coupling)

### Summary

The `--optimize-images` flag has no effect unless `--embed-images` is also specified. This dependency is not documented in the CLI help or README. Running `epub2md -c --optimize-images` silently produces output identical to plain `-c`.

### Steps to Reproduce

```sh
# This produces output identical to plain -c:
epub2md -c --optimize-images book.epub

# This is required for optimize to engage:
epub2md -c --embed-images --optimize-images book.epub
```

### Root Cause

In `src/bin/convert.ts` line 283, the `optimizeImages` check is nested inside `if (this.embedImages) { ... }`:

```typescript
if (this.embedImages) {
    // ...
    if (this.optimizeImages) {        // <-- only reachable when embedImages is true
        const placeholder = `__OPTIMIZE_IMAGE_${pendingOptimizations.length}__`
        pendingOptimizations.push({ placeholder, buffer })
        return placeholder
    }
    // ...
}
```

### Expected Behavior

Either:
- `--optimize-images` should work independently (optimizing images saved to the `images/` directory), OR
- The CLI should warn/error when `--optimize-images` is used without `--embed-images`, OR
- The README/help text should document that `--embed-images` is required

### Suggested Fix

Add a CLI validation:

```typescript
if (flags.optimizeImages && !flags.embedImages) {
    logger.warn('--optimize-images requires --embed-images; adding --embed-images automatically')
    flags.embedImages = true
}
```

Or decouple the features so `--optimize-images` can write optimized files to the `images/` directory.
