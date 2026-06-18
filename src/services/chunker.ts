/**
 * 本地笔记分块器 —— 将一篇 Markdown 笔记按结构拆成多个 Chunk
 *
 * 策略：
 *   1. 按 H2/H3 标题切分
 *   2. 每个 section 作为整体（不暴力拆散），过长则按段落合并
 *   3. 包含高亮/加粗的段落连带前后文一起保留
 *   4. 代码块保护：切分前替换为占位符，防止内部空行被拆散
 */

export interface NoteChunk {
  text: string
  headingContext: string
  isPriority: boolean
}

// ===== 工具函数 =====

/** 去除可能干扰切块的标记，保留加粗、代码等语义格式 */
function stripInlineMarkdown(text: string): string {
  return text
    .replace(/^>\s?/gm, '')
    .replace(/\[!([a-z]+)\][+-]?[^\n]*\n?/gi, '')
    .replace(/\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '')
    .trim()
}

/** 去除标题中的 Markdown 格式标记，仅保留纯文本 */
export function stripHeadingMarkdown(title: string): string {
  return title
    .replace(/\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g, '$1')
    .replace(/\[(.+?)\]\([^)]+\)/g, '$1')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/\*(.+?)\*/g, '$1')
    .replace(/_(.+?)_/g, '$1')
    .replace(/==(.+?)==/g, '$1')
    .replace(/`(.+?)`/g, '$1')
    .replace(/~~(.+?)~~/g, '$1')
    .trim()
}

function hasPriorityMarkers(text: string): boolean {
  return /==[^=]+==/.test(text) || /\*\*[^*]+\*\*/.test(text)
}

function compactLines(text: string): string {
  return text.split('\n').map((l) => l.trim()).filter((l) => l.length > 0).join('\n')
}

// ===== 代码块保护 =====

/**
 * 将 ``` 代码块替换为占位符，防止内部空行被 split(/\n{2,}/) 拆散。
 * 返回 [处理后的文本, 占位符→原文的映射]
 */
function protectCodeBlocks(text: string): [string, Map<string, string>] {
  const map = new Map<string, string>()
  let counter = 0
  const protected_ = text.replace(/```[\s\S]*?```/g, (match) => {
    const placeholder = `__CODEBLOCK_${counter++}__`
    map.set(placeholder, match)
    return placeholder
  })
  return [protected_, map]
}

function restoreCodeBlocks(text: string, map: Map<string, string>): string {
  let result = text
  for (const [placeholder, original] of map) {
    result = result.replace(placeholder, original)
  }
  return result
}

// ===== 核心切分 =====

interface HeadingSection {
  text: string
  headingContext: string
  level: number
}

