# harness 分组对照表

> 用途：按「改了哪里」查到「必跑哪几组」，减少全量跑 harness 的时间成本。
> 数据来源：`harness/run.mjs` 的 `TESTS` 注册表（L7299-7376）与各组 `fn` 函数体。
> 组清单共 76 条，标 `?` 的组：0 条。

## 一、用法

```bash
npm run harness                 # 全量（76 组）
npm run harness -- BV           # 单组
npm run harness -- BV BT BS     # 多组
```

组 id 就是 `TESTS` 里的 id（A、BV、PRE 等）；不确定就跑全量。

## 二、全量组清单（76 组）

| 组 id | 标题（TESTS 原文） | 实际覆盖点 |
| :--- | :--- | :--- |
| A | 多选拖动 → 一条 selection-offset 整组等量位移 | 歌词块 Ctrl 多选后拖动，落一条 selection-offset |
| B | 拖动中零 store 写入 | 多选拖动过程零日志、零时间戳、version 不变 |
| C | 拖动中命令式 transform 生效 | 拖动中命令式 transform / zIndex / cursor 生效 |
| D | 松手后命令式样式清理 | 松手后命令式 transform / zIndex / cursor 清理 |
| E | 单块已打轴拖动 → manual-nudge | 已打轴单块拖动落 manual-nudge，其他行不动 |
| F | 单块未打轴拖动 → manual-timestamp（二.8） | 未打轴新行拖动落 manual-timestamp 并打轴 |
| G | 阈值内点击 → 普通单选 + 零日志（零.3） | 未越阈值的小位移仍当单选，零日志 |
| H | Ctrl 点击 → toggle 增/减选 | 歌词块 Ctrl 点击加选 / 减选 |
| I | Shift 点击 → 范围选（同类型成员） | 歌词块 Shift 点击范围选（active / anchor） |
| J | blocked → not-allowed / 不位移 / 零日志 / 选区不变 | 未打轴多选拖动被拦：not-allowed、零日志、选区不变 |
| K | blocked 未越阈值 → 当普通点击派发 | 被拦拖动未越阈值时按普通点击派发 |
| L | 无修饰键点未选中块 → 归位单选并只动该块 | 按下未选中块先归单选，拖动只动该行 |
| M | 方向键多选微调 → selection-offset；单选 → manual-nudge | 左右键：多选落 selection-offset、单选落 manual-nudge |
| N | 选择层去类型化：Ctrl toggle 异类 / Shift 范围跨类型全纳入 | Ctrl / Shift 跨已打轴与未打轴混合选择 |
| O | 拖动入口集合级：混合集合 not-allowed；纯已打轴整组 | 拖动入口判定：混合 blocked、纯已打轴整组移动 |
| P | 微调入口判定：混合拒绝 / 已打轴整组 / 未打轴·无选中静默 | 微调入口判定：混合 / 未打轴 / 无选中均零日志 |
| Q | 多选删除：一条 remove-line / 一次撤销 / Backspace 别名 | Delete / Backspace 多选删行落 remove-line 且可撤销 |
| R | 输入框优先：⋮ 弹窗聚焦输入框 / 注入 textarea，Delete 均不生效 | ⋮ 弹窗输入框 / 注入 textarea 聚焦时 Delete 不删行 |
| S | 多选/单行删除落点：Delete 直接落「无选中」（三字段全清，不挑最近剩余） | 多选删除落点：lineIds / active / anchor 三清 |
| T | 多选上下文 + 单行按钮删除：removeLine 落点（active 落最近剩余）与 Delete 路径分开验… | ⋮ 单行删除 removeLine：集合收缩、active 落剩余行 |
| U | 导出链：demo 不再空 + 打轴/偏移反映（buildExportText 走回放） | 导出链 buildExportText：回放值 / 打轴 / 偏移 |
| V | 导出精度统一：两位 vs 三位（行级 / 字级同受控） | 导出精度两位 / 三位（行级 + 字级） |
| W | 导出：删除行不写、文本编辑仍反映 | 删行不导出、改正文反映到导出 |
| X | 设置持久化：默认三位 / 更新写回 / 非法值白名单回退 | timestampPrecisionMs 持久化与非法值回退 |
| Y | 重大改变确认框：多选拖动先弹框、零落盘；点确认才落 selection-offset | 多选拖动重大改变确认框，确认后才落盘 |
| Z | 确认框取消路径：取消按钮 / Esc 均不落盘、块弹回原位 | 确认框取消 / Esc：零落盘、块弹回原位 |
| AA | 弹窗勾选「以后不再显示」：关总开关并持久化；再拖不弹、立即落盘 | 「以后不再显示」勾选 → 总开关持久化、立即落盘 |
| AB | 拒绝提示 toast：blocked 拖动/混合微调提示、~3.5s 消失、同文案去重 | 拒绝 toast：混合拖动 / 微调提示、3.5s 消失、去重 |
| AC | 行级时间输入：纯数字=秒；保存后归一化呈现（大数进位） | 行操作弹窗行级时间输入（纯数字=秒、保存归一化） |
| AD | 归一化时机：编辑/失焦不改写原文，保存时才归一化 | 时间输入编辑 / 失焦不改写，保存时才归一化 |
| AE | 清空行级时间：只清时间、保留字级切分（槽位仍在，显示未打轴） | 清行级时间保留字级槽位 + 「继续保存」确认 |
| AF | 清空一步撤销：行时间与字级时间一并复原 | 清空行级时间一步撤销复原行级 + 字级 |
| AG | 非法输入被拒：aria-invalid / 保存禁用 / 不落盘 | 非法时间 aria-invalid、保存禁用、零落盘 |
| AH | 导出防复活：清空后该行导出为纯文本（无行级/字级标签） | 清空后该行导出为纯文本（防复活） |
| AI | 日志展示：清空显示「清空时间戳」而非「无时间变化」 | 日志条目文案：清空显示「清空时间戳」 |
| AJ | 字级时间输入：同一解析规则（纯数字=秒），保存后归一化呈现 | 字级时间输入同解析（纯数字=秒）+ 归一化 |
| AK | 改行级时间：字级跟随平移（原字级 + 行级增量） | 改行级时间，字级按差值整体平移 |
| PRE | preflight：假时钟 + 真实静音 WAV 导入 + preparePeaks | 环境前置：假时钟 / 真实音频 / 峰值 / 播放驱动 |
| AL | 跟随触发：屏内越过 0.8W → 平滑翻页（有中间值） | snap 模式屏内越点：平滑翻页（viewStart 动画） |
| AM | 跟随触发：播放头已在屏外 → 直接跳（无中间值） | 播放头屏外：viewStart 直跳无中间值 |
| AN | 跟随不重复翻页：单调不减、不冲过目标 | 翻页到位不重复触发、单调不减、不冲过目标 |
| AO | 动画进行中手势打断 → 立即停在当前位置 | 翻页动画中滚轮手势：停住并暂停音频 |
| AP | 拖块挂起：snap 松手拉回 / pause 松手不拉回 | 拖块挂起跟随：snap 松手拉回、pause 不拉回 |
| AQ | B 模式 + 滚轮平移 → followPaused；再按播放不瞬移（A 对照拉回） | pause 模式滚轮平移 → followPaused，再播放不瞬移 |
| AR | B 模式 + 滚动条拖拽 → followPaused；再按播放不瞬移（A 对照拉回） | pause 模式滚动条拖拽 → followPaused，再播放不瞬移 |
| AS | B 模式归位：箭头/归位按钮 → 拉回动画 + 恢复跟随 | 点归位按钮：动画拉回播放头并恢复跟随 |
| AT | 屏外箭头出现/消失/侧别（含归位同步） | 屏外箭头显隐 / 侧别 / ◀▶ 文案与归位按钮同步 |
| AU | 箭头拖动：往里可拖、反向不动、拖动中保持挂载 | 屏外箭头拖动 seek clamp、拖动中挂载、松手隐藏 |
| AV | 设置：默认值 / 持久化 / 非法值白名单回退 | followResumeMode / pauseAudioOnPan / pauseAudioOnSeek 默认、写盘、白名单 |
| AW | 平移视窗 → 暂停音频（滚轮 + 滚动条；缩放不触发） | 平移视窗暂停音频（滚动条 / 滚轮；ctrl 缩放不暂停） |
| AX | 移动播放头 → 暂停音频（尺子 + 箭头；缩放/打轴不触发） | 移动播放头暂停音频（尺子擦洗；打轴 / 缩放不暂停） |
| AY | 音量滚轮：同向累加 / 反向清零 / 保留余数 / 边界 clamp | 音量控件 data-volume-control 滚轮累加 / 余数 / clamp |
| AZ | 网格吸附：仅网格贴合 / 超阈值不吸 / 总开关优先 / 视窗越界裁剪 | 块拖动网格吸附：阈值、总开关优先、越窗裁剪 |
| BA | 吸附对齐辅助线：命中显示对齐 / 未命中隐藏 / 高度=轨道高 | 拖动吸附辅助线 data-snap-guide 显隐 / 目标 / 高度 |
| BB | 设置面板：固定搜索与 footer / 过滤 / 吸附四项 / 既有项回归 | 设置面板滚动结构、搜索过滤、15 项与吸附四项 |
| BC | 设置：元数据前缀 mode 三态迁移（boot 读盘 + store 白名单） | metadataPrefixMode 旧键迁移与非法值回退 |
| BD | 字级清空导出：D4 链式向前继承（首字落行级 / 中间字落前一字 / 整行全清仍带标签 / 链头无行级跳过标签） | 字级清空后导出链式继承（首字落行级） |
| BE | 行首拖动：热区改行首时间、拖动中字卡不动、松手推平被越过的字卡 | 行首热区 data-line-start-handle 拖动推土机写值 |
| BF | 确认时机：正文输入即确认 / 行级保存时确认（含草案缺口） | 保存前确认框：清行级 / 改正文 / 聚合文案 / 取消 |
| BG | 弹窗内勾选「以后用 toast 提示」：写对应设置项、本次照常执行、下次只 toast | 确认框勾选「以后用 toast」→ 降级提示 |
| BH | 全局 Tab 焦点循环：行编辑 / 文本导入 textarea / 双开切分 / 双开确认框 | Tab 焦点循环：行操作 / 手动输入 / 切分 / 确认框 |
| BI | 字级空格打轴：行级+首字同条日志 / 一步撤销 / 末字换行 / 上下键按字 / 缩放无关 | 字级空格打轴游标：行级联动、上下键按字 |
| BJ | 时间三位毫秒：行级标签 / 放大态 chip / 缩小态字卡条溢出可横向滚动 | 三位毫秒显示：行标签 / chip / 日志描述 |
| BK | 点行落游标 / 左右键字级微调 / 字卡条死区跟随滚动 | 缩小态点行落游标、左右键字级微调、字卡条滚动 |
| BL | 行首拖动接吸附：吸本行首字不推平 / 关吸附越过首字推平 | 行首拖动吸附本行首字、不推平字级 |
| BM | Word 导入接线：菜单项可点、隐藏 input 的 accept 含 .docx | 顶栏导入「文本导入」菜单与隐藏 input accept |
| BN | 窄屏结构：隐藏活动栏 / 播放条入主内容列 / 单实例 / 顶栏折叠回归锁 / 恢复桌面视口 | 窄屏布局（≤767）：顶栏折叠、播放条单实例 |
| BO | 日志头部：全选 / 计数 / 撤销所选 / Ctrl+Z 接线与 checkbox 豁免 | 日志头部全选 / 计数 / 撤销所选与 Ctrl+Z 接线 |
| BP | 日志筛选折叠弹层 / 顶栏冗余入口清理 | 日志筛选弹层（状态 / 已撤销 / 类型）与页签 |
| BQ | 波形空状态蒙版：无音频时可点击导入 / 导入后消失 / 顶栏不再提示 | 波形空状态蒙版 data-wave-empty 与导入消失 |
| BR | 全局拖拽导入：蒙版显隐 / 真实 .lrc 导入 / 不支持格式 toast | 全局拖拽导入蒙版 data-drop-mask、.lrc 替换 |
| BS | 移动端底部抽屉：无遮罩 / 拖拽吸附 / 拖到底关闭 | 移动端底部抽屉多档吸附、去遮罩、拖动关闭 |
| BT | 移动端操作面板：按钮集合 / 速率档位 / 拖到底关闭 | 移动端操作面板 data-op-action 方向 / 打轴 / 速率 / 音量 |
| BU | 移动端高度分割线：初始 58% / 拖拽跟手 / 双向 20% 夹紧 / 桌面不渲染 | 移动端高度分割线 data-column-splitter 拖动与夹紧 |
| BV | 移动端日志抽屉：真实面板 / 单滚动容器 / 表头固定 / 触屏尺寸 / 筛选弹层与遮罩 / 30vh 不塌陷 | 移动端日志抽屉 data-log-variant="sheet" 真实面板 |
| BW | 移动端触屏手势：波形单指平移 / 滑条拇指拖动 / 双指缩放 / 页面不缩放 / 桌面零变化 | 移动端触屏：横拖波形 / 拇指 / 双指缩放 / 惯性 |
| CA | 字级虚拟时间：首字落行级 / 后续 +200 / 不越下一块 / 不落盘不写日志 | 虚拟字卡 data-chip-virtual、虚拟坐标只渲染不落盘、虚拟卡按下不拖动 |

