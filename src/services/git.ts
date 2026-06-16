/**
 * Git 服务 —— 基于 isomorphic-git 的前端 Git 引擎
 *
 * Phase 1 仅提供占位实现，后续逐步接入实际仓库操作。
 */

import type { NoteSource } from '@/types'

export interface CloneOptions {
  url: string
  token: string
  branch: string
}

/**
 * 克隆仓库到浏览器内存 / IndexedDB
 *
 * TODO: Phase 1 后续接入 isomorphic-git
 */
export async function cloneRepo(opts: CloneOptions): Promise<void> {
  // TODO: 使用 isomorphic-git clone
  // 目前占位：模拟克隆延迟
  console.log('[Git] cloneRepo called with', opts.url)

  return new Promise((resolve) => {
    setTimeout(() => {
      console.log('[Git] clone complete (mock)')
      resolve()
    }, 500)
  })
}

/**
 * 从已克隆的仓库中读取 #review 标签的 Markdown 文件
 *
 * TODO: Phase 1 后续接入 isomorphic-git 读取文件列表
 */
export async function listMarkdownFiles(
  _repoUrl: string,
  _tagFilter: string
): Promise<{ path: string; content: string }[]> {
  // TODO: 实际从 IndexedDB 中读取仓库文件
  console.log('[Git] listMarkdownFiles (mock)')
  return []
}

/**
 * 检查仓库是否有更新
 *
 * TODO: Phase 1 后续接入
 */
export async function checkForUpdates(_repoUrl: string): Promise<boolean> {
  console.log('[Git] checkForUpdates (mock)')
  return false
}

/**
 * 增量拉取更新
 *
 * TODO: Phase 1 后续接入
 */
export async function pullUpdates(_repoUrl: string): Promise<NoteSource[]> {
  console.log('[Git] pullUpdates (mock)')
  return []
}
