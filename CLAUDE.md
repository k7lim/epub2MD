# Claude Context for epub2MD

Project uses **bd** for task tracking. See [AGENTS.md](./AGENTS.md) for workflow instructions.

## Project Overview

CLI tool that converts EPUB ebooks to Markdown. Currently implements `--embed-images` to convert images to base64 data URIs.

## Current Work

Enhancing `--embed-images` to optimize images for LLM consumption:
- **Photos**: Resize to ~768px for efficient vision encoding
- **Diagrams**: Classify for potential SVG conversion (future phase)

See [plan](https://github.com/anthropics/epub2md/...) for full details.

## Key Files

- `src/bin/convert.ts` - Main conversion logic
- `src/bin/cli.ts` - CLI flags and commands
- `src/bin/helper.ts` - Helper functions (getImageMimeType)
- `src/imageProcessing.ts` - NEW: Image analysis module (being created)

## Task Management

Use `bd ready --json` to get work. All task state in bd - no separate TODOs.