## 三、反向索引（改这里 → 必跑这些组）

| 改动位置 | 必跑组 | 备注 |
| :--- | :--- | :--- |
| `src/ui/components/LyricBlockPanel.tsx` | BI、BN、BU、BV | 字级空格打轴（BI）、移动端布局下歌词面板尺寸与抽屉槽位（BN / BU / BV） |
| `src/ui/components/OperationPanel.tsx` | BN、BT、BV | 移动端操作面板按钮集合与速率档（BT），抽屉尺寸与槽位（BN / BV） |
| `src/ui/components/PlaybackBar.tsx` | AQ、AS、AY、BN | 跟随恢复（AQ / AS）、音量滚轮（AY）、窄屏播放条（BN） |
| `src/ui/components/BottomSheet.tsx` | BS、BT、BV | 抽屉吸附 / 关闭（BS），操作面板与日志抽屉共用骨架（BT / BV） |
| `src/ui/components/LogPanel.tsx` | AI、BO、BP、BV | 日志条目文案（AI）、头部全选（BO）、筛选（BP）、抽屉变体（BV） |
| `src/ui/components/LogFilterPopover.tsx` | BP、BV | 筛选弹层本体（BP）、抽屉内遮罩范围（BV） |
| `src/ui/components/PanelFrame.tsx` | BB、BN、BU | 设置面板框架（BB）、移动端分栏与分割线（BN / BU） |
| `src/ui/components/TopBarActions.tsx` | BM、BN、BP、BR | Word 导入菜单（BM）、顶栏折叠（BN）、顶栏入口清理（BP）、拖拽导入（BR） |
| `src/ui/components/LineEditForm.tsx` | 全量 | 行级 / 字级时间输入与清空、确认时机，涉及 AC–AG、AJ、AK、BF 共 8 组 |
| `src/ui/components/ConfirmDialog.tsx`、`MajorChangeDialog.tsx` | Y、Z、AA、BG、BH | 确认 / 取消（Y / Z）、不再显示（AA）、toast 降级（BG）、Tab 循环（BH） |
| `src/ui/components/WordCutDialog.tsx` | BF、BH | 保存前确认与草案缺口（BF）、双开切分 Tab 循环（BH） |
| `src/ui/timeline/TimelineStrip.tsx` | 全量 | 拖动 / 选择 / 跟随 / 吸附 / 触屏手势的宿主，覆盖 A–T、AL–AT、BS、BW |
| `src/ui/timeline/LyricTrack.tsx` | 全量 | 行级 / 字级渲染与拖动热区，覆盖 A–T、BE、BI–BL、BW、CA |
| `src/ui/timeline/virtualTime.ts` | CA | 行级 / 字级虚拟时间解析：虚拟坐标只用于排布，不写回放层 |
| `src/ui/timeline/LyricBlock.tsx` | 全量 | 字卡渲染、chip、行首热区，覆盖 A–P、BE、BI–BL、BW、CA |
| `src/ui/timeline/Scrollbar.tsx` | AR、AW、BW | 滚动条拖拽暂停音频（AR / AW）、移动端拇指命中（BW） |
| `src/ui/timeline/WaveformLayer.tsx` | BQ、AW、BW | 空状态蒙版（BQ）、平移暂停（AW）、触屏平移 / 缩放（BW） |
| `src/ui/timeline/TimeRuler.tsx` | AX、AZ、BA | 尺子擦洗暂停（AX）、网格吸附与辅助线（AZ / BA） |
| `src/ui/hooks/useEditorHotkeys.ts` | 全量 | Delete / Backspace 删行（Q / S）、输入框优先（R）、空格打轴（BI）、Ctrl+Z（BO）、Tab 循环（BH），共 6 组 |
| `src/ui/hooks/useTimelineViewport.ts` | 全量 | 视窗起点 / 跟随 / 缩放 / 吸附的公共状态，几乎所有时间轴组都依赖 |
| `src/ui/utils/editorCommands.ts` | 全量 | 所有命令出口（selection-offset / manual-* / remove-line / stampAtCursor / seek） |
| `src/ui/stores/editorStore.ts` | 全量 | 行 / 字级 / 选中 / 设置 / 日志的唯一状态源 |
| `src/ui/layout/` | BN、BU、BS、BT、BV | 窄屏布局（BN）、分栏与分割线（BU）、抽屉容器（BS / BT / BV） |
| `index.css` / 全局样式 | 全量 | 尺寸 / 层级 / 滚动容器会影响多处断言（30vh、表头固定、触屏尺寸等） |
| `src/core/` | 全量 | 解析 / 时间映射 / 切分 / 导出内核，任一改动都可能影响全部断言 |
| `src/adapters/` | 全量 | 音频 / 存储 / 文件端口，PRE 与导出 / 持久化组都依赖 |

## 四、兜底规则

1. 碰 `src/core/`、`src/adapters/`、`editorStore`、`editorCommands`、时间映射 → 全量，不给局部清单。
2. 纯样式 / 文案改动 → 对应区域组 + 断言里引用了该文案的组。
3. 改了 `data-*` 属性或选择器 → 先 grep `harness/run.mjs`，所有用该选择器的组都跑，用 grep 结果说话，别凭记忆。
4. 拿不准 → 全量。
