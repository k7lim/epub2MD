import { basename, dirname, extname, format, join, parse, posix as posixPath } from 'node:path'
import { existsSync, mkdirSync, readv } from 'node:fs'
import logger, { name } from '../logger'
import _ from 'lodash'
import { writeFileSync } from 'write-file-safe'

import { optimizeForLLM, getImageMimeType } from 'img4llm'
import parseEpub from '../parseEpub'
import type { Epub, TOCItem } from '../parseEpub'
import { checkFileType, convertHTML, fixLinkPath, getClearFilename, resolveHTMLId } from './helper'
import { matchTOC } from '../utils'
import parseHref from '../parseLink'
import { Commands, type CommandType } from './cli'

interface Structure {
  id: string
  type: 'md' | 'img' | ''
  orderLabel: string
  outpath: string
  filepath: string
}

interface RunOptions {
  cmd: CommandType
  shouldMerge: boolean
  localize: boolean
  embedImages: boolean
  optimizeImages: boolean
  generateCaptions: boolean
  mergedFilename?: string
}

export class Converter {
  epub: Epub | undefined // epub parser object
  epubFilePath: string // current epub 's path

  outDir: string  // epub 's original directory to save markdown files
  mergedFilename?: string // The merged file name

  // include images/html/css/js in the epub file
  structure: Structure[] = [] // epub dir structure

  cmd: CommandType = 'convert' // current using command flag
  shouldMerge: boolean = false// Whether to directly generate the merged file
  localize: boolean = false // Whether to retain the original online image link
  embedImages: boolean = false // Whether to embed images as base64 data URIs
  optimizeImages: boolean = false // Whether to optimize images for LLM consumption
  generateCaptions: boolean = false // Whether to generate image captions using ollama

  IMAGE_DIR: string = 'images' // The directory to save images
  MD_FILE_EXT: string = '.md' as const // out file extname

  /**
   * Constructor
   * @param epubPath - The path to the EPUB file
   */
  constructor(epubPath: string) {
    this.epubFilePath = epubPath
    this.outDir = dirname(epubPath)
    if (!existsSync(this.outDir)) mkdirSync(this.outDir)
  }


  private clearOutpath({ id, outpath, orderLabel }: Structure) {
    /*get readable name from toc items*/
    function _matchNav(id: Structure['id'], tocItems?: TOCItem[]): TOCItem | undefined {
      if (Array.isArray(tocItems))
        for (let i = 0; i < tocItems.length; i++) {
          const item = tocItems[i];
          if (item.sectionId === id) {
            return item;
          }
          if (item.children) {
            const childMatch = _matchNav(id, item.children);
            if (childMatch) {
              return childMatch;
            }
          }
        }
      return undefined;
    }

    const nav = _matchNav(id, this.epub!.structure);

    const fileName = getClearFilename(nav ? nav.name + this.MD_FILE_EXT : basename(outpath))
    const outDir = dirname(outpath)

    return {
      fileName,
      outDir,
      outPath: join(outDir, orderLabel + '-' + fileName)
    }
  }

  /**
  * Make a path，and normalize assets's path. normally markdowns dont need those css/js files, So i skip them
  * @return these target file's path will be created，like "xxx/xxx.md","xxx/images"
  */
  parseFileInfo(filepath: string): {
    type: Structure['type']
    name: string
    path: string
  } {
    const { isImage, isHTML } = checkFileType(filepath)
    // other files skipped
    const name = basename(filepath)
    const path = (!isImage && !isHTML) ? join(
      this.outDir,
      'static',
      isHTML ? resolveHTMLId(name) + this.MD_FILE_EXT : name,
    ) : join(
      this.outDir,
      isImage ? this.IMAGE_DIR : '',
      isHTML ? resolveHTMLId(name) + this.MD_FILE_EXT : name,
    )
    return {
      // html => md
      type: isHTML ? 'md' : isImage ? 'img' : '',
      name,
      path
    }
  }

