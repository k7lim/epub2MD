# epub2md

CLI tool that converts EPUB ebooks to Markdown. Can also be used as a Node.js library.

## Quickstart

### Prerequisites

- **Node.js** >= 18.0
- **npm** (or **pnpm**)

### Install from source (Linux / macOS)

```sh
git clone https://github.com/k7lim/epub2MD.git
cd epub2MD
pnpm install
pnpm run build
pnpm link --global
```

After linking, the `epub2md` command is available globally on your `PATH`:

```sh
epub2md --help
```

## Features

- **Convert EPUB to Markdown** — numbered markdown files in chapter order
- **Merge chapters** — combine all chapters into a single markdown file with link navigation
- **Autocorrect** — fix spacing/punctuation between CJK and Latin characters
- **Image handling:**
  - Retain original online image links (default)
  - Download and localize remote images (`--localize`)
  - Embed images as base64 data URIs (`--embed-images`)
  - Optimize images for LLM vision models (`--optimize-images`) — resizes photos to ~768px, classifies diagrams vs photos
  - Generate image captions with ollama (`--generate-captions`) — works independently or combined with embedding flags
- **Wildcard support** — convert multiple EPUBs with glob patterns
- **Inspect EPUBs** — view info, structure, and chapter listings
- **Extract** — unzip EPUB contents without converting

## CLI Usage

```sh
# Show help
epub2md -h

# Convert an EPUB to markdown files
epub2md book.epub

# Convert with autocorrect (CJK/Latin spacing)
epub2md -M book.epub

# Merge all chapters into one markdown file
epub2md book.epub --merge
epub2md book.epub --merge="output.md"

# Download remote images to local
epub2md book.epub --localize

# Embed images as base64 data URIs
epub2md book.epub --embed-images

# Optimize embedded images for LLM consumption (implies --embed-images)
epub2md book.epub --optimize-images

# Generate captions only (text-only LLM workflow)
epub2md book.epub --generate-captions

# Optimize and generate captions (multimodal LLM workflow)
epub2md book.epub --optimize-images --generate-captions

# Combine merge + optimize
epub2md book.epub --merge --optimize-images

# Convert multiple files with wildcards (quotes required)
epub2md "books/*.epub"
epub2md "books/*.epub" --merge

# Merge existing markdown files in a directory
epub2md --merge ./path/to/markdown/dir

# Inspect an EPUB
epub2md -i book.epub    # basic info
epub2md -S book.epub    # structure
epub2md -s book.epub    # sections/chapters

# Extract EPUB without converting
epub2md -u book.epub
```

## Library Usage

```js
import { parseEpub } from 'epub2md'

const epubObj = await parseEpub('/path/to/file.epub')
console.log(epubObj)
```

### `parseEpub(target, options?)`

**target** — `string | Buffer` — file path or buffer of the EPUB file.

**options** — `ParserOptions`:

| Option | Type | Description |
|---|---|---|
| `type` | `'binaryString' \| 'path' \| 'buffer'` | Force input type (auto-detected if omitted) |
| `expand` | `boolean` | Expand sections |
| `convertToMarkdown` | `(html: string) => string` | Custom HTML-to-Markdown converter |

**Returns** an `EpubObject` with:

- `info` — book metadata
- `structure` — parsed table of contents
- `sections` — array of chapters, each with:
  - `.toMarkdown()` — convert to markdown
  - `.toHtmlObjects()` — convert to HTML objects (resolves `src` to base64, adjusts `href` to `#{sectionId},{hash}`)

## Development

```sh
git clone https://github.com/uxiew/epub2MD.git
cd epub2MD
pnpm install
pnpm run build
pnpm test
```

### Re-syncing with Upstream

This is a personal fork. To pull in changes from the original:

```sh
# One-time setup (if not already configured)
git remote add upstream https://github.com/uxiew/epub2MD.git

# Sync with upstream
git fetch upstream
git merge upstream/main

# Resolve conflicts if any, then push
git push origin main
```

## How to contribute

- Raise an issue in the [issue tracker](https://github.com/uxiew/epub2MD/issues).
- PRs are welcome.

## Credits

[gaoxiaoliangz/epub-parser](https://github.com/gaoxiaoliangz/epub-parser)

## License

[MIT](LICENSE)
