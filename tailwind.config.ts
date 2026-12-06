import type { Config } from 'tailwindcss'

/** Tailwind CSS 配置：扫描 index.html 与 src 下所有 ts/tsx。 */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        /** 编辑器暗色工作区背景 */
        canvas: '#14161a',
        /** 面板背景 */
        panel: '#1b1e24',
        /** 面板分隔线 */
        divider: '#2a2f38',
        /** 主强调色（播放头 / 选中态） */
        accent: '#4c8dff',
      },
      /** 布局间距刻度（见 docs/设计规范.md §1；本轮只建 token，不得被组件引用） */
      spacing: {
        tight: '0.25rem', // 4
        gutter: '0.5rem', // 8
        page: '0.75rem', // 12
        'page-desk': '1rem', // 16
        section: '1.5rem', // 24
        hero: '2rem', // 32
      },
      /** 圆角刻度（§4） */
      borderRadius: {
        control: '0.5rem', // 8
        container: '0.75rem', // 12
        sheet: '1rem', // 16
      },
      /** 字号刻度（§4） */
      fontSize: {
        caption: ['0.6875rem', { lineHeight: '1rem' }],
        body: ['0.75rem', { lineHeight: '1.125rem' }],
        emphasis: ['0.8125rem', { lineHeight: '1.25rem' }],
        title: ['1rem', { lineHeight: '1.5rem' }],
      },
      /** 只用内描边（§3） */
      boxShadow: {
        'inner-line': 'inset 0 0 0 1px #2a2f38',
        'inner-line-t': 'inset 0 1px 0 0 #2a2f38',
        'inner-line-b': 'inset 0 -1px 0 0 #2a2f38',
      },
    },
  },
  plugins: [],
} satisfies Config