  /**
   * Retrieves and processes the manifest of an EPUB file.
   *
   * @param unzip - Optional flag to indicate whether to simply unzip the file contents
   * @returns Populates the structure array with manifest items, either unzipped or converted
   *
   * This method parses the EPUB file, extracts its manifest, and creates a structure
   * representing the file contents. When unzip is false, it skips certain files like
   * the NCX file and title page, and generates appropriate output paths for other files.
   */
  async getManifest(unzip?: boolean) {
    this.epub = await parseEpub(this.epubFilePath, {
      convertToMarkdown: convertHTML
    })
    this.outDir = this.epubFilePath.replace('.epub', '')

    // for numbered output,and file's internal link
    let num = 0
    const padding = Math.floor(
      Math.log10(this.epub?.sections?.length ?? 0)
    );
    for (const { href: filepath, id } of this.epub.getManifest()) {
      let outpath = '', type: Structure['type'] = ''
      // simply unzip
      if (unzip) outpath = join(this.outDir, filepath)
      else {
        // remove those useless file, keep other files,like img/css/js etc.
        if (filepath.endsWith('ncx') || id === 'titlepage') continue
        const file = this.parseFileInfo(filepath)
        outpath = file.path
        type = file.type
      }
      if (type !== '') {
        this.structure.push({
          // current only label markdown file
          orderLabel: type === 'md'
            ? (num++, ('0'.repeat(padding) + num).slice(-(padding + 1))) : '',
          id,
          type,
          outpath,
          filepath
        })

      }
    }
  }

  /**
   * Download remote images to the local images directory
   */
  private async downloadImage(url: string, dest: string): Promise<void> {
    if (existsSync(dest)) return // 已存在则跳过

    // fetch  > node 18
    const res = await fetch(url)
    if (!res.ok) throw new Error(`Failed to download image: ${url}`)

    // 获取响应的二进制数据
    const arrayBuffer = await res.arrayBuffer()
    const buffer = Buffer.from(arrayBuffer)

    // 写入文件
    writeFileSync(dest, buffer, { overwrite: true })
  }

  /**
   * 本地化 markdown 内容中的所有 http/https 图片链接
   */
  private async localizeImages(links: string[], outDir: string) {
    if (!existsSync(outDir)) mkdirSync(outDir)
    const downloadTasks: Promise<void>[] = []
    for (const link of links) {
      const imgName = basename(link.split('?')[0])
      const localPath = join(outDir, imgName)
      downloadTasks.push(this.downloadImage(link, localPath))
    }
    if (downloadTasks.length) await Promise.all(downloadTasks)
  }

  /**
   * Resolve an image buffer from the EPUB, trying multiple path strategies:
   * 1. Relative to the referring chapter file (handles ../images/foo.png)
   * 2. Direct path as-is (handles paths relative to OPF root like assets/foo.png)
   * 3. Manifest lookup by filename (fallback for any other convention)
   */
  private resolveImageBuffer(chapterPath: string, link: string): Buffer {
    // Strategy 1: resolve relative to the chapter file's directory
    try {
      const relativePath = posixPath.join(posixPath.dirname(chapterPath), link)
      return this.epub!.resolve(relativePath).asNodeBuffer()
    } catch { /* continue */ }

    // Strategy 2: try the link directly (already relative to OPF root)
    try {
      return this.epub!.resolve(link).asNodeBuffer()
    } catch { /* continue */ }

    // Strategy 3: find image in manifest by filename
    const linkBasename = basename(link)
    const manifestItem = this.epub!.getManifest().find(
      (item: { href: string }) => basename(item.href) === linkBasename
    )
    if (manifestItem) {
      return this.epub!.resolve(manifestItem.href).asNodeBuffer()
    }

    throw new Error(`Image not found in EPUB: ${link}`)
  }

