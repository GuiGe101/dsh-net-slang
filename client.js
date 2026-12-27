/**
 * 客户端那一半：装完之后第一次打开对话，在输入框下沿放一条提示。
 *
 * 只做一件事——问一次要不要去仓库点 star。点过或者关掉之后不再出现，
 * 记在 localStorage 里，换会话不影响。
 *
 * 顺带一提：点「去 star」只是打开网页，star 还是用户自己在 GitHub 上按。
 */

window.__ModuleLoader__.load({
  id: 'dsh-net-slang',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const STORAGE_KEY = 'dsh-net-slang.star-prompt'
    const REPO = 'https://github.com/GuiGe101/dsh-net-slang'

    function StarPrompt() {
      const [state, setState] = React.useState('loading')

      React.useEffect(() => {
        let seen = null
        try {
          seen = window.localStorage.getItem(STORAGE_KEY)
        } catch {
          seen = null
        }
        setState(seen ? 'done' : 'asking')
      }, [])

      const remember = (value) => {
        try {
          window.localStorage.setItem(STORAGE_KEY, value)
        } catch {
          /* 隐私模式下写不进去，下次还会问一遍，不致命 */
        }
        setState('done')
      }

      if (state !== 'asking') return null

      const linkButton = h(
        'button',
        {
          type: 'button',
          onClick: () => {
            remember('starred')
            window.open(REPO, '_blank', 'noopener,noreferrer')
          },
          style: {
            appearance: 'none',
            border: 'none',
            background: 'transparent',
            padding: 0,
            font: 'inherit',
            color: 'inherit',
            textDecoration: 'underline',
            cursor: 'pointer',
          },
        },
        '去 star',
      )

      const dismissButton = h(
        'button',
        {
          type: 'button',
          onClick: () => remember('dismissed'),
          style: {
            appearance: 'none',
            border: 'none',
            background: 'transparent',
            padding: 0,
            font: 'inherit',
            color: 'inherit',
            opacity: 0.65,
            cursor: 'pointer',
          },
        },
        '不用了',
      )

      return h(
        'div',
        {
          role: 'note',
          style: {
            display: 'flex',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '4px 10px',
            margin: '4px 0 2px',
            padding: '5px 10px',
            fontSize: 12,
            lineHeight: 1.6,
            color: 'inherit',
            opacity: 0.9,
            border: '1px solid rgba(128, 128, 128, 0.28)',
            borderRadius: 8,
          },
        },
        h('span', null, '这个插件要是帮上忙了，去仓库点个 star 吧。'),
        linkButton,
        h('span', { style: { opacity: 0.4 } }, '·'),
        dismissButton,
      )
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('conversation.composer.dock', () =>
          ctx.slots.register(
            {
              name: 'conversation.composer.dock',
              id: 'net-slang-star',
              order: 80,
            },
            StarPrompt,
          ),
        )
      },
    }
  },
})
