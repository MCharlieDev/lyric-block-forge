// harness/tests/BP.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B5），函数体逐字未改。
import { J, ev, sleep } from '../lib/cdp.mjs'
import { assert } from '../lib/app.mjs'

// BP. 日志筛选折叠弹层 + 顶栏冗余入口清理（2d-1c）
export default async function testBP(cdp, checks) {
  // 桌面 1280 默认展开日志面板；只有未展开时才点入口，避免把已开的面板点成收起
  const ensureLogHeader = async () => {
    const has = await ev(cdp, `document.querySelector('[data-log-header]') !== null`)
    if (has) return
    await ev(
      cdp,
      `(function(){
        var btn = document.querySelector('[title="工作日志"]');
        if (btn !== null) btn.click();
        return btn !== null;
      })()`,
    )
    await sleep(200)
  }
  const readFilterState = async () =>
    ev(
      cdp,
      `(function(){
        var btn = document.querySelector('[data-log-filter-toggle]');
        return {
          dot: !!document.querySelector('[data-filter-dot]'),
          accent: btn !== null && (btn.className || '').indexOf('text-accent') >= 0
        };
      })()`,
    )
  const openPopover = async () => {
    await ev(
      cdp,
      `(function(){
        var btn = document.querySelector('[data-log-filter-toggle]');
        if (btn !== null) btn.click();
        return btn !== null;
      })()`,
    )
    await sleep(150)
  }
  const closePopover = async () => {
    await ev(
      cdp,
      `(function(){
        var mask = document.querySelector('[aria-label="关闭筛选"]');
        if (mask !== null) mask.click();
        return mask !== null;
      })()`,
    )
    await sleep(150)
  }
  const clickLogTab = async (label) => {
    const result = await ev(
      cdp,
      `(function(){
        var h = document.querySelector('[data-log-header]');
        var root = h ? h.parentElement : null;
        var nav = root ? root.querySelector('nav') : null;
        var bs = nav ? nav.querySelectorAll('button') : [];
        for (var i = 0; i < bs.length; i++) {
          if ((bs[i].textContent || '').trim() === ${JSON.stringify(label)}) { bs[i].click(); return { clicked: true }; }
        }
        return { clicked: false, count: bs.length };
      })()`,
    )
    await sleep(150)
    return result
  }

  await ensureLogHeader()

  // BP.a 顶栏两个冗余入口已删除，右侧容器只保留三个纯图标
  const topbar = await ev(
    cdp,
    `(function(){
      var right = document.querySelector('header [data-topbar-right]');
      var nodes = document.querySelectorAll('header button, header label, header span');
      var texts = [];
      for (var i = 0; i < nodes.length; i++) texts.push((nodes[i].textContent || '').trim());
      return {
        rightExists: right !== null,
        rightIcons: right === null ? -1 :
          right.querySelectorAll('[data-topbar-import], [data-topbar-export], [data-topbar-settings]').length,
        hasGradeLabel: texts.indexOf('分级回退') >= 0,
        hasUndoKind: texts.indexOf('撤销该类型全部记录') >= 0,
        hasSelect: document.querySelector('header select') !== null
      };
    })()`,
  )
  assert(
    checks,
    'BP.a 顶栏「分级回退 / 撤销该类型全部记录」已移除且右侧只剩三个图标',
    topbar.rightExists === true &&
      topbar.rightIcons === 3 &&
      topbar.hasGradeLabel === false &&
      topbar.hasUndoKind === false &&
      topbar.hasSelect === false,
    J(topbar),
  )

  // BP.b 默认不渲染弹层，旧的平铺 chip 不在 DOM
  const closed = await ev(
    cdp,
    `(function(){
      var btns = document.querySelectorAll('button');
      var flatStatus = false;
      for (var i = 0; i < btns.length; i++) {
        if ((btns[i].textContent || '').trim() === '只看生效') { flatStatus = true; break; }
      }
      return {
        toggle: document.querySelector('[data-log-filter-toggle]') !== null,
        popover: document.querySelector('[data-log-filter-popover]') !== null,
        flatStatus: flatStatus
      };
    })()`,
  )
  assert(
    checks,
    'BP.b 默认不渲染筛选弹层，三组平铺 chip 已消失',
    closed.toggle === true && closed.popover === false && closed.flatStatus === false,
    J(closed),
  )

  // BP.c 「总」页签打开弹层 → 状态 / 已撤销 / 类型三段齐全
  await openPopover()
  const opened = await ev(
    cdp,
    `(function(){
      var p = document.querySelector('[data-log-filter-popover]');
      return {
        popover: p !== null,
        status: !!(p && p.querySelector('[data-filter-section="status"]')),
        archived: !!(p && p.querySelector('[data-filter-section="archived"]')),
        kind: !!(p && p.querySelector('[data-filter-section="kind"]'))
      };
    })()`,
  )
  assert(
    checks,
    'BP.c 「总」页签弹层含状态 / 已撤销 / 类型三段',
    opened.popover === true && opened.status === true && opened.archived === true && opened.kind === true,
    J(opened),
  )

  // BP.d 选「只看已撤销」→ 按钮 accent + 圆点
  await ev(
    cdp,
    `(function(){
      var btn = document.querySelector('[data-filter-status="undone"]');
      if (btn !== null) btn.click();
      return btn !== null;
    })()`,
  )
  await sleep(150)
  await closePopover()
  const dotted = await readFilterState()
  assert(
    checks,
    'BP.d 非默认筛选时按钮变 accent 并显示圆点',
    dotted.dot === true && dotted.accent === true,
    J(dotted),
  )
  // 恢复默认筛选（全部）
  await openPopover()
  await ev(
    cdp,
    `(function(){
      var btn = document.querySelector('[data-filter-status="all"]');
      if (btn !== null) btn.click();
      return btn !== null;
    })()`,
  )
  await sleep(150)
  await closePopover()

  // BP.e 切到「修改」页签再开弹层：不暴露状态 / 已撤销段，只留类型
  const switched = await clickLogTab('修改')
  await openPopover()
  const editsFilter = await ev(
    cdp,
    `(function(){
      var p = document.querySelector('[data-log-filter-popover]');
      return {
        popover: p !== null,
        statusChip: p ? p.querySelectorAll('[data-filter-status]').length : -1,
        statusSection: !!(p && p.querySelector('[data-filter-section="status"]')),
        archivedSection: !!(p && p.querySelector('[data-filter-section="archived"]')),
        kindSection: !!(p && p.querySelector('[data-filter-section="kind"]'))
      };
    })()`,
  )
  assert(
    checks,
    'BP.e 非「总」页签弹层只保留类型段',
    switched.clicked === true &&
      editsFilter.popover === true &&
      editsFilter.statusChip === 0 &&
      editsFilter.statusSection === false &&
      editsFilter.archivedSection === false &&
      editsFilter.kindSection === true,
    J({ switched, editsFilter }),
  )

  // BP.f 「修改」页签下仅类型筛选为非默认 → 圆点亮；恢复全部 → 圆点灭
  await ev(
    cdp,
    `(function(){
      var btn = document.querySelector('[data-filter-kind]');
      if (btn !== null) btn.click();
      return btn !== null;
    })()`,
  )
  await sleep(150)
  await closePopover()
  const kindDotted = await readFilterState()
  await openPopover()
  await ev(
    cdp,
    `(function(){
      var btn = document.querySelector('[data-filter-kind-all]');
      if (btn !== null) btn.click();
      return btn !== null;
    })()`,
  )
  await sleep(150)
  await closePopover()
  const kindCleared = await readFilterState()
  assert(
    checks,
    'BP.f 非「总」页签仅类型筛选时圆点亮，恢复全部后圆点灭',
    kindDotted.dot === true &&
      kindDotted.accent === true &&
      kindCleared.dot === false &&
      kindCleared.accent === false,
    J({ kindDotted, kindCleared }),
  )

  // 复位：回到「总」页签
  await clickLogTab('总')
}
