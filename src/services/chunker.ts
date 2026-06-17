/**
 * 本地笔记分块器 —— 将一篇 Markdown 笔记按结构拆成多个 Chunk
 *
 * 策略优先级：
 *   1. 按 H2/H3 标题切分（结构驱动，可预测）
 *   2. 在每个标题 section 内，优先抽取包含 ==高亮== 或 **加粗** 的段落
 *   3. 单段超过 800 字时按段落二次切分
 *   4. 无标题的纯文本按 800 字 / 段落兜底切分
 *
 * 每个 Chunk 都会作为一张独立的待出题卡片存入队列。
 */

export interface NoteChunk {
  /** 纯文本内容，直接喂给 AI 出题 */
  text: string
  /** 标题路径，如 "第一章 > 1.1 什么是 X"，卡片正面展示用 */
  headingContext: string
  /** 是否包含高亮/加粗（优先出题） */
  isPriority: boolean
}

// ===== 工具函数 =====

/** 去除行内 Markdown 格式，保留纯文本 */
function stripInlineMarkdown(text: string): string {
  return text
    .replace(/==([^=]+)==/g, '$1') // Obsidian 高亮
    .replace(/\*\*([^*]+)\*\*/g, '$1') // 加粗
    .replace(/__([^_]+)__/g, '$1') // 加粗（下划线）
    .replace(/\*([^*]+)\*/g, '$1') // 斜体
    .replace(/_([^_]+)_/g, '$1') // 斜体（下划线）
    .replace(/`([^`]+)`/g, '$1') // 行内代码
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1') // 链接 [text](url)
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '') // 图片
    .replace(/\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g, '$1') // Wikilink [[target]] 或 [[target|alias]]
    .replace(/^>\s?/gm, '') // 引用标记
    .replace(/~~([^~]+)~~/g, '$1') // 删除线
    .trim()
}

/** 判断文本是否包含高亮或加粗（优先级段落标记） */
function hasPriorityMarkers(text: string): boolean {
  return /==[^=]+==/.test(text) || /\*\*[^*]+\*\*/.test(text)
}

/** 过滤空白行并将多行合并 */
function compactLines(text: string): string {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
    .join('\n')
}

// ===== 核心切分 =====

interface HeadingSection {
  text: string
  headingContext: string
  level: number
}

/**
 * 按 H2/H3 标题切分原始 Markdown
 *
 * 返回的每个 section 包含该标题下的正文、标题路径和层级。
 * 正文不包含标题行本身。
 */
function splitByHeadings(rawMarkdown: string): HeadingSection[] {
  const lines = rawMarkdown.split('\n')
  const sections: HeadingSection[] = []
  const headingStack: { title: string; level: number }[] = []

  let currentTextLines: string[] = []
  let lastHeadingIndex = -1

  function flushSection() {
    const text = compactLines(currentTextLines.join('\n'))
    if (text.length > 0 || sections.length === 0) {
      const headingContext =
        headingStack.length > 0
          ? headingStack.map((h) => h.title).join(' > ')
          : ''
      sections.push({
        text,
        headingContext,
        level: headingStack.length > 0 ? headingStack[headingStack.length - 1].level : 0,
      })
    }
    currentTextLines = []
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const h2 = line.match(/^##\s+(.+)/)
    const h3 = line.match(/^###\s+(.+)/)

    if (h2) {
      flushSection()
      // 弹出所有同层或更深层的标题
      while (headingStack.length > 0 && headingStack[headingStack.length - 1].level >= 2) {
        headingStack.pop()
      }
      headingStack.push({ title: h2[1].trim(), level: 2 })
      lastHeadingIndex = i
    } else if (h3) {
      flushSection()
      while (headingStack.length > 0 && headingStack[headingStack.length - 1].level >= 3) {
        headingStack.pop()
      }
      headingStack.push({ title: h3[1].trim(), level: 3 })
      lastHeadingIndex = i
    } else {
      currentTextLines.push(line)
    }
  }

  // 最后一个 section
  flushSection()

  return sections
}

/**
 * 从段落中提取包含高亮/加粗的"金句"作为独立 Chunk
 *
 * 这些段落通常标记了用户认为最重要的内容，值得优先出题。
 */
function extractPriorityChunks(section: HeadingSection): NoteChunk[] {
  const paragraphs = section.text.split(/\n{2,}/)
  const chunks: NoteChunk[] = []

  for (const para of paragraphs) {
    const trimmed = para.trim()
    if (!trimmed || trimmed.length < 20) continue

    if (hasPriorityMarkers(trimmed)) {
      // 去除标记后得到纯文本
      const cleaned = stripInlineMarkdown(trimmed)
      if (cleaned.length >= 20) {
        chunks.push({
          text: cleaned,
          headingContext: section.headingContext,
          isPriority: true,
        })
      }
    }
  }

  return chunks
}

/**
 * 按段落拆分长文本（兜底策略）
 */
function splitByParagraphs(text: string, headingContext: string): NoteChunk[] {
  const paragraphs = text.split(/\n{2,}/)
  const chunks: NoteChunk[] = []
  let buffer = ''

  for (const para of paragraphs) {
    const trimmed = para.trim()
    if (!trimmed) continue

    const cleaned = stripInlineMarkdown(trimmed)
    if (!cleaned) continue

    if (buffer && (buffer.length + cleaned.length > 800)) {
      if (buffer.trim().length >= 30) {
        chunks.push({
          text: buffer.trim(),
          headingContext,
          isPriority: false,
        })
      }
      buffer = cleaned
    } else {
      buffer = buffer ? buffer + '\n\n' + cleaned : cleaned
    }
  }

  // 收尾
  if (buffer.trim().length >= 30) {
    chunks.push({
      text: buffer.trim(),
      headingContext,
      isPriority: false,
    })
  }

  return chunks
}

/**
 * 纯文本兜底切分（无标题时）
 */
function fallbackSplit(text: string): NoteChunk[] {
  const cleaned = stripInlineMarkdown(text)
  if (!cleaned) return []

  // 先尝试提取高亮/加粗段落
  const paragraphs = cleaned.split(/\n{2,}/)
  const priorityChunks: NoteChunk[] = []
  const restParagraphs: string[] = []

  for (const para of paragraphs) {
    const trimmed = para.trim()
    if (!trimmed) continue
    if (hasPriorityMarkers(trimmed)) {
      const c = stripInlineMarkdown(trimmed)
      if (c.length >= 20) {
        priorityChunks.push({
          text: c,
          headingContext: '',
          isPriority: true,
        })
      }
    } else {
      restParagraphs.push(trimmed)
    }
  }

  if (priorityChunks.length > 0) {
    return priorityChunks
  }

  // 按长度切分
  return splitByParagraphs(cleaned, '')
}

// ===== 公开 API =====

/**
 * 将一篇笔记的原始 Markdown 正文拆成多个 Chunk
 *
 * @param rawMarkdown 去除 frontmatter 后的 Markdown 正文
 * @returns 可供出题的文本块列表（已去除行内格式）
 */
export function chunkNote(rawMarkdown: string): NoteChunk[] {
  if (!rawMarkdown || !rawMarkdown.trim()) return []

  const sections = splitByHeadings(rawMarkdown)

  // 无标题 → 兜底切分
  if (sections.length <= 1 && !sections[0]?.headingContext) {
    return fallbackSplit(rawMarkdown)
  }

  const allChunks: NoteChunk[] = []

  for (const section of sections) {
    if (!section.text) continue

    // 1. 优先提取高亮/加粗段落
    const priorityChunks = extractPriorityChunks(section)
    if (priorityChunks.length > 0) {
      allChunks.push(...priorityChunks)
      continue
    }

    // 2. 过长段落二次切分
    if (section.text.length > 800) {
      allChunks.push(...splitByParagraphs(section.text, section.headingContext))
    } else {
      const cleaned = stripInlineMarkdown(section.text)
      if (cleaned.length >= 30) {
        allChunks.push({
          text: cleaned,
          headingContext: section.headingContext,
          isPriority: false,
        })
      }
    }
  }

  // 过滤太短的块
  return allChunks.filter((c) => c.text.length >= 30)
}
