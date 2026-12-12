export function markdownImageMatchesRevision(row, revisionId) {
  return row.reference.revisionId === revisionId || !row.anchor.anchorId.includes('.')
}

function limitQuoteEnd(text, start, end) {
  const boundary = start + 1200
  if (end <= boundary) {
    return end
  }
  return /[\uD800-\uDBFF]/u.test(text[boundary - 1]) ? boundary - 1 : boundary
}

// Shared DOM logic used by Markdown and by the hashed rich document runtime.
export function reviewAnchors(root) {
  const document = root.ownerDocument
  const window = document.defaultView
  const skip =
    'script,style,select,button,output,textarea,svg,[hidden],.wp-personal-state,[data-wp-preview]'
  const idPattern = /^[a-z][\w.-]{0,79}$/
  const marks = []
  let decorationKey
  let locations = []
  const clean = (value) => value.replace(/\s+/g, ' ').trim()
  function index() {
    const walker = document.createTreeWalker(root, window.NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        return node.parentElement?.closest(skip)
          ? window.NodeFilter.FILTER_REJECT
          : window.NodeFilter.FILTER_ACCEPT
      },
    })
    const map = []
    const parts = []
    let prevSpace = true
    let node
    while ((node = walker.nextNode()) && map.length < 250_000) {
      for (let offset = 0; offset < node.length && map.length < 250_000; offset++) {
        const char = node.data[offset]
        const space = /\s/u.test(char)
        if (space && prevSpace) {
          continue
        }
        parts.push(space ? ' ' : char)
        map.push({ node, offset })
        prevSpace = space
      }
    }
    return { map, text: parts.join('') }
  }
  function capture(selection = document.getSelection()) {
    if (
      !selection?.rangeCount ||
      selection.isCollapsed ||
      !root.contains(selection.anchorNode) ||
      !root.contains(selection.focusNode)
    ) {
      return null
    }
    return captureRange(selection.getRangeAt(0))
  }
  function captureBlock(block) {
    const range = document.createRange()
    range.selectNodeContents(block)
    return captureRange(range, true)
  }
  function captureRange(range, truncate = false) {
    const { text, map } = index()
    function first(test) {
      let low = 0
      let high = map.length
      while (low < high) {
        const mid = (low + high) >> 1
        if (test(map[mid])) {
          high = mid
        } else {
          low = mid + 1
        }
      }
      return low
    }
    let start = first(({ node, offset }) => range.comparePoint(node, offset) >= 0)
    let end = first(({ node, offset }) => range.comparePoint(node, offset + 1) > 0)
    while (start < end && text[start] === ' ') {
      start++
    }
    while (end > start && text[end - 1] === ' ') {
      end--
    }
    if (truncate) {
      end = limitQuoteEnd(text, start, end)
    }
    const quote = text.slice(start, end)
    if (!quote || quote.length > 1200) {
      return null
    }
    return {
      kind: 'text',
      quote,
      prefix: text.slice(Math.max(0, start - 80), start),
      suffix: text.slice(end, end + 80),
    }
  }
  function textPosition(anchor, indexed) {
    let at = indexed.text.indexOf(anchor.quote)
    if (at < 0) {
      return null
    }
    const first = at
    const next = indexed.text.indexOf(anchor.quote, at + 1)
    if (next < 0) {
      return first
    }
    const matches = []
    for (
      let visited = 0;
      at >= 0 && visited < 1000;
      visited++, at = indexed.text.indexOf(anchor.quote, at + 1)
    ) {
      const left =
        anchor.prefix &&
        indexed.text.slice(Math.max(0, at - anchor.prefix.length), at) === anchor.prefix
          ? anchor.prefix.length
          : 0
      const end = at + anchor.quote.length
      const right =
        anchor.suffix && indexed.text.slice(end, end + anchor.suffix.length) === anchor.suffix
          ? anchor.suffix.length
          : 0
      if (left + right >= 8) {
        matches.push({ at, strength: left + right })
      }
    }
    if (at >= 0) {
      return null
    }
    matches.sort((a, b) => b.strength - a.strength)
    return matches.length > 0 && matches[0]?.strength !== matches[1]?.strength
      ? matches[0].at
      : null
  }
  function resolve(anchor, indexed, preparedPosition) {
    if (anchor.kind === 'page') {
      return root
    }
    if (anchor.kind === 'object' && idPattern.test(anchor.anchorId)) {
      const items = [...root.querySelectorAll('[data-wp-anchor]')].filter(
        (node) => node.dataset.wpAnchor === anchor.anchorId,
      )
      if (items.length !== 1 || items[0].closest('[hidden]')) {
        return null
      }
      const node = items[0]
      const label = clean(
        node.getAttribute('aria-label') ||
          node.querySelector('legend,figcaption')?.textContent ||
          node.textContent ||
          anchor.anchorId,
      ).slice(0, 160)
      return label === anchor.label ? node : null
    }
    if (anchor.kind !== 'text') {
      return null
    }
    indexed ??= index()
    const position = preparedPosition ?? textPosition(anchor, indexed)
    if (position === null) {
      return null
    }
    const first = indexed.map[position]
    const last = indexed.map[position + anchor.quote.length - 1]
    if (!first || !last) {
      return null
    }
    const range = document.createRange()
    range.setStart(first.node, first.offset)
    range.setEnd(last.node, last.offset + 1)
    return range
  }
  function object(target) {
    const node = target?.closest?.('[data-wp-anchor]')
    if (!node || !root.contains(node) || !idPattern.test(node.dataset.wpAnchor)) {
      return null
    }
    const anchorId = node.dataset.wpAnchor
    const label = clean(
      node.getAttribute('aria-label') ||
        node.querySelector('legend,figcaption')?.textContent ||
        node.textContent ||
        anchorId,
    ).slice(0, 160)
    return { kind: 'object', anchorId, label }
  }
  function clear() {
    const parents = new Set()
    for (const mark of marks.splice(0)) {
      if (!root.contains(mark)) {
        continue
      }
      parents.add(mark.parentNode)
      mark.replaceWith(...mark.childNodes)
    }
    for (const parent of parents) {
      parent.normalize()
    }
    decorationKey = undefined
  }
  function paint(items, refresh = false) {
    const key = JSON.stringify(items.map((item) => [item.id, item.anchor, item.status]))
    if (!refresh && key === decorationKey && marks.every((mark) => root.contains(mark))) {
      return locations
    }
    clear()
    const indexed = items.some((item) => item.anchor.kind === 'text') ? index() : null
    const spans = new Map()
    locations = items.map((item) => {
      const position = item.anchor.kind === 'text' ? textPosition(item.anchor, indexed) : null
      const target =
        item.anchor.kind === 'text' && position === null
          ? null
          : resolve(item.anchor, indexed, position)
      if (target instanceof window.Range && item.status === 'open') {
        for (let i = position; i < position + item.anchor.quote.length; i++) {
          const { node, offset } = indexed.map[i]
          const current = spans.get(node) || new Map()
          const interval = current.get(item.id) || { start: offset, end: offset + 1 }
          interval.end = offset + 1
          current.set(item.id, interval)
          spans.set(node, current)
        }
      }
      return { id: item.id, located: Boolean(target) }
    })
    for (const [node, intervals] of spans) {
      const stops = [
        ...new Set([...intervals.values()].flatMap(({ start, end }) => [start, end])),
      ].sort((a, b) => a - b)
      for (let i = stops.length - 1; i > 0; i--) {
        const [start, end] = [stops[i - 1], stops[i]]
        const ids = [...intervals]
          .filter(([, span]) => span.start <= start && span.end >= end)
          .map(([id]) => id)
        if (!ids.length) {
          continue
        }
        if (end < node.length) {
          node.splitText(end)
        }
        const text = start ? node.splitText(start) : node
        const mark = document.createElement('mark')
        mark.className = 'wp-review-mark'
        mark.dataset.wpReviewIds = ids.join(' ')
        if (!text.parentElement?.closest('a,button,label,[role=button]')) {
          mark.tabIndex = 0
          mark.setAttribute('role', 'button')
          mark.setAttribute('aria-label', '打开批注：' + text.data.slice(0, 120))
        }
        text.replaceWith(mark)
        mark.append(text)
        marks.push(mark)
      }
    }
    decorationKey = key
    return locations
  }
  function activate(event) {
    if (event.type === 'keydown' && !['Enter', ' '].includes(event.key)) {
      return null
    }
    if (
      event.type === 'click' &&
      (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)
    ) {
      return null
    }
    const hit = event.target?.closest?.('mark.wp-review-mark[data-wp-review-ids]')
    if (
      !hit ||
      !root.contains(hit) ||
      hit.closest('a,button,label,[role=link]') ||
      (event.type === 'click' && !document.getSelection()?.isCollapsed)
    ) {
      return null
    }
    event.preventDefault()
    return hit.dataset.wpReviewIds.split(' ')
  }
  function jump(anchor) {
    const match = resolve(anchor)
    if (!match) {
      return false
    }
    const node = match instanceof window.Range ? match.startContainer.parentElement : match
    node.scrollIntoView({ block: 'center', inline: 'nearest' })
    node.classList.add('wp-review-target')
    setTimeout(() => node.classList.remove('wp-review-target'), 1800)
    return true
  }
  return { capture, captureBlock, object, paint, clear, jump, activate }
}
