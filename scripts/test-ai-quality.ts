/**
 * AI 出题质量测试脚本
 *
 * 用法：npx tsx scripts/test-ai-quality.ts
 * 需要先设置环境变量：DEEPSEEK_API_KEY
 *
 * 用一篇真实笔记跑分块→AI 完整链路，打印每一步的输入输出。
 */

// ===== 模拟一篇典型笔记（包含标题层级、callout、加粗、列表等） =====
const SAMPLE_NOTE = `## TCP 三次握手

TCP 建立连接需要经过**三次握手**，这是为了确保通信双方都能正常收发数据。
如果不经过三次握手，通信双方无法确认彼此的收发能力。

> [!summary] 三次握手核心要点
> 三次握手的本质是通过三次报文交换，确认双方的收发能力。

### 握手过程

第一次：客户端发送 SYN 报文，进入 SYN_SENT 状态。
第二次：服务端回复 SYN-ACK 报文，进入 SYN_RCVD 状态。
第三次：客户端回复 ACK 报文，双方进入 ESTABLISHED 状态。

==关键点==：第三次握手可以携带数据，前两次不行。这是因为前两次握手时连接尚未建立，携带数据没有意义。

### 为什么不是两次？

如果只有两次握手，服务端无法确认客户端的接收能力是否正常。
考虑一种情况：客户端发送的 SYN 报文在网络中滞留了很久，
客户端已经放弃连接，但服务端收到后回复 SYN-ACK 并分配资源——这就是**半开连接攻击**的雏形。

> [!warning] 安全风险
> SYN Flood 攻击正是利用了两次握手的缺陷，通过发送大量伪造的 SYN 报文耗尽服务端资源。

\`\`\`python
# 模拟服务端处理连接请求
def handle_connection(syn_packet):
    # 分配资源前应先验证客户端真实性
    if not validate_client(syn_packet.source_ip):
        return

    connection = allocate_buffer()
    send_syn_ack(connection, syn_packet)

    # 等待 ACK 确认
    ack = wait_for_ack(connection, timeout=30)
    if ack is None:
        release_buffer(connection)
\`\`\`

## UDP 协议

UDP 是无连接的传输层协议，不保证可靠交付。它的==最大优势是低延迟==，
适合视频通话、在线游戏等实时场景。

UDP 报文头部只有 8 字节（TCP 需要 20 字节），没有拥塞控制。
这意味着 UDP 不会因为网络拥塞而降低发送速率。

### TCP vs UDP 对比

| 特性 | TCP | UDP |
|------|-----|-----|
| 连接 | 面向连接 | 无连接 |
| 可靠性 | 可靠 | 不可靠 |
| 速度 | 较慢 | 较快 |
| 适用场景 | 文件传输、网页 | 视频、游戏 |

TCP 适用于需要数据完整性的场景，而 UDP 则优先保证实时性。
`

// ===== 复制 chunker 核心逻辑（避免模块导入问题） =====

interface NoteChunk {
  text: string
  headingContext: string
  isPriority: boolean
}

function stripInlineMarkdown(text: string): string {
  return text
    .replace(/^>\s?/gm, '')
    .replace(/\[!([a-z]+)\][+-]?[^\n]*\n?/gi, '')
    .replace(/\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '')
    .trim()
}

function hasPriorityMarkers(text: string): boolean {
  return /==[^=]+==/.test(text) || /\*\*[^*]+\*\*/.test(text)
}

function compactLines(text: string): string {
  return text.split('\n').map((l) => l.trim()).filter((l) => l.length > 0).join('\n')
}

// 代码块保护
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
  for (const [placeholder, original] of map) { result = result.replace(placeholder, original) }
  return result
}

function splitByHeadings(rawMarkdown: string) {
  const lines = rawMarkdown.split('\n')
  const sections: { text: string; headingContext: string; level: number }[] = []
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
      headingStack.push({ title: h2[1].trim(), level: 2 })
    } else if (h3) {
      flushSection()
      while (headingStack.length > 0 && headingStack[headingStack.length - 1].level >= 3) headingStack.pop()
      headingStack.push({ title: h3[1].trim(), level: 3 })
    } else {
      currentTextLines.push(line)
    }
  }
  flushSection()
  return sections
}