  private async getFileDataAsync(structure: Structure, handleContent?: (content: string) => string) {
    let { id, type, filepath, outpath, orderLabel } = structure
    let content: Buffer | string = '',
      // nav: TOCItem | undefined,
      // current content's internal links
      links: { url: string, hash: string, id: string, toId: string }[] = []

    const needAutoCorrect = this.cmd === Commands.autocorrect

    if (type === 'md') {
      const section = this.epub?.getSection(id)
      if (section) {
        content = section.toMarkdown()
      }

      // clear readable filename
      const { outPath, fileName } = this.clearOutpath(structure)
      outpath = outPath

      // resources links
      const resLinks: string[] = []
      // When merging into a single file, perform link processing.
      const linkStartSep = this.shouldMerge ? '#' : './'

      // Collect images that need async optimization
      const pendingOptimizations: { placeholder: string; buffer: Buffer }[] = []
      // Collect images that need caption-only processing (no embedding)
      const pendingCaptions: { placeholder: string; buffer: Buffer; originalRef: string }[] = []

      // First, synchronously replace the internal images of the epub with those in./images/xxx
      content = fixLinkPath(content, (link, isText) => {
        if (isText) {
          const { hash = '', url } = parseHref(link, true)

          if (link.startsWith("#")) {
            return linkStartSep + this.shouldMerge ? id : fileName + link
          }

          link = resolveHTMLId(basename(url))

          const sectionId = this.epub!.getItemId(url)

          const internalNav = matchTOC(sectionId, this.epub?.structure)
            || { name: link, sectionId: getClearFilename(basename(link)) }

          // fix link's path
          let validPath = getClearFilename(extname(internalNav.name)
            ? internalNav.name : (internalNav.name + this.MD_FILE_EXT))

          // Adjust internal link adjustment, files with numbers in the name
          for (const sfile of this.structure) {
            if (sectionId === sfile.id) {
              validPath = basename(this.clearOutpath(sfile).outPath)
              break;
            }
          }

          // content's id
          const toId = this.epub!.getItemId(
            join(dirname(filepath), url)
          )

          links.push({
            url,
            hash,
            id: internalNav.sectionId,
            toId
          })

          return this.shouldMerge
            ? linkStartSep + toId + (hash ? '#' + hash : '')
            : linkStartSep + validPath + `${hash ? '#' + hash : ''}`
        } else {
          if (link.startsWith('http')) {
            resLinks.push(link)
            if (this.embedImages) return link  // can't embed remote images
            return './' + this.IMAGE_DIR + '/' + basename(link)
          }
          if (this.embedImages) {
            try {
              const buffer = this.resolveImageBuffer(filepath, link)
              if (this.optimizeImages) {
                const placeholder = `__OPTIMIZE_IMAGE_${pendingOptimizations.length}__`
                pendingOptimizations.push({ placeholder, buffer })
                return placeholder
              }
              const mimeType = getImageMimeType(link)
              return `data:${mimeType};base64,${buffer.toString('base64')}`
            } catch (e) {
              logger.warn(`Failed to embed image "${link}", falling back to file path`)
            }
          } else if (this.generateCaptions) {
            // Caption-only path: resolve image for captioning, keep original file reference
            try {
              const buffer = this.resolveImageBuffer(filepath, link)
              const placeholder = `__CAPTION_IMAGE_${pendingCaptions.length}__`
              const originalRef = './' + this.IMAGE_DIR + '/' + basename(link)
              pendingCaptions.push({ placeholder, buffer, originalRef })
              return placeholder
            } catch (e) {
              logger.warn(`Failed to resolve image "${link}" for captioning`)
              return './' + this.IMAGE_DIR + '/' + basename(link)
            }
          }
          return './' + this.IMAGE_DIR + '/' + basename(link)
        }
      })

      // Async pass: optimize collected images, generate captions, and replace placeholders
      for (const { placeholder, buffer } of pendingOptimizations) {
        try {
          const result = await optimizeForLLM(buffer, { generateCaption: this.generateCaptions })
          const dataUri = `data:${result.mimeType};base64,${result.buffer.toString('base64')}`
          const altText = result.caption ? `Caption: ${result.caption}` : ''

          content = content.replace(
            new RegExp(`!\\[([^\\]]*)\\]\\(${placeholder.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\)`),
            `![${altText}](${dataUri})`
          )
        } catch (e) {
          logger.warn(`Image optimization failed, falling back to original`)
          const mimeType = 'image/png'
          content = content.replace(
            new RegExp(`!\\[([^\\]]*)\\]\\(${placeholder.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\)`),
            `![](data:${mimeType};base64,${buffer.toString('base64')})`
          )
        }
      }

      // Async pass: generate captions only (no embedding)
      for (const { placeholder, buffer, originalRef } of pendingCaptions) {
        try {
          const result = await optimizeForLLM(buffer, { generateCaption: true })
          const altText = result.caption ? `Caption: ${result.caption}` : ''

          content = content.replace(
            new RegExp(`!\\[([^\\]]*)\\]\\(${placeholder.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\)`),
            `![${altText}](${originalRef})`
          )
        } catch (e) {
          logger.warn(`Caption generation failed for image, keeping original reference`)
          content = content.replace(
            new RegExp(`!\\[([^\\]]*)\\]\\(${placeholder.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\)`),
            `![](${originalRef})`
          )
        }
      }

      // Asynchronously localize http/https images again
      if (this.localize && !this.embedImages) {
        try {
          this.localizeImages(resLinks, join(this.outDir, this.IMAGE_DIR))
        } catch (error) {
          logger.error('Failed to localize the image!', error)
        }
      } else if (!this.embedImages && resLinks.length > 0) {
        logger.warn('Remote images are detected, you can set --localize to true to localize the remote images')
      }
      content = needAutoCorrect ? require('autocorrect-node').format(content) : content
    } else {
      content = this.epub!.resolve(filepath).asNodeBuffer()
    }

    return {
      id,
      type,
      filepath,
      content,
      links,
      outFilePath: outpath,
    }
  }

