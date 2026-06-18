import localForage from 'localforage'
import { toRaw } from 'vue'
import type { Card, ReviewResult, NoteSource } from '@/types'

// ===== 初始化存储实例 =====

const cardStore = localForage.createInstance({ name: 'syncedeck-cards' })
const noteStore = localForage.createInstance({ name: 'syncedeck-notes' })
const reviewStore = localForage.createInstance({ name: 'syncedeck-reviews' })

// ===== 卡片存储 =====

export async function saveCards(cards: Card[]): Promise<void> {
  for (const card of cards) {
    await cardStore.setItem(card.id, toRaw(card))
  }
}

export async function loadAllCards(): Promise<Card[]> {
  const cards: Card[] = []
  await cardStore.iterate<Card, void>((value) => {
    cards.push(value)
  })
  return cards.sort((a, b) => a.fsrsState.due - b.fsrsState.due)
}

export async function updateCard(card: Card): Promise<void> {
  await cardStore.setItem(card.id, toRaw(card))
}

export async function removeCard(id: string): Promise<void> {
  await cardStore.removeItem(id)
}

/** 根据 noteId 查找已存在的卡片（1 note → 1 card） */
export async function findCardByNoteId(noteId: string): Promise<Card | null> {
  let result: Card | null = null
  await cardStore.iterate<Card, void>((card) => {
    if (card.noteId === noteId) result = card
  })
  return result
}

// ===== 笔记源存储 =====

export async function saveNotes(notes: NoteSource[]): Promise<void> {
  for (const note of notes) {
    await noteStore.setItem(note.id, note)
  }
}

export async function loadAllNotes(): Promise<NoteSource[]> {
  const notes: NoteSource[] = []
  await noteStore.iterate<NoteSource, void>((value) => {
    notes.push(value)
  })
  return notes
}

/** 轻量加载：仅包含文件树所需字段，不加载 content/rawBody */
export interface NoteTreeItem {
  id: string
  path: string
  fileName: string
  repoName?: string
  lastModified?: number
}

export async function loadNotesTree(): Promise<NoteTreeItem[]> {
  const items: NoteTreeItem[] = []
  await noteStore.iterate<NoteSource, void>((value) => {
    items.push({
      id: value.id,
      path: value.path,
      fileName: value.fileName,
      repoName: value.repoName,
      lastModified: value.lastModified,
    })
  })
  return items
}

/** 按 ID 加载单篇笔记 */
export async function loadNote(id: string): Promise<NoteSource | null> {
  return noteStore.getItem<NoteSource>(id)
}

// ===== 复习记录存储 =====

export async function saveReview(result: ReviewResult): Promise<void> {
  const key = `${result.cardId}:${result.timestamp}`
  await reviewStore.setItem(key, result)
}

export async function loadAllReviews(): Promise<ReviewResult[]> {
  const reviews: ReviewResult[] = []
  await reviewStore.iterate<ReviewResult, void>((value) => {
    reviews.push(value)
  })
  return reviews.sort((a, b) => b.timestamp - a.timestamp)
}

// ===== 删除 =====

/** 批量删除笔记（以及关联的卡片） */
export async function removeNotes(ids: string[]): Promise<void> {
  for (const id of ids) {
    await noteStore.removeItem(id)
    // 同步删除关联卡片：卡片 ID 格式为 card-{noteId}-{index}
    // 遍历卡片存储，删除 noteId 匹配的卡片
    await cardStore.iterate<{ noteId?: string }, void>((card, key) => {
      if (card.noteId && ids.includes(card.noteId)) {
        cardStore.removeItem(key)
      }
    })
  }
}

export async function clearAll(): Promise<void> {
  await cardStore.clear()
  await noteStore.clear()
  await reviewStore.clear()
}

/** 仅清除卡片和复习记录，保留笔记 */
export async function clearCardsAndReviews(): Promise<void> {
  await cardStore.clear()
  await reviewStore.clear()
  // 同步重置 Pinia 内存状态，防止跨路由的 store 单例保留旧数据
  try {
    const { useCardStore } = await import('@/stores/card')
    useCardStore().reset()
  } catch {
    // 循环依赖保护：静默失败
  }
}