function splitByHeadings(rawMarkdown: string): HeadingSection[] {
  const lines = rawMarkdown.split('\n')
  const sections: HeadingSection[] = []
  const headingStack: { title: string; level: number }[] = []
  let currentTextLines: string[] = []

  function flushSection() {
    const text = compactLines(currentTextLines.join('\n'))
    if (text.length > 0) {
      sections.push({
        text,
        headingContext: headingStack.length > 0 ? headingStack.map(h => h.title).join(' > ') : '',
        level: headingStack.length > 0 ? headingStack[headingStack.length - 1].level : 0,
      })
    }
    currentTextLines = []
  }

  for (const line of lines) {
    const h2 = line.match(/^##\s+(.+)/)
    const h3 = line.match(/^###\s+(.+)/)
    if (h2) {
      flushSection()
      while (headingStack.length > 0 && headingStack[headingStack.length - 1].level >= 2) headingStack.pop()
      headingStack.push({ title: stripHeadingMarkdown(h2[1].trim()), level: 2 })
    } else if (h3) {
      flushSection()
      while (headingStack.length > 0 && headingStack[headingStack.length - 1].level >= 3) headingStack.pop()
      headingStack.push({ title: stripHeadingMarkdown(h3[1].trim()), level: 3 })
    } else {
      currentTextLines.push(line)
    }
  }
  flushSection()
  return sections
}

/** 将 section 文本转为 chunk，保护代码块不被拆散 */
function sectionToChunks(section: HeadingSection): NoteChunk[] {
  const [protectedText, codeMap] = protectCodeBlocks(section.text)

  // 用 \n{2,} 分段落（代码块已被占位符保护）
  const paragraphs = protectedText.split(/\n{2,}/).map(p => p.trim()).filter(Boolean)

  // 找到优先级段落的下标
  const priorityIndices: number[] = []
  for (let i = 0; i < paragraphs.length; i++) {
    if (hasPriorityMarkers(paragraphs[i])) priorityIndices.push(i)
  }

  // 无优先级段落 → 整段处理
  if (priorityIndices.length === 0) {
    const cleaned = restoreCodeBlocks(stripInlineMarkdown(protectedText), codeMap)
    if (cleaned.length < 80) return []
    // 过长则按 800 字合并段落
    if (cleaned.length > 800) {
      return splitLongText(paragraphs, section.headingContext, codeMap)
    }
    return [{ text: cleaned, headingContext: section.headingContext, isPriority: false }]
  }

  // 有优先级段落 → 每个优先级段落带前后各 1 段作为上下文
  const chunks: NoteChunk[] = []
  const usedIndices = new Set<number>()

  for (const pi of priorityIndices) {
    const start = Math.max(0, pi - 1)
    const end = Math.min(paragraphs.length - 1, pi + 1)
    const contextParas: string[] = []
    for (let j = start; j <= end; j++) {
      if (!usedIndices.has(j)) {
        contextParas.push(paragraphs[j])
        usedIndices.add(j)
      }
    }
    const combined = contextParas.join('\n\n')
    const restored = restoreCodeBlocks(stripInlineMarkdown(combined), codeMap)
    if (restored.length >= 80) {
      chunks.push({ text: restored, headingContext: section.headingContext, isPriority: true })
    }
  }

  // 剩余未被覆盖的段落，作为普通 chunk
  const remaining: string[] = []
  for (let i = 0; i < paragraphs.length; i++) {
    if (!usedIndices.has(i)) remaining.push(paragraphs[i])
  }
  if (remaining.length > 0) {
    const combined = remaining.join('\n\n')
    const restored = restoreCodeBlocks(stripInlineMarkdown(combined), codeMap)
    if (restored.length >= 80) {
      chunks.push({ text: restored, headingContext: section.headingContext, isPriority: false })
    }
  }

  return chunks
}

/** 长文本按段落合并（已保护代码块） */
function splitLongText(paragraphs: string[], headingContext: string, codeMap: Map<string, string>): NoteChunk[] {
  const chunks: NoteChunk[] = []
  let buffer = ''
  for (const para of paragraphs) {
    const cleaned = stripInlineMarkdown(para)
    if (!cleaned) continue
    if (buffer && buffer.length + cleaned.length > 800) {
      if (buffer.length >= 80) {
        chunks.push({ text: restoreCodeBlocks(buffer, codeMap), headingContext, isPriority: false })
      }
      buffer = cleaned
    } else {
      buffer = buffer ? buffer + '\n\n' + cleaned : cleaned
    }
  }
  if (buffer.length >= 80) {
    chunks.push({ text: restoreCodeBlocks(buffer, codeMap), headingContext, isPriority: false })
  }
  return chunks
}

// ===== 公开 API =====

export function chunkNote(rawMarkdown: string): NoteChunk[] {
  if (!rawMarkdown || !rawMarkdown.trim()) return []

  const sections = splitByHeadings(rawMarkdown)

  // 无标题 → 兜底
  if (sections.length <= 1 && !sections[0]?.headingContext) {
    const [protectedText, codeMap] = protectCodeBlocks(rawMarkdown)
    const cleaned = stripInlineMarkdown(protectedText)
    if (cleaned.length < 80) return []
    const paragraphs = cleaned.split(/\n{2,}/).filter(Boolean)
    return splitLongText(paragraphs, '', codeMap)
  }

  const allChunks: NoteChunk[] = []
  for (const section of sections) {
    if (!section.text) continue
    allChunks.push(...sectionToChunks(section))
  }

  return allChunks
}
