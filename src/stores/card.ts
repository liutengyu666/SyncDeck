import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import type { Card, ReviewResult, SwipeDirection } from '@/types'
import { createFSRSScheduler } from '@/services/fsrs'

export const useCardStore = defineStore('card', () => {
  // ===== 状态 =====
  const cards = ref<Card[]>([])
  const history = ref<ReviewResult[]>([])
  /** 正在被 AI 处理的卡片 ID 集合（驱动骨架屏） */
  const loadingCardIds = ref<Set<string>>(new Set())

  // ===== 计算属性 =====
  /** 当前可见的卡片（Top 4，懒加载渲染） */
  const visibleCards = computed(() => cards.value.slice(0, 4))

  /** 当前活跃卡片 */
  const currentCard = computed<Card | null>(() =>
    cards.value.length > 0 ? cards.value[0] : null
  )

  /** 剩余卡片数 */
  const remaining = computed(() => cards.value.length)

  /** 今日已复习数 */
  const reviewedToday = computed(() => {
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    const start = today.getTime()
    return history.value.filter((r) => r.timestamp >= start).length
  })

  /** 总复习次数 */
  const totalReviewed = computed(() => history.value.length)

  /** 连续复习天数（从今天往回数） */
  const streak = computed(() => {
    if (history.value.length === 0) return 0

    // 收集所有有复习的日期（按天去重）
    const reviewDays = new Set<string>()
    for (const r of history.value) {
      const d = new Date(r.timestamp)
      reviewDays.add(`${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`)
    }

    // 从今天开始往回检查连续天数
    let count = 0
    const now = new Date()
    for (let i = 0; i < 365; i++) {
      const check = new Date(now)
      check.setDate(check.getDate() - i)
      const key = `${check.getFullYear()}-${check.getMonth()}-${check.getDate()}`
      if (reviewDays.has(key)) {
        count++
      } else if (i === 0) {
        // 今天还没复习，从昨天开始算
        continue
      } else {
        break
      }
    }
    return count
  })

  /** 掌握率（评分 >= 3 的占比） */
  const retentionRate = computed(() => {
    if (history.value.length === 0) return 0
    const mastered = history.value.filter((r) => r.rating >= 3).length
    return Math.round((mastered / history.value.length) * 100)
  })

  // ===== 动作 =====

  /** 加载卡片队列 */
  function loadCards(newCards: Card[]) {
    cards.value = newCards.sort((a, b) => a.fsrsState.due - b.fsrsState.due)
  }

  /** 批量追加卡片（AI 生成等场景） */
  function addCards(newCards: Card[]) {
    cards.value.push(...newCards)
    cards.value.sort((a, b) => a.fsrsState.due - b.fsrsState.due)
  }

  /** 持久化卡片到 IndexedDB */
  async function persistCards(cardList?: Card[]) {
    const { saveCards } = await import('@/services/storage')
    await saveCards(cardList || cards.value)
  }

  /** 滑动卡片 */
  function swipeCard(direction: SwipeDirection, result?: ReviewResult) {
    if (cards.value.length === 0) return

    const [swiped, ...rest] = cards.value
    cards.value = rest

    if (result) {
      history.value.push(result)

      // 修复：无论左右划，都必须根据 FSRS 计算并更新卡片的新记忆周期
      const fsrs = createFSRSScheduler()
      const updatedCard = fsrs.schedule(swiped, result.rating)

      // 左滑（遗忘）：重新插入今天队列的较后位置
      if (direction === 'left') {
        cards.value.push(updatedCard)
        cards.value.sort((a, b) => a.fsrsState.due - b.fsrsState.due)
      }

      // 修复：异步持久化卡片的最新 FSRS 状态到 IndexedDB
      import('@/services/storage').then(({ updateCard }) => {
        updateCard(updatedCard).catch(console.error)
      })
    }
  }

  /** 乐观更新：立即切卡，异步写入存储 */
  async function commitReview(result: ReviewResult) {
    const { saveReview } = await import('@/services/storage')
    // 后台写入 IndexedDB（fire-and-forget）
    saveReview(result).catch(console.error)
  }

  /** 重置队列（重新加载笔记源后调用） */
  function reset() {
    cards.value = []
    history.value = []
  }

  // ===== JIT 懒加载出题 =====

  /**
   * 确保笔记都有对应的卡片（未 AI 处理的卡片标记为 aiGenerated: false）
   *
   * - 已存在 AI 生成卡片（aiGenerated: true）的笔记 → 跳过
   * - 存在但 aiGenerated: false 的卡片 → 视为待处理，加入队列
   * - 完全无卡片的笔记 → 创建 pending 卡片，受 dailyLimit 限制
   *
   * 返回本次新创建的 pending 卡片
   */
  async function ensureCardsForNotes(
    notes: { id: string; fileName: string }[],
    dailyLimit: number
  ): Promise<Card[]> {
    const { loadAllCards } = await import('@/services/storage')

    const existingCards = await loadAllCards()

    // 分离已有 AI 卡片、已有 pending 卡片、和完全无卡片的笔记
    const hasGeneratedCard = new Set<string>()
    const hasPendingCard = new Set<string>()

    for (const c of existingCards) {
      if (c.aiGenerated) {
        hasGeneratedCard.add(c.noteId)
      } else if (c.noteId) {
        hasPendingCard.add(c.noteId)
      }
    }

    // pending 卡片直接加入队列（不占 dailyLimit 配额，因为已经创建过了）
    const pendingCards = existingCards.filter((c) => !c.aiGenerated)

    // 需要新建卡片的笔记：既没有 generated 也没有 pending 的笔记
    const notesNeedingCards = notes.filter(
      (n) => !hasGeneratedCard.has(n.id) && !hasPendingCard.has(n.id)
    )

    // 每日新卡上限
    const quota = Math.max(0, dailyLimit - pendingCards.length)
    const toProcess = notesNeedingCards.slice(0, Math.max(0, quota))

    const fsrs = createFSRSScheduler()
    const newCards: Card[] = toProcess.map((note) => ({
      id: `card:${note.id}`,
      noteId: note.id,
      noteFileName: note.fileName,
      question: '',
      answer: '',
      keywords: [],
      aiGenerated: false,
      fsrsState: fsrs.initFSRSState(),
      createdAt: Date.now(),
    }))

    if (newCards.length > 0) {
      await persistCards(newCards)
    }

    // 将所有待处理卡片加入队列
    const allPending = [...pendingCards, ...newCards]
    if (allPending.length > 0) {
      cards.value = [...cards.value, ...allPending].sort(
        (a, b) => a.fsrsState.due - b.fsrsState.due
      )
    }

    return allPending
  }

  /**
   * 按需处理一张 pending 卡片：调用 AI 出题 → 更新卡片 → 持久化
   *
   * 如果 AI 未配置或调用失败，自动降级为笔记首行/摘要卡片
   */
  async function processPendingCard(card: Card): Promise<void> {
    // 防御：已处理过或正在处理中
    if (card.aiGenerated || loadingCardIds.value.has(card.id)) return

    loadingCardIds.value = new Set([...loadingCardIds.value, card.id])

    try {
      const { useSettingsStore } = await import('@/stores/settings')
      const { loadNote, updateCard } = await import('@/services/storage')
      const settingsStore = useSettingsStore()
      const aiConfigured = !!settingsStore.settings.aiApiKey

      const note = await loadNote(card.noteId)
      if (!note) throw new Error(`笔记不存在: ${card.noteId}`)

      let question = ''
      let answer = ''
      let keywords: string[] = []
      let highlightSnippet = ''
      let noteSummary = note.aiSummary || ''

      if (aiConfigured) {
        try {
          const { generateQuestion } = await import('@/services/ai')
          const result = await generateQuestion(
            {
              apiKey: settingsStore.settings.aiApiKey,
              baseUrl: settingsStore.settings.aiBaseUrl,
              model: settingsStore.settings.aiModel,
            },
            note.content
          )
          question = result.question
          answer = result.answer
          keywords = result.keywords || []
          highlightSnippet = result.keySentences?.[0]?.slice(0, 120) || ''
        } catch (e) {
          console.warn(`[JIT] AI 出题失败，降级为笔记摘录: ${card.id}`, e)
          const firstLine = note.content.split('\n')[0]?.trim()
          question = firstLine || note.fileName.replace('.md', '')
          answer = note.content.slice(0, 300).trim()
        }
      } else {
        const firstLine = note.content.split('\n')[0]?.trim()
        question = firstLine || note.fileName.replace('.md', '')
        answer = note.content.slice(0, 300).trim()
      }

      const updatedCard: Card = {
        ...card,
        question,
        answer,
        keywords,
        highlightSnippet,
        noteSummary,
        aiGenerated: true,
      }

      // 原地更新队列中的卡片（可能已被滑动移除，idx = -1）
      const idx = cards.value.findIndex((c) => c.id === card.id)
      if (idx >= 0) {
        cards.value[idx] = updatedCard
      }

      // 始终持久化，防止用户快速滑动导致 AI 结果丢失
      await updateCard(updatedCard)
    } catch (e) {
      console.warn(`[JIT] 处理卡片失败: ${card.id}`, e)
    } finally {
      loadingCardIds.value = new Set(
        [...loadingCardIds.value].filter((id) => id !== card.id)
      )
    }
  }

  // ===== 后台预热任务队列（全局空闲时间执行，不依赖滑动） =====
  let prewarmQueue: Card[] = []
  let activePrewarmCount = 0
  let prewarmBatchSize = 10
  let prewarmRunning = false
  const MAX_PREWARM_CONCURRENCY = 1

  function drainPrewarmQueue() {
    if (!prewarmRunning) return

    while (activePrewarmCount < MAX_PREWARM_CONCURRENCY && prewarmQueue.length > 0) {
      const card = prewarmQueue.shift()!
      if (card.aiGenerated || loadingCardIds.value.has(card.id)) continue

      activePrewarmCount++
      processPendingCard(card)
        .catch((e) => console.warn(`[JIT] 预热失败: ${card.id}`, e))
        .finally(() => {
          activePrewarmCount--
          // 处理完一张后，延迟 500ms 再处理下一张，避免 API 突发
          setTimeout(() => drainPrewarmQueue(), 500)
        })
    }

    // 队列为空且无活跃任务 → 结束本轮预热
    if (activePrewarmCount === 0 && prewarmQueue.length === 0) {
      prewarmRunning = false
      console.log('[JIT] 后台预热队列已清空')
    }
  }

  /** 重新填充队列（从 cards 中挑选所有未处理的 pending 卡片） */
  function refillPrewarmQueue() {
    const pending = cards.value.filter(
      (c) => !c.aiGenerated && !loadingCardIds.value.has(c.id)
    )
    for (const card of pending) {
      if (!prewarmQueue.find((c) => c.id === card.id)) {
        prewarmQueue.push(card)
      }
    }
  }

  /**
   * 启动后台预热：在全局空闲时，不阻塞 UI 地处理待出题卡片。
   *
   * 由 ReviewView onMounted 调用一次即可，不依赖滑动事件。
   * 最多处理 batchSize 张（默认 10），并发 1，间隔 500ms。
   */
  function startBackgroundPrewarm(batchSize = 10): void {
    if (prewarmRunning) return

    prewarmBatchSize = batchSize
    prewarmRunning = true

    // 填充队列：取前 batchSize 张未处理卡片
    refillPrewarmQueue()
    const toProcess = prewarmQueue.splice(0, batchSize)
    prewarmQueue = toProcess

    console.log(`[JIT] 启动后台预热，队列 ${toProcess.length} 张卡片`)
    drainPrewarmQueue()
  }

  return {
    cards,
    history,
    loadingCardIds,
    visibleCards,
    currentCard,
    remaining,
    reviewedToday,
    totalReviewed,
    streak,
    retentionRate,
    loadCards,
    addCards,
    persistCards,
    swipeCard,
    commitReview,
    reset,
    ensureCardsForNotes,
    processPendingCard,
    startBackgroundPrewarm,
  }
})
