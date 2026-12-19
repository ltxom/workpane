import { useLayoutEffect, useRef } from 'react'
import { galleryMode } from './browser-runtime.js'
import { PANE_HISTORY_LIMIT } from './pane-navigation.js'
import { standaloneMode } from './pwa.jsx'

const STARTUP_KEY = 'workpane.startup'
const SESSION_KEY = 'workpane.session.v1'
const SHELL_PATHS = ['/', '/settings', '/tasks', '/notifications', '/workspaces']
const isId = (value) => typeof value === 'string' && /^[a-f0-9-]{36}$/i.test(value)
const pair = (value) => Array.isArray(value) && value.length === 2
const isPage = (page) => page === null || (isId(page?.id) && (page.rev == null || isId(page.rev)))

export function startupMode() {
  try {
    if (localStorage.getItem(STARTUP_KEY) === 'home') {
      return 'home'
    }
  } catch {}
  return 'resume'
}

export function chooseStartup(mode) {
  try {
    localStorage.setItem(STARTUP_KEY, mode)
  } catch {
    return false
  }
  return true
}

function isWorkbench(bench) {
  if (!isId(bench?.id)) {
    return false
  }
  const layout = bench.layout
  return isLayout(layout) && isView(bench)
}

function isView(bench) {
  return (
    (bench.max === null || bench.max === 0 || (bench.max === 1 && bench.layout.split === true)) &&
    [0, 1].includes(bench.active) &&
    typeof bench.sidebar === 'boolean' &&
    pair(bench.offsets) &&
    bench.offsets.every(Number.isFinite)
  )
}

function isLayout(layout) {
  return (
    pair(layout?.spaces) &&
    layout.spaces.every((id) => id === null || isId(id)) &&
    pair(layout.panes) &&
    layout.panes.every(isPage) &&
    validTrails(layout.trails) &&
    Number.isFinite(layout.ratio) &&
    layout.ratio >= 25 &&
    layout.ratio <= 75
  )
}

function validTrails(trails) {
  return (
    pair(trails) &&
    trails.every(
      (trail) =>
        Array.isArray(trail) &&
        trail.length <= PANE_HISTORY_LIMIT &&
        trail.every((item) => isId(item?.workspaceId) && isPage(item.reference)),
    )
  )
}

function isColdStart(type) {
  return (
    standaloneMode() &&
    location.pathname === '/' &&
    !location.search &&
    !location.hash &&
    type !== 'back_forward' &&
    type !== 'reload' &&
    startupMode() === 'resume'
  )
}

function allowedSession(saved) {
  if (typeof saved?.path !== 'string' || (saved.bench && !isWorkbench(saved.bench))) {
    return false
  }
  return SHELL_PATHS.includes(saved.path) || (saved.bench && saved.path === '/w/' + saved.bench.id)
}

function restoreRoute(saved) {
  const scoped = ['/tasks', '/notifications'].includes(saved.path) && isId(saved.scope)
  history.replaceState(null, '', saved.path + (scoped ? '?workspace=' + saved.scope : ''))
}
// Only the installed app's bare launch URL may redirect. Never replay a
// notification, dialog, arbitrary query string or an external destination.
function readSession() {
  try {
    const type = performance.getEntriesByType('navigation')[0]?.type
    const reload = type === 'reload'
    const cold = isColdStart(type)
    if (![reload, cold, isIncomingTab()].some(Boolean)) {
      return
    }
    const saved = JSON.parse((reload ? sessionStorage : localStorage).getItem(SESSION_KEY))
    if (!allowedSession(saved) || (reload && saved.path !== location.pathname)) {
      return
    }
    if (cold) {
      restoreRoute(saved)
    }
    return saved.bench
  } catch {
    return
  }
}

function isIncomingTab() {
  return standaloneMode() && ['/tasks', '/notifications'].includes(location.pathname)
}

