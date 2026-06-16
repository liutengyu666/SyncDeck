/**
 * Git 服务 —— 基于 GitHub REST API 的远程仓库集成
 *
 * 使用 GitHub Contents API 拉取仓库中的 Markdown 笔记，无需完整 git clone。
 */

import { parseBatch } from './markdown'
import type { NoteSource } from '@/types'

export interface CloneOptions {
  url: string
  token: string
  branch: string
  notePath: string
}

interface GitHubContent {
  name: string
  path: string
  type: 'file' | 'dir'
  download_url: string | null
}

/**
 * 从 GitHub URL 解析 owner/repo
 * 支持格式: https://github.com/owner/repo 或 owner/repo
 */
function parseRepo(url: string): { owner: string; repo: string } | null {
  const cleaned = url.replace(/^https?:\/\/github\.com\//, '').replace(/\.git$/, '').replace(/\/$/, '')
  const parts = cleaned.split('/')
  if (parts.length >= 2) {
    return { owner: parts[0], repo: parts[1] }
  }
  return null
}

/**
 * GitHub API 请求封装
 */
async function githubAPI(
  token: string,
  path: string,
  options: RequestInit = {}
): Promise<any> {
  const baseUrl = 'https://api.github.com'
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      ...options.headers,
    },
  })

  if (!response.ok) {
    throw new Error(`GitHub API ${response.status}: ${response.statusText}`)
  }

  return response.json()
}

/**
 * 递归获取仓库目录下所有 .md 文件
 */
async function listMdFiles(
  token: string,
  owner: string,
  repo: string,
  branch: string,
  notePath: string
): Promise<GitHubContent[]> {
  const allFiles: GitHubContent[] = []

  async function walk(dirPath: string) {
    const contents: GitHubContent[] = await githubAPI(
      token,
      `/repos/${owner}/${repo}/contents/${dirPath}?ref=${branch}`
    )

    // API 可能返回单个文件或数组
    const items = Array.isArray(contents) ? contents : [contents]

    for (const item of items) {
      if (item.type === 'file' && item.name.endsWith('.md')) {
        allFiles.push(item)
      } else if (item.type === 'dir' && !item.name.startsWith('.')) {
        await walk(item.path)
      }
    }
  }

  await walk(notePath || '')
  return allFiles
}

/**
 * 下载单个文件的原始内容
 */
async function fetchRawContent(
  token: string,
  file: GitHubContent,
  owner: string,
  repo: string
): Promise<string> {
  if (file.download_url) {
    const response = await fetch(file.download_url, {
      headers: { Authorization: `Bearer ${token}` },
    })
    if (!response.ok) {
      throw new Error(`Failed to download ${file.path}: ${response.status}`)
    }
    return response.text()
  }

  // fallback: use contents API (base64 encoded)
  const data = await githubAPI(token, `/repos/${owner}/${repo}/contents/${file.path}`)
  if (data.content && data.encoding === 'base64') {
    return atob(data.content)
  }

  throw new Error(`Cannot read content for ${file.path}`)
}

/**
 * 从 GitHub 仓库拉取笔记并解析
 *
 * 返回解析后的 NoteSource 列表，同时会持久化到 IndexedDB。
 */
export async function cloneRepo(opts: CloneOptions): Promise<NoteSource[]> {
  const parsed = parseRepo(opts.url)
  if (!parsed) {
    throw new Error(`无法解析仓库 URL: ${opts.url}。支持格式: https://github.com/owner/repo`)
  }

  const { owner, repo } = parsed

  console.log(`[Git] 扫描 ${owner}/${repo} (分支: ${opts.branch}, 路径: ${opts.notePath || '/'})`)

  // 1. 列出所有 .md 文件
  const mdFiles = await listMdFiles(opts.token, owner, repo, opts.branch, opts.notePath || '')

  if (mdFiles.length === 0) {
    console.log('[Git] 未找到 .md 文件')
    return []
  }

  console.log(`[Git] 找到 ${mdFiles.length} 个 .md 文件，正在下载...`)

  // 2. 下载每个文件内容（限制并发避免 rate limit）
  const CONCURRENCY = 3
  const files: { path: string; content: string }[] = []

  for (let i = 0; i < mdFiles.length; i += CONCURRENCY) {
    const batch = mdFiles.slice(i, i + CONCURRENCY)
    const results = await Promise.allSettled(
      batch.map(async (f) => {
        const content = await fetchRawContent(opts.token, f, owner, repo)
        return { path: f.path, content }
      })
    )

    for (const r of results) {
      if (r.status === 'fulfilled') {
        files.push(r.value)
      } else {
        console.warn('[Git] 下载失败:', r.reason)
      }
    }
  }

  console.log(`[Git] 成功下载 ${files.length}/${mdFiles.length} 个文件`)

  if (files.length === 0) return []

  // 3. 解析并持久化
  const repoName = `${owner}/${repo}`
  const notes = parseBatch(files.map((f) => ({ ...f, repoName })))

  const { saveNotes } = await import('./storage')
  await saveNotes(notes)

  return notes
}

/**
 * 检查远程仓库是否有更新（通过比较默认分支 HEAD SHA）
 */
export async function checkForUpdates(
  url: string,
  token: string,
  branch: string
): Promise<{ hasUpdate: boolean; latestSha: string } | null> {
  const parsed = parseRepo(url)
  if (!parsed) return null

  try {
    const ref = await githubAPI(
      token,
      `/repos/${parsed.owner}/${parsed.repo}/git/refs/heads/${branch}`
    )
    return {
      hasUpdate: true, // 简化: 只要远程存在就认为有更新可能
      latestSha: ref.object?.sha || '',
    }
  } catch {
    return null
  }
}
