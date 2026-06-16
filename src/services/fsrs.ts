import type { Card, FSRSState, ReviewRating } from '@/types'

/**
 * FSRS 简易调度器
 *
 * 当前阶段仅实现状态占位和评分 → 下次复习时间的计算。
 * 未来引入 fsrs.js 后替换具体计算方法。
 */

interface FSRSParams {
  /** 请求保留率（默认 0.9 = 希望 90% 概率记住） */
  requestRetention: number
  /** 最大间隔（天） */
  maximumInterval: number
  /** 初始稳定性 */
  initialStability: number
}

const DEFAULT_PARAMS: FSRSParams = {
  requestRetention: 0.9,
  maximumInterval: 36500,
  initialStability: 1,
}

export function createFSRSScheduler(params: Partial<FSRSParams> = {}) {
  const p = { ...DEFAULT_PARAMS, ...params }

  /**
   * 基于评分计算下一次复习信息
   *
   * 1-5 分映射：
   *   1 = 完全忘记  → stability 重置，状态进入 relearning
   *   2 = 记得部分  → stability * 0.5
   *   3 = 记得一般  → stability * 1.2
   *   4 = 记得大部分 → stability * 1.8
   *   5 = 完全掌握  → stability * 2.5
   */
  function schedule(card: Card, rating: ReviewRating): Card {
    const now = Date.now()
    const state = card.fsrsState

    const factorMap: Record<ReviewRating, number> = {
      1: 0.3,
      2: 0.6,
      3: 1.2,
      4: 1.8,
      5: 2.5,
    }

    const factor = factorMap[rating]
    let newStability: number
    let newState: FSRSState['state']
    let intervalDays: number

    if (rating <= 1) {
      // 完全忘记：重置
      newStability = p.initialStability * 0.5
      newState = 'relearning'
      intervalDays = 0.05 // ~1 小时后重新出现
    } else if (rating === 2) {
      newStability = Math.max(state.stability * factor, 0.1)
      newState = 'learning'
      intervalDays = Math.min(1, newStability)
    } else {
      newStability = Math.min(
        state.stability * factor,
        p.maximumInterval
      )
      newState = state.state === 'new' ? 'learning' : 'review'
      intervalDays = newStability * (1 / p.requestRetention)
    }

    const due = now + intervalDays * 24 * 60 * 60 * 1000

    const updated: Card = {
      ...card,
      fsrsState: {
        stability: newStability,
        difficulty: Math.max(
          0,
          Math.min(1, state.difficulty + (3 - rating) * 0.1)
        ),
        due,
        reps: state.reps + 1,
        state: newState,
        lastReview: now,
      },
    }

    return updated
  }

  /**
   * 初始化新卡片的 FSRS 状态
   */
  function initFSRSState(): FSRSState {
    return {
      stability: p.initialStability,
      difficulty: 0.3,
      due: Date.now(),
      reps: 0,
      state: 'new',
    }
  }

  return { schedule, initFSRSState }
}
