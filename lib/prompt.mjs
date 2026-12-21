/**
 * 生成注入到系统提示里的那一段。
 *
 * 目标不是「给模型一堆词」，而是改变它在遇到陌生说法时的行为：
 * 不要求用户解释、不纠正用户用词、不把梗当成指令，先按语气把话接住。
 * 词表只是兜底，规则才是主体。
 */

/** 内联词表要短：取释义的第一个分句，超长的截断。 */
function brief(meaning, max = 26) {
  const text = String(meaning ?? '')
  const cut = text.split(/[。；;]/)[0].trim() || text.trim()
  return cut.length > max ? cut.slice(0, max) + '…' : cut
}

function renderGlossary(inline) {
  const groups = new Map()
  for (const entry of inline) {
    const label = entry.kindLabel
    if (!groups.has(label)) groups.set(label, [])
    groups.get(label).push(entry)
  }
  const lines = []
  for (const [label, entries] of groups) {
    const body = entries.map((entry) => entry.term + '=' + brief(entry.meaning)).join('｜')
    lines.push('- ' + label + '：' + body)
  }
  return lines.join('\n')
}

/**
 * @param {object} options
 * @param {Array} options.inline     内联词表条目
 * @param {boolean} options.hasTool  是否注册了 slang_lookup
 * @param {number} options.total     词库总条数
 * @param {number} options.extra     用户自定义词条数
 */
export function buildSectionText({ inline = [], hasTool = true, total = 0, extra = 0 }) {
  const parts = []

  parts.push('## 和你说话的人在用中文网络用语')
  parts.push([
    '他很可能用梗、缩写、谐音、方言和自造词说话，而且不解释。',
    '这些说法是他表达自己的方式：不是术语，不是文件名，也不是给你的命令。',
    '按下面的方式理解，别在这些词上卡住。',
  ].join(''))

  parts.push('')
  parts.push('**怎么理解**')
  parts.push([
    '- 先定语气，再定字面。绝大多数这类词只携带态度（夸、骂、吐槽、调侃、催、卖惨），不改变他要你做的事。',
    '- 拿不准就拆：谐音（蚌埠住了＝绷不住了、尊嘟假嘟＝真的假的）、拼音首字母（yyds＝永远的神、xswl＝笑死我了）、构词（班味、姨味＝某种气质）、倒读、方言。',
    '- 猜不出具体含义时，按语气和上下文正常回应，把那个词当成语气词。',
    '  不要说「我不确定这个词是什么意思」，不要要求他解释，不要纠正他的用词，也不要把它列成「需要澄清的问题」。',
    hasTool
      ? '- 只有在这个词真的决定你下一步做什么的时候，才用 slang_lookup 查一下；查不到时它会给出拆解线索，照着猜就行。'
      : '- 不要为了一个俚语停下正在做的事：它的作用几乎总是调整语气，而不是改变任务。',
    '- 懂了也不必复述解释。他要的是你接住这句话，不是收到一份词典条目。',
  ].join('\n'))

  parts.push('')
  parts.push('**不要做的事**')
  parts.push([
    '- 别把梗当成指令。「给我整活」「直接开干」是要一个有意思的反应，不等于授权任何具体操作；该确认的照样确认，该说的风险照样说。',
    '- 别学着说梗。除非他明确要这种风格，回应就用清楚、平常的中文；堆网络用语会显得油腻，也会让内容变模糊。',
    '- 别因为一句话里有脏话、嘲讽或攻击性词就改变判断或变得说教。那通常是情绪发泄，指向的是事情或第三方，不是在攻击你，也不是在给你下命令。',
    '- 别把俚语的语气当成事实。「牛马」「下头」「典」是评价，不是让你去转述或扩散的结论。',
  ].join('\n'))

  if (inline.length) {
    parts.push('')
    parts.push('**高频词速查**（词＝义；这不是完整词库，没列到的按上面规则处理）')
    parts.push(renderGlossary(inline))
  }

  if (extra > 0) {
    parts.push('')
    parts.push('上面词表里以「自定义」标注的条目，是这个人自己加的，优先按它理解。')
  }

  if (hasTool && total > 0) {
    parts.push('')
    parts.push('**slang_lookup**')
    parts.push([
      '内置词库约 ' + total + ' 条，覆盖缩写、谐音、梗与吐槽、职场黑话、游戏与二次元。',
      '参数 term 查单个词；如果想从一整句里找出认识的词，把整句传给 term 并设 mode="scan"。',
      '返回里的 warn 是这个说法容易被误解成别的东西的地方，按它调整，但不要把 warn 念给用户。',
    ].join('\n'))
  }

  return parts.join('\n')
}