  /**
   * Runs the conversion process for an EPUB file.
   *
   * @param RunOptions - Configuration options or boolean (backward compatibility)
   * @returns A promise resolving to the output directory or the result of generating a merged file
   */
  async run(options?: RunOptions): Promise<string> {
    const isUnzipOnly = options?.cmd === 'unzip'

    if (options) {
      this.cmd = options.cmd
      this.shouldMerge = options.shouldMerge
      this.localize = options.localize
      this.embedImages = options.embedImages
      this.optimizeImages = options.optimizeImages
      this.generateCaptions = options.generateCaptions
      this.mergedFilename = options.mergedFilename
    }

    await this.getManifest(isUnzipOnly)

    if (this.shouldMerge && !isUnzipOnly) {
      return this.generateMergedFile()
    }

    // Process all chapters
    let num = 1
    for (const s of this.structure) {
      // 使用异步版本
      const { type, outFilePath, content } = await this.getFileDataAsync(s)
      if (content.toString() === '') continue;
      if (type === 'img' && this.embedImages) continue;

      if (type === 'md') {
        logger.success(`${num++}: [${basename(outFilePath)}]`)
      }

      writeFileSync(
        outFilePath,
        content,
        { overwrite: true }
      )
    }

    return this.outDir
  }

  /**
   * Directly generate a single merged Markdown file
   */
  private async generateMergedFile() {
    // Save markdown content and sorting information
    let num = 1, mergedContent = ''
    // Process all chapters
    for (const s of this.structure) {
      let { id, filepath, outFilePath, content } = await this.getFileDataAsync(s)
      const { isHTML } = checkFileType(filepath)
      if (isHTML) {
        content = (`<a role="toc_link" id="${id}"></a>\n`) + content
      }
      if (extname(outFilePath) === '.md' && content.toString() !== '') {
        num++
        mergedContent += content.toString() + '\n\n---\n\n'
        // Output conversion information
        logger.success(`${num}: [${basename(outFilePath)}]`)
      } else if (extname(outFilePath) !== '.md') {
        //For non-Markdown files (such as images), output is still required.
        if (this.embedImages) continue;
        writeFileSync(outFilePath, content, { overwrite: true })
      }
    }

    // Generate merged file name
    const outputPath = join(
      this.outDir,
      this.mergedFilename || `${basename(this.outDir)}-merged.md`
    )
    // Write merged content
    writeFileSync(outputPath, mergedContent, { overwrite: true })
    return outputPath
  }
}
