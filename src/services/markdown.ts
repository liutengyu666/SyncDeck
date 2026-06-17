import MarkdownIt from 'markdown-it'
import { load as yamlLoad } from 'js-yaml'
import taskLists from 'markdown-it-task-lists'
import markdownItMark from 'markdown-it-mark'
import markdownItKatex from 'markdown-it-katex'
import type { NoteSource } from '@/types'

const md = new MarkdownIt({
  html: true,
  breaks: true,
  linkify: true,
})
  .use(taskLists, { enabled: true })
  .use(markdownItMark)
  .use(markdownItKatex)

/**
 * 预处理 Markdown 文本：双向链接 + 提示块
 * 在 markdown-it 渲染前执行
 */
function preprocessMarkdown(content: string): string {
  // 1. Wikilinks: [[目标笔记]] 或 [[目标笔记|显示文本]]
  content = content.replace(
    /\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g,
    (_, target: string, alias: string) => {
      const display = alias || target
      return `<span class="wikilink" data-target="${target.trim()}">${display.trim()}</span>`
    }
  )

  // 2. Callouts: > [!type] 标题\n> 内容行
  // 🌟 负向先行断言：匹配直到空行或下一个 Callout，完美包容 Obsidian"懒惰块引用"
  //    (?!\r?\n\r?\n|^>\s*\[!) 逐字符检查：不消耗，只是"往前看一眼"
  //    确保不会在行尾提前截断（$ 在 gm 模式下匹配行尾而非文末）
  const calloutRegex = /^>\s*\[!(.*?)\](.*?)\r?\n((?:(?!\r?\n\r?\n|^>\s*\[!)[\s\S])*)/gm

  content = content.replace(
    calloutRegex,
    (_, typeStr: string, titleStr: string, bodyStr: string) => {
      const type = (typeStr.trim() || 'info').toLowerCase()

      // 剔除标题中用户习惯性加上的 # 前缀
      let title = titleStr.trim().replace(/^#+\s*/, '')
      if (!title) {
        title = type.charAt(0).toUpperCase() + type.slice(1)
      }

      // 清除正文行首可能存在的 > 引用标记（兼容写了 > 和没写 > 的行）
      const innerText = bodyStr.replace(/^>\s?/gm, '')

      // 提前渲染：标题用 renderInline（单行 inline），正文用 render（多段落块）
      const titleHtml = md.renderInline(title)
      const innerHtml = md.render(innerText)

      // 紧凑拼接，末尾 \n\n 防止吞噬后续正常段落
      return `<div class="callout callout-${type}"><div class="callout-title">${titleHtml}</div><div class="callout-content">${innerHtml}</div></div>\n\n`
    }
  )

  return content
}

/**
 * 渲染 Markdown 为 HTML（卡片背面/笔记详情共用）
 */
export function renderMarkdown(content: string): string {
  const processed = preprocessMarkdown(content)
  return md.render(processed)
}

// ===== 以下为 Markdown → NoteSource 解析工具 =====

/**
 * 解析 YAML frontmatter 块（--- 包裹）
 */
function parseFrontmatter(content: string): {
  frontmatter: Record<string, any>
  body: string
} {
  const match = content.match(/^---\s*\n([\s\S]*?)\n---\s*\n?/)
  if (!match) return { frontmatter: {}, body: content }

  const body = content.slice(match[0].length)

  try {
    const result = yamlLoad(match[1])
    const frontmatter = typeof result === 'object' && result !== null ? result as Record<string, any> : {}
    return { frontmatter, body }
  } catch {
    // 解析失败时返回空 frontmatter，不丢失正文
    return { frontmatter: {}, body }
  }
}

/**
 * 去除 HTML 标签，返回纯文本
 */
export function stripHtml(html: string): string {
  return html.replace(/<[^>]*>/g, '').trim()
}

/**
 * 单篇 Markdown → NoteSource
 */
export function parseMarkdownNote(
  raw: string,
  filePath: string,
  repoName?: string
): NoteSource {
  const { frontmatter, body } = parseFrontmatter(raw)
  const html = renderMarkdown(body)
  const plainText = stripHtml(html)
  const fileName = filePath.split('/').pop() || filePath

  return {
    id: `${repoName || 'local'}:${filePath}`,
    path: filePath,
    fileName,
    content: plainText,
    rawBody: body,
    frontmatter,
    repoName,
  }
}

/**
 * 批量解析 Markdown 文件
 */
export function parseBatch(
  files: { path: string; content: string; repoName?: string }[]
): NoteSource[] {
  return files.map((f) => parseMarkdownNote(f.content, f.path, f.repoName))
}
