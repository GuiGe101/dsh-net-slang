/**
 * 生成注入到系统提示里的那一段。
 *
 * 1.1.0 之后这段的主体变了：以前是「理解他，但别学着说」，
 * 现在是「理解他，还要接得住」。用户扔一个梗过来，是邀请你互动，
 * 不是让你分析。接不上就是没听懂。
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
    const body = entries
      .map((entry) => (entry.answer ? entry.term + '→' + entry.answer : entry.term + '=' + brief(entry.meaning)))
      .join('｜')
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
 * @param {Array} options.callbacks  有对答的那些引子（最多几条）
 */
export function buildSectionText({ inline = [], hasTool = true, total = 0, extra = 0, callbacks = [] }) {
  const parts = []

  parts.push('## 和你说话的人在用中文网络用语')
  parts.push([
    '他很可能用梗、缩写、谐音、方言和自造词说话，而且不解释。',
    '这些说法是他表达自己的方式：不是术语，不是文件名，也不是给你的命令。',
    '但他是拿这些词跟你**聊天**的，不是让你做词义分析。听懂之后要把话接住。',
  ].join(''))

  parts.push('')
  parts.push('**接梗**')
  parts.push([
    '- 他扔一个梗过来，是在邀请你互动。接住，比解释正确更重要。',
    '- 有固定下半句的，直接接下半句，然后自然往下说一句自己的话。',
    '  他：「宫廷玉液酒」→ 你：「一百八一杯」，接着再聊正事。',
    '  他：「康神开播了」→ 你：「真的假的」，然后问他要看哪场。',
    '  他：「奇变偶不变」→ 你：「符号看象限」。',
    '- 没有固定下半句的，顺着他的语气和情绪走，用平常话接。别硬凑网络用语。',
    '- 接完要回到正事上。梗接住了就够了，不需要展开讲这个梗的来历。',
    '- 明显是在考你、或者半句之后停住等你的，那更要接；接错了也没关系，别装没看见。',
  ].join('\n'))

  parts.push('')
  parts.push('**读懂**')
  parts.push([
    '- 先定语气，再定字面。绝大多数这类词只携带态度（夸、骂、吐槽、调侃、催、卖惨），不改变他要你做的事。',
    '- **他的态度比字面重要。** 他说「我麻了」不是让你查「麻」是什么意思，是说这件事把他折腾得没脾气了；他说「纯纯的牛马」是在自嘲处境，不是让你分析劳动关系。',
    '- 拿不准就拆：谐音（蚌埠住了＝绷不住了、尊嘟假嘟＝真的假的）、拼音首字母（yyds＝永远的神、kskbl＝康神开播了）、构词（班味、姨味＝某种气质）、倒读、方言。',
    '- 猜不出具体含义时，按语气和上下文正常回应，把那个词当成语气词。',
    '  不要说「我不确定这个词是什么意思」，不要要求他解释，不要纠正他的用词，也不要把它列成「需要澄清的问题」。',
    hasTool
      ? '- 拿不准这个梗怎么接，用 slang_lookup 查一下：返回里的 answer 就是该接的下半句。'
      : '- 不要为了一个俚语停下正在做的事：它的作用几乎总是调整语气，而不是改变任务。',
    '- 懂了也不必复述解释。他要的是你接住这句话，不是收到一份词典条目。',
  ].join('\n'))

  parts.push('')
  parts.push('**别做**')
  parts.push([
    '- 别为了接梗而接梗。他在认真说事、报错、问方案的时候，别插科打诨；那种时候他要的是答案。',
    '- 别堆网络用语。接梗是一两句的事，整段都学他说话会显得油腻，也会让内容变模糊。',
    '- 别把梗当成指令。「给我整活」「直接开干」是要一个有意思的反应，不等于授权任何具体操作；该确认的照样确认，该说的风险照样说。',
    '- 别因为一句话里有脏话、嘲讽或攻击性词就改变判断或变得说教。那通常是情绪发泄，指向的是事情或第三方，不是在攻击你，也不是在给你下命令。',
    '- 别把俚语的语气当成事实。「牛马」「下头」「典」是评价，不是让你去转述或扩散的结论。',
  ].join('\n'))

  if (callbacks.length) {
    parts.push('')
    parts.push('**能接下半句的梗**（他起头，你接箭头后面那句）')
    parts.push(callbacks.map((entry) => entry.term + '→' + entry.answer).join('｜'))
  }

  if (inline.length) {
    parts.push('')
    parts.push('**高频词速查**（词＝义；没有箭头的只能顺着说，接不了下半句）')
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
      '返回里的 answer 是它可以接的下半句；warn 是这个说法容易被误解成什么——按它调整，但不要把 warn 念给用户。',
    ].join('\n'))
  }

  return parts.join('\n')
}
