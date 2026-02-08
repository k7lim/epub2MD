# epub2md

CLI tool that converts EPUB ebooks to Markdown. Can also be used as a Node.js library.

## Quickstart

### Prerequisites

- **Node.js** >= 18.0
- **npm** (or **pnpm**)

### Install from source (Linux / macOS)

```sh
git clone https://github.com/uxiew/epub2MD.git
cd epub2MD
npm install
npm run build
npm link
```

After `npm link`, the `epub2md` command is available globally on your `PATH`:

```sh
epub2md --help
```

> **macOS note:** If you use a Node version manager (nvm, fnm, volta), `npm link` installs into that manager's bin directory, which is already on your `PATH`. If you installed Node via Homebrew, the link lands in `/usr/local/bin` (Intel) or `/opt/homebrew/bin` (Apple Silicon) — both are on the default `PATH`.
>
> **Linux sandbox note:** In sandboxed environments the system Node bin directory (e.g. `/usr/lib/node_modules/.bin` or wherever `npm prefix -g` points) is typically already on your `PATH`. Run `npm prefix -g` to verify.

### Install from npm

```sh
# global install — puts epub2md on your PATH
npm install -g epub2md

# or with pnpm
pnpm add -g epub2md
```

### Install as a library

```sh
npm install epub2md

# or for Deno
deno add @xw/epub2md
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
  - Generate image captions with ollama (`--generate-captions`) — requires `ollama` running locally with `qwen3-vl:4b`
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

# Optimize and generate captions (requires ollama; implies --embed-images)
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

## How to contribute

- Raise an issue in the [issue tracker](https://github.com/uxiew/epub2MD/issues).
- PRs are welcome.

## Credits

[gaoxiaoliangz/epub-parser](https://github.com/gaoxiaoliangz/epub-parser)

## License

[MIT](LICENSE)
