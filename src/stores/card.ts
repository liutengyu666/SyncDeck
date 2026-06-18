import { defineStore } from 'pinia'
import { ref, computed, toRaw } from 'vue'
import type { Card, ReviewResult, SwipeDirection } from '@/types'
import { createFSRSScheduler } from '@/services/fsrs'
import { saveCards, loadAllCards, loadNote, updateCard, removeCard, saveReview } from '@/services/storage'
import { chunkNote } from '@/services/chunker'
import { generateQuestion } from '@/services/ai'
import { useSettingsStore } from '@/stores/settings'

export const useCardStore = defineStore('card', () => {
  // ===== 状态 =====
  const cards = ref<Card[]>([])
  const history = ref<ReviewResult[]>([])
  /** 正在被 AI 处理的卡片 ID 集合（驱动骨架屏） */
  const loadingCardIds = ref<Set<string>>(new Set())
  /** 当前组已复习数（存档点机制） */
  const groupReviewed = ref(0)
  /** 是否展示组间休息提示 */
  const showGroupBreak = ref(false)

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
    await saveCards(cardList || cards.value)
  }

  /** 滑动卡片 */
  function swipeCard(direction: SwipeDirection, result?: ReviewResult) {
    if (cards.value.length === 0) return

    // 存档点预判：先把 break 设好再切卡，避免下一张卡片短暂闪现
    const groupSize = useSettingsStore().settings.cardsPerGroup || 10
    if (groupReviewed.value + 1 >= groupSize) {
      showGroupBreak.value = true
    }

    const [swiped, ...rest] = cards.value
    cards.value = rest

    if (result) {
      history.value.push(result)

      // FSRS 调度：计算卡片的新记忆周期
      const fsrs = createFSRSScheduler()
      const updatedCard = fsrs.schedule(swiped, result.rating)

      // 左滑（遗忘）：重新插入队列末尾
      if (direction === 'left') {
        cards.value.push(updatedCard)
        cards.value.sort((a, b) => a.fsrsState.due - b.fsrsState.due)
      }

      // 异步持久化（fire-and-forget，不阻塞 UI）
      updateCard(updatedCard).catch(console.error)
    }

    groupReviewed.value++
  }

  /** 乐观更新：立即切卡，异步写入存储 */
  async function commitReview(result: ReviewResult) {
    // 后台写入 IndexedDB（fire-and-forget）
    saveReview(result).catch(console.error)
  }

  /** 重置队列（重新加载笔记源后调用） */
  function reset() {
    cards.value = []
    history.value = []
  }

  // ===== JIT 懒加载出题（分块版） =====

  /**
   * 确保笔记都有对应的卡片：每篇笔记先本地按标题/高亮切块，
   * 再为每个 Chunk 创建一张 pending 卡片，同源卡片自动错开 due 日期。
   *
   * - 已有任意卡片（生成或待处理）的笔记 → 跳过
   * - 无卡片的笔记 → 加载 rawBody → chunkNote → N 张 pending 卡片
   *
   * 返回本次新创建的 pending 卡片
   */
  async function ensureCardsForNotes(
    notes: { id: string; fileName: string; path: string }[],
    dailyLimit: number
  ): Promise<Card[]> {
    const existingCards = await loadAllCards()

    // 已有任意卡片的笔记 → 跳过
    const noteIdsWithCards = new Set<string>()
    for (const c of existingCards) {
      if (c.noteId) noteIdsWithCards.add(c.noteId)
    }

    // 已有 pending 卡片直接加入队列（不占 dailyLimit 配额）
    const pendingCards = existingCards.filter((c) => !c.aiGenerated)

    // 需要新建卡片的笔记：完全没有卡片的笔记
    const notesNeedingCards = notes.filter((n) => !noteIdsWithCards.has(n.id))

    const fsrs = createFSRSScheduler()
    const DAY_MS = 24 * 60 * 60 * 1000
    const now = Date.now()
    const allNewCards: Card[] = []

    for (const note of notesNeedingCards) {
      // 达到每日上限 → 停止
      if (allNewCards.length + pendingCards.length >= dailyLimit) break

      try {
        // 加载笔记的原始 Markdown 正文用于分块
        const fullNote = await loadNote(note.id)
        const rawBody = fullNote?.rawBody || ''
        const noteSummary = fullNote?.aiSummary || ''

        // 本地分块
        const chunks = chunkNote(rawBody)

        if (chunks.length === 0) {
          // 分块后没有任何有效 chunk → 跳过这篇笔记
          console.log(`[JIT] 笔记无有效内容，跳过: ${note.fileName}`)
          continue
        }

        // 为每个 chunk 创建一张 pending 卡片，due 日期错开
        for (let i = 0; i < chunks.length; i++) {
          if (allNewCards.length + pendingCards.length >= dailyLimit) break

          const chunk = chunks[i]
          const fsrsState = fsrs.initFSRSState()
          // 同源卡片错开 due：chunk 0 今天，chunk 1 明天，chunk 2 后天...
          fsrsState.due = now + i * DAY_MS

          allNewCards.push({
            id: `card:${note.id}:${i}`,
            noteId: note.id,
            noteFileName: note.fileName,
            notePath: note.path,
            question: '',
            answer: '',
            keywords: [],
            aiGenerated: false,
            fsrsState,
            createdAt: now,
            chunk: chunk.text,
            chunkIndex: i,
            totalChunks: chunks.length,
            chunkHeading: chunk.headingContext || undefined,
            noteSummary,
          })
        }

        if (chunks.length > 0) {
          console.log(
            `[JIT] 笔记分块完成: ${note.fileName} → ${chunks.length} 张卡片`
          )
        }
      } catch (e) {
        console.warn(`[JIT] 笔记分块失败，跳过: ${note.fileName}`, e)
      }
    }

    if (allNewCards.length > 0) {
      await persistCards(allNewCards)
    }

    // 将所有待处理卡片加入队列（按 ID 去重，防止与已有卡片重复）
    const existingIds = new Set(cards.value.map((c) => c.id))
    const allPending = [...pendingCards, ...allNewCards].filter((c) => !existingIds.has(c.id))
    if (allPending.length > 0) {
      cards.value = [...cards.value, ...allPending].sort(
        (a, b) => a.fsrsState.due - b.fsrsState.due
      )
    }

    return allPending
  }

  /**
   * 按需处理一张 pending 卡片：将卡片的 Chunk 文本发给 AI 出题 → 更新 → 持久化
   *
   * - 如果 AI 返回 question: null（chunk 无考点），静默删除卡片
   * - 如果 AI 未配置或调用失败，降级为 chunk 文本首句
   */
  async function processPendingCard(card: Card): Promise<void> {
    // 防御：已处理过或正在处理中
    if (card.aiGenerated || loadingCardIds.value.has(card.id)) return

    loadingCardIds.value = new Set([...loadingCardIds.value, card.id])

    try {
      const settingsStore = useSettingsStore()
      const aiConfigured = !!settingsStore.settings.aiApiKey

      // 加载笔记（用于回填旧卡片缺失的元信息 + 获取 chunk 文本）
      const note = await loadNote(card.noteId)

      // 优先使用卡片的 chunk 文本，否则回退到整篇笔记
      const sourceText = card.chunk || note?.content || ''
      const noteSummary = card.noteSummary || note?.aiSummary || ''
      // 回填旧卡片缺失的元信息字段
      const noteFileName = card.noteFileName || note?.fileName || ''
      const notePath = card.notePath || note?.path || ''

      // 组装 Prompt：只给文件名做语境，不给章节标题（防止 AI 懒到直接改写标题）
      const promptContext = `【所属文件】：${noteFileName}
【片段内容】：
${sourceText}`

      // 🔍 诊断日志：打印发给 AI 的完整内容（截取前 200 字）
      console.log(`[JIT] 发给 AI 的内容（${sourceText.length}字）: ${promptContext.slice(0, 200)}...`)
      console.log(`[JIT] AI 是否配置: ${aiConfigured}, 卡片状态 aiGenerated=${card.aiGenerated}`)

      let question = ''
      let answer = ''
      let keywords: string[] = []

      if (aiConfigured) {
        try {
          const result = await generateQuestion(
            {
              apiKey: settingsStore.settings.aiApiKey,
              baseUrl: settingsStore.settings.aiBaseUrl,
              model: settingsStore.settings.aiModel,
            },
            promptContext
          )

          // AI 判断此 chunk 无考点 → 静默删除
          if (result.question === null || result.question === '') {
            console.log(`[JIT] Chunk 无考点，静默删除: ${card.id}`)
            cards.value = cards.value.filter((c) => c.id !== card.id)
            await removeCard(card.id)
            return
          }

          question = result.question
          answer = result.answer
          keywords = result.keywords || []
          console.log(`[JIT] AI 返回成功: q="${question.slice(0, 60)}..." a="${answer.slice(0, 60)}..."`)
        } catch (e) {
          console.warn(`[JIT] AI 调用异常，降级: ${card.id}`, e)
          // 降级：明确标记为 AI 失败，不把 chunk 原文伪装成题目
          question = '⚠️ AI 出题失败'
          answer = '请在设置页检查 API Key 和网络连接后，删除旧卡片并重新生成。\n\n---\n原始笔记片段：\n' + sourceText.slice(0, 200).trim()
        }
      } else {
        // AI 未配置：保留清晰的状态提示，不用 chunk 原文冒充题目
        question = '⚙️ 请配置 AI API Key'
        answer = '前往「设置 → AI 出题」填写 DeepSeek API Key 后，删除旧卡片重新生成即可自动出题。\n\n---\n笔记片段预览：\n' + sourceText.slice(0, 200).trim()
      }

      const updatedCard: Card = {
        ...toRaw(card),
        question,
        answer,
        keywords,
        noteFileName,
        notePath,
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
      console.log(`[JIT] 卡片已持久化: ${updatedCard.id} aiGenerated=${updatedCard.aiGenerated} q=${updatedCard.question.slice(0, 30)}...`)
    } catch (e) {
      // 外层兜底：持久化失败等极端情况 → 标记为失败，不伪装成正常卡片
      console.warn(`[JIT] 处理卡片致命错误，降级: ${card.id}`, e)
      const sourceText = card.chunk || ''
      const fallbackQuestion = '⚠️ 卡片处理异常'
      const fallbackAnswer = '请删除此卡片后重试。\n\n笔记片段：\n' + sourceText.slice(0, 200).trim()

      const idx = cards.value.findIndex((c) => c.id === card.id)
      if (idx >= 0) {
        cards.value[idx] = {
          ...cards.value[idx],
          question: fallbackQuestion,
          answer: fallbackAnswer,
          aiGenerated: true,
        }
      }
    } finally {
      loadingCardIds.value = new Set(
        [...loadingCardIds.value].filter((id) => id !== card.id)
      )
    }
  }

  // ===== 后台预热任务队列（全局空闲时间执行，不依赖滑动） =====
  let prewarmQueue: Card[] = []
  let activePrewarmCount = 0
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

    prewarmRunning = true

    // 填充队列：取前 batchSize 张未处理卡片
    refillPrewarmQueue()
    const toProcess = prewarmQueue.splice(0, batchSize)
    prewarmQueue = toProcess

    console.log(`[JIT] 启动后台预热，队列 ${toProcess.length} 张卡片`)
    drainPrewarmQueue()
  }

  /** 继续下一组：重置存档点计数器 */
  function continueNextGroup() {
    groupReviewed.value = 0
    showGroupBreak.value = false
  }

  return {
    cards,
    history,
    loadingCardIds,
    groupReviewed,
    showGroupBreak,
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
    continueNextGroup,
  }
})