function sectionToChunks(section: { text: string; headingContext: string }): NoteChunk[] {
  const [protectedText, codeMap] = protectCodeBlocks(section.text)
  const paragraphs = protectedText.split(/\n{2,}/).map((p: string) => p.trim()).filter(Boolean)

  const priorityIndices: number[] = []
  for (let i = 0; i < paragraphs.length; i++) {
    if (hasPriorityMarkers(paragraphs[i])) priorityIndices.push(i)
  }

  if (priorityIndices.length === 0) {
    const cleaned = restoreCodeBlocks(stripInlineMarkdown(protectedText), codeMap)
    if (cleaned.length < 80) return []
    return [{ text: cleaned, headingContext: section.headingContext, isPriority: false }]
  }

  const chunks: NoteChunk[] = []
  const usedIndices = new Set<number>()
  for (const pi of priorityIndices) {
    const start = Math.max(0, pi - 1)
    const end = Math.min(paragraphs.length - 1, pi + 1)
    const contextParas: string[] = []
    for (let j = start; j <= end; j++) {
      if (!usedIndices.has(j)) { contextParas.push(paragraphs[j]); usedIndices.add(j) }
    }
    const combined = contextParas.join('\n\n')
    const restored = restoreCodeBlocks(stripInlineMarkdown(combined), codeMap)
    if (restored.length >= 80) {
      chunks.push({ text: restored, headingContext: section.headingContext, isPriority: true })
    }
  }
  return chunks
}

function chunkNote(rawMarkdown: string): NoteChunk[] {
  if (!rawMarkdown || !rawMarkdown.trim()) return []
  const sections = splitByHeadings(rawMarkdown)
  const allChunks: NoteChunk[] = []
  for (const section of sections) {
    if (!section.text) continue
    allChunks.push(...sectionToChunks(section))
  }
  return allChunks
}

// ===== AI Prompt（与 src/services/ai.ts 同步） =====
const SYSTEM_PROMPT = `你是一个闪卡出题专家。根据笔记片段出1道简答题。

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

// ===== 主流程 =====
async function main() {
  const apiKey = process.env.DEEPSEEK_API_KEY || ''
  if (!apiKey) {
    console.log('⚠️  未设置 DEEPSEEK_API_KEY 环境变量')
    console.log('   用法: $env:DEEPSEEK_API_KEY="sk-xxx"; npx tsx scripts/test-ai-quality.ts')
    console.log()
    console.log('=== 仅展示分块结果（跳过 AI 调用） ===\n')
  }

  console.log('=== 原始笔记 ===')
  console.log(SAMPLE_NOTE)
  console.log('\n' + '='.repeat(60) + '\n')

  const chunks = chunkNote(SAMPLE_NOTE)
  console.log(`分块结果: ${chunks.length} 个 chunk\n`)

  for (let i = 0; i < chunks.length; i++) {
    const c = chunks[i]
    console.log(`--- Chunk ${i + 1}/${chunks.length} ---`)
    console.log(`章节上下文: "${c.headingContext}"`)
    console.log(`优先级: ${c.isPriority}`)
    console.log(`文本长度: ${c.text.length} 字`)
    console.log(`文本内容:\n${c.text}`)

    // 构建传给 AI 的 prompt
    const promptContext = `【所属文件】：网络协议笔记.md
【片段内容】：
${c.text}`
    console.log(`\n传给 AI 的 user prompt:\n${promptContext}`)

    if (apiKey) {
      console.log('\n调用 AI...')
      try {
        const response = await fetch('https://api.deepseek.com/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model: 'deepseek-chat',
            messages: [
              { role: 'system', content: SYSTEM_PROMPT },
              { role: 'user', content: promptContext },
            ],
            temperature: 0.2,
            max_tokens: 2000,
          }),
        })
        const data: any = await response.json()
        const content: string = data.choices?.[0]?.message?.content || ''
        console.log(`AI 返回: ${content}`)
      } catch (e: any) {
        console.log(`AI 调用失败: ${e.message}`)
      }
    }

    console.log('\n' + '-'.repeat(40) + '\n')
  }
}

main().catch(console.error)
