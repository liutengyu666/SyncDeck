import type { AIJudgeResult, AIGenerateResult } from '@/types'

interface AIConfig {
  apiKey: string
  baseUrl: string
  model: string
}

/**
 * AI 服务 —— 纯前端直调大模型 API
 *
 * Phase 3 实现，Phase 1/2 使用占位实现和硬编码数据。
 */

// ===== 通用 API 调用 =====

async function callAI(
  config: AIConfig,
  systemPrompt: string,
  userPrompt: string,
  retries = 2,
  temperature = 0.3
): Promise<string> {
  let lastError: Error | null = null

  for (let i = 0; i <= retries; i++) {
    try {
      const baseUrl = config.baseUrl.replace(/\/+$/, '')
      const response = await fetch(`${baseUrl}/v1/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.apiKey}`,
        },
        body: JSON.stringify({
          model: config.model,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
          temperature,
          max_tokens: 2000,
        }),
      })

      if (!response.ok) {
        throw new Error(`AI API Error: ${response.status} ${response.statusText}`)
      }

      const data = await response.json()
      return data.choices?.[0]?.message?.content || ''
    } catch (e) {
      lastError = e as Error
      if (i < retries) {
        // 指数退避
        await new Promise((r) => setTimeout(r, 1000 * Math.pow(2, i)))
      }
    }
  }

  throw lastError || new Error('AI API call failed after retries')
}

// ===== JSON 正则兜底 =====

function extractJSON(text: string): any {
  // 尝试直接解析
  try {
    return JSON.parse(text)
  } catch {
    // fallthrough
  }

  // 尝试从 markdown 代码块中提取
  const codeBlock = text.match(/```(?:json)?\s*\n?([\s\S]*?)```/)
  if (codeBlock) {
    try {
      return JSON.parse(codeBlock[1].trim())
    } catch {
      // fallthrough
    }
  }

  // 尝试找到第一个 { 和最后一个 }
  const braces = text.match(/\{[\s\S]*\}/)
  if (braces) {
    try {
      return JSON.parse(braces[0])
    } catch {
      // fallthrough
    }
  }

  throw new Error('Failed to extract JSON from AI response')
}

// ===== 判分 =====

const JUDGE_SYSTEM_PROMPT = `你是一个严格的复习评分助手。根据用户的答案与标准答案的匹配程度，给出 1-5 分的评分。

评分标准：
- 1 分：完全错误或未作答
- 2 分：只有少部分相关
- 3 分：基本正确但遗漏关键点
- 4 分：大部分正确
- 5 分：完全正确，覆盖所有关键点

你必须只返回 JSON，格式如下：
{"score": 3, "feedback": "答案抓住了核心概念但遗漏了 XX 细节", "matchedPoints": ["关键点1"]}`

export async function judgeAnswer(
  config: AIConfig,
  question: string,
  userAnswer: string,
  referenceAnswer: string
): Promise<AIJudgeResult> {
  const userPrompt = `问题：${question}\n\n参考答案：${referenceAnswer}\n\n用户答案：${userAnswer}`

  const raw = await callAI(config, JUDGE_SYSTEM_PROMPT, userPrompt)
  const parsed = extractJSON(raw)

  return {
    score: Math.max(1, Math.min(5, Math.round(parsed.score || 3))) as 1 | 2 | 3 | 4 | 5,
    feedback: parsed.feedback || '评分完成',
    matchedPoints: Array.isArray(parsed.matchedPoints) ? parsed.matchedPoints : [],
  }
}

// ===== 出题 =====

const GENERATE_SYSTEM_PROMPT = `你是一个闪卡出题专家。根据笔记片段出1道简答题。

## 核心原则：问题必须让人思考，不能让人背诵

针对不同文本类型，出题策略如下：
- 文本是"步骤/列表"→ 追问某一步为什么存在、跳过它会怎样
- 文本是"定义/概念"→ 追问这个概念解决了什么问题、如果不这样会怎样
- 文本是"原因/解释"→ 追问更深层的机制、或换个场景还成立吗
- 文本是"对比表格"→ 追问某个差异的深层原因，不要直接问区别
- 文本是"注意事项/警告"→ 追问违反的后果或实际案例

## 反例（绝对不要这样出）
❌ 文本讲"三次握手步骤"→ 问"三次握手的步骤是什么？"
❌ 文本讲"为什么不是两次"→ 问"为什么需要三次握手？"
❌ 文本讲"UDP特点"→ 问"UDP有哪些特点？"
❌ 文本讲"TCP vs UDP对比表"→ 问"TCP和UDP的区别？"
✅ 问了"为什么第三次握手可以携带数据但前两次不行？"（追问步骤中的特殊点）
✅ 问了"半开连接攻击能通过两次握手完全防范吗？"（追问解释的边界）
✅ 问了"如果视频通话改用TCP，用户体验会发生什么变化？"（追问概念的推论）

## 技术要求
1. 问题措辞本身不能包含答案关键词
2. 答案≤150字，必须在原文中有依据
3. 无独立知识点的纯过渡文本，question 返回 null

## 铁律（违反会导致解析失败）
- 你的完整回复必须是一个裸 JSON 对象，不能有任何前缀、后缀、解释、markdown 标记
- 不要写"好的，这是问题："之类的引导语
- 不要用 \`\`\`json 代码块包裹
- 回复的第一个字符必须是 {，最后一个字符必须是 }

只返回 JSON：
{"q": "问题", "a": "答案"}
{"q": null, "a": ""}`

export async function generateQuestion(
  config: AIConfig,
  noteContent: string
): Promise<AIGenerateResult> {
  const raw = await callAI(config, GENERATE_SYSTEM_PROMPT, noteContent, 2, 0.2)
  let parsed: any
  try {
    parsed = extractJSON(raw)
  } catch (e) {
    console.error('[AI] JSON 解析失败，原始返回值:', raw.slice(0, 500))
    throw e
  }

  // question 为 null 表示 AI 判定此 chunk 无考点，调用方应静默丢弃
  if (parsed.q === null || parsed.q === undefined) {
    return {
      question: null as any,
      answer: '',
      keySentences: [],
      keywords: [],
    }
  }

  // 本地提取关键词，不再消耗 AI Token
  const rawAnswer = parsed.a || noteContent.slice(0, 200)
  const { tokenize } = await import('./scorer')
  const keywords = tokenize(rawAnswer)
    .filter((k: string) => k.length >= 2)
    .slice(0, 5)

  return {
    question: parsed.q || '请概括这段内容',
    answer: rawAnswer,
    keySentences: [],
    keywords,
  }
}

// ===== AI 笔记摘要 =====

const SUMMARY_SYSTEM_PROMPT = `你是一个阅读助手。请用 2-4 个要点总结以下笔记的核心内容（总计 100-200 字）。

规则：
1. 只提取笔记中的核心观点，不添加笔记中没有的信息
2. 语言简洁，不要客套话
3. 以 bullet list 格式输出`

/**
 * 生成笔记的 AI 摘要
 *
 * 失败时返回 null，调用方自行降级处理。
 */
export async function generateSummary(
  config: AIConfig,
  noteContent: string
): Promise<string | null> {
  try {
    const raw = await callAI(config, SUMMARY_SYSTEM_PROMPT, noteContent)
    // 清理可能的多余空白和换行
    const cleaned = raw.trim().replace(/\n{3,}/g, '\n\n')
    return cleaned || null
  } catch (e) {
    console.warn('[AI] 生成摘要失败', e)
    return null
  }
}