function writeSession(bench) {
  const path = location.pathname
  if (!SHELL_PATHS.includes(path) && path !== '/w/' + bench?.id) {
    return
  }
  const scope = new URLSearchParams(location.search).get('workspace')
  const snapshot = JSON.stringify({ path, scope: isId(scope) ? scope : null, bench })
  try {
    sessionStorage.setItem(SESSION_KEY, snapshot)
  } catch {}
  if (standaloneMode()) {
    try {
      localStorage.setItem(SESSION_KEY, snapshot)
    } catch {}
  }
}

function offsetsFor(bench, id, layout) {
  return layout.panes.map((pane, i) =>
    bench?.id === id &&
    bench.layout.spaces[i] === layout.spaces[i] &&
    pane?.id === bench.layout.panes[i]?.id &&
    pane?.rev === bench.layout.panes[i]?.rev
      ? bench.offsets[i]
      : 0,
  )
}

function listenForSuspension(flush, pending) {
  const finish = () => {
    if (pending()) {
      flush()
    }
  }
  const visibility = () => {
    if (document.hidden) {
      finish()
    } else {
      flush()
    }
  }
  window.addEventListener('pagehide', finish)
  document.addEventListener('visibilitychange', visibility)
  return () => {
    finish()
    window.removeEventListener('pagehide', finish)
    document.removeEventListener('visibilitychange', visibility)
  }
}

export function startSession() {
  let bench = galleryMode ? null : readSession()
  let timer
  function flush() {
    if (galleryMode) {
      return
    }
    clearTimeout(timer)
    timer = undefined
    writeSession(bench)
  }
  return {
    initial: bench,
    flush,
    listen() {
      if (!galleryMode) {
        return listenForSuspension(flush, () => timer !== undefined)
      }
    },
    remember({ id, layout, active, max, sidebar, awaitingFirstSelection }) {
      if (galleryMode) {
        return
      }
      const offsets = offsetsFor(bench, id, layout)
      bench = { id, layout, active, max, sidebar, offsets, awaitingFirstSelection }
      flush()
    },
    scroll(index, offset) {
      if (!bench) {
        return
      }
      bench.offsets[index] = Math.max(0, offset)
      if (timer === undefined) {
        timer = setTimeout(flush, 350)
      }
    },
  }
}

function seekWhenReady(element, target) {
  let observer
  let mutations
  let deadline
  function stop() {
    target.top = 0
    disconnect()
  }
  function disconnect() {
    observer?.disconnect()
    mutations?.disconnect()
    clearTimeout(deadline)
  }
  function seek() {
    if (!target.top) {
      return
    }
    element.scrollTop = target.top
    if (Math.abs(element.scrollTop - target.top) < 1) {
      stop()
    }
  }
  if (target.top) {
    observer = new ResizeObserver(seek)
    const watch = () => {
      for (const node of element.querySelectorAll('.rendered-view > *')) {
        observer.observe(node)
      }
      seek()
    }
    mutations = new MutationObserver(watch)
    mutations.observe(element, { childList: true, subtree: true })
    deadline = setTimeout(stop, 10000)
    watch()
  }
  return { stop, disconnect }
}
// Lazy modules, images and asynchronous content can grow the scroll range
// several times. Stop seeking as soon as the reader takes over.
export function useReadingPosition({ body, offset, visible, ready, reference, save }) {
  const pending = useRef({ reference, top: offset })
  useLayoutEffect(() => {
    if (pending.current.reference !== reference) {
      pending.current = { reference, top: 0 }
    }
    if (!visible || !ready) {
      return
    }
    const element = body.current
    const target = pending.current
    const { stop, disconnect } = seekWhenReady(element, target)
    function record() {
      if (!target.top && element.clientHeight) {
        save(element.scrollTop)
      }
    }
    element.addEventListener('scroll', record)
    const inputs = ['pointerdown', 'wheel', 'keydown']
    inputs.forEach((type) => element.addEventListener(type, stop))
    return () => {
      disconnect()
      element.removeEventListener('scroll', record)
      inputs.forEach((type) => element.removeEventListener(type, stop))
    }
  }, [visible, ready, reference, body, save])
}
