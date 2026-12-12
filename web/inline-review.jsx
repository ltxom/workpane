import { t, locale } from './i18n.js'
import { useCallback, useEffect, useLayoutEffect, useId, useRef, useState } from 'react'
import { Check, CornerUpLeft, MessageSquarePlus, MoreHorizontal, RotateCcw } from 'lucide-react'
import { DictationField } from './dictation.jsx'
import { IconAction, MobilePanel, Sections } from './mobile-ui.jsx'
import { markdownImageMatchesRevision, reviewAnchors } from '../src/review-anchors.js'

const empty = []
const MARKDOWN_REVIEW_BLOCKS =
  'p,h1,h2,h3,h4,h5,h6,li:not(:has(p)),td,th,pre,blockquote:not(:has(p))'
const anchorText = (anchor) =>
  anchor.kind === 'text'
    ? anchor.quote
    : anchor.kind === 'object'
      ? anchor.label
      : t('inline-review.page-wide-feedback')
const reviewPath = (path, params) => '/api/reviews' + path + '?' + new URLSearchParams(params)
function experienceReviewImage(target, label) {
  const matches = Array.from(
    target?.querySelectorAll('[data-experience-image-label]') ?? [],
  ).filter(
    (image) =>
      image.closest('[data-experience-anchor]') === target &&
      image.dataset.experienceImageLabel === label,
  )
  return matches.length === 1 ? matches[0] : null
}
function revealReviewTarget(target, body) {
  for (let panel = target.parentElement; panel && panel !== body; panel = panel.parentElement) {
    if (panel.tagName === 'DETAILS') {
      panel.open = true
    }
  }
  target.scrollIntoView({ block: 'nearest' })
  const control =
    target.closest('.markdown-review-image[role="button"]') || target.querySelector('button')
  control?.focus({ preventScroll: true })
}
function hasMarkdownReviewText(block) {
  if (!block.querySelector('[data-wp-asset]')) {
    return Boolean(block.textContent.trim())
  }
  const copy = block.cloneNode(true)
  copy.querySelectorAll('[data-wp-asset]').forEach((embed) => embed.remove())
  return Boolean(copy.textContent.trim())
}
function isReviewActivation(event, target) {
  if (event.type === 'keydown') {
    return event.target === target && ['Enter', ' '].includes(event.key)
  }
  return event.button === 0 && !(event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)
}
export function useInlineReview({ data, paneBody, api, available }) {
  const [rows, setRows] = useState(empty)
  const [openCount, setOpenCount] = useState(0)
  const [next, setNext] = useState(null)
  const [selection, setSelection] = useState(null)
  const [pick, setPick] = useState(false)
  const [command, setCommand] = useState(null)
  const [locations, setLocations] = useState({})
  const [error, setError] = useState('')
  const [open, setOpen] = useState(false)
  const [anchor, setAnchor] = useState(null)
  const [openIds, setOpenIds] = useState([])
  const activate = useCallback((ids) => {
    setOpenIds(ids)
    setAnchor(null)
    setOpen(true)
  }, [])
  const markdown = useRef(null)
  const last = useRef(0)
  const composition = data?.kind === 'experience'
  const isMarkdown = data?.kind === 'markdown'
  const rich = data?.renderMode === 'rich'
  const workspaceId = data?.workspaceId
  const contentId = data?.id
  const revisionId = data?.revisionId
  const scope = { workspaceId, contentId }
  const reference = { ...scope, revisionId }
  const tell = useCallback((action, value) => setCommand({ action, value }), [])
  const reload = useCallback(
    async (before) => {
      if (!available) {
        return
      }
      const request = ++last.current
      try {
        const found = await api(
          reviewPath('', { workspaceId, contentId, ...(before ? { before } : {}) }),
        )
        if (request !== last.current) {
          return
        }
        setRows((previous) => (before ? [...previous, ...found.items] : found.items))
        setNext(found.next)
        setOpenCount(found.openCount ?? 0)
        setError('')
      } catch (error) {
        if (request === last.current) {
          setError(error.message)
        }
      }
    },
    [api, available, workspaceId, contentId],
  )
  useLayoutEffect(() => {
    setRows(empty)
    setNext(null)
    setOpenCount(0)
    setSelection(null)
    setPick(false)
    setCommand(null)
    setLocations({})
    setOpen(false)
    setOpenIds([])
    setAnchor(null)
    setError('')
    reload()
    return () => {
      last.current++
    }
  }, [reload, revisionId])
  useEffect(() => {
    if (!available || rich || composition) {
      return
    }
    const root = paneBody.current?.querySelector('.document')
    if (!root) {
      return
    }
    const helper = reviewAnchors(root)
    markdown.current = helper
    let timer
    const listen = () => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        const capture = helper.capture()
        setSelection(capture)
      }, 150)
    }
    function openMark(event) {
      const ids = helper.activate(event)
      if (ids) {
        activate(ids)
      }
    }
    root.addEventListener('click', openMark)
    root.addEventListener('keydown', openMark)
    if (!isMarkdown) {
      document.addEventListener('selectionchange', listen)
    }
    return () => {
      clearTimeout(timer)
      document.removeEventListener('selectionchange', listen)
      root.removeEventListener('click', openMark)
      root.removeEventListener('keydown', openMark)
      helper.clear()
      markdown.current = null
    }
  }, [available, rich, composition, isMarkdown, revisionId, paneBody, activate])
  function objectTarget(row) {
    if (row.anchor.kind !== 'object') {
      return null
    }
    const id = CSS.escape(row.anchor.anchorId)
    if (isMarkdown) {
      if (!markdownImageMatchesRevision(row, revisionId)) {
        return null
      }
      return paneBody.current?.querySelector('[data-markdown-image-anchor="' + id + '"]')
    }
    const target = paneBody.current?.querySelector('[data-experience-anchor="' + id + '"]')
    const image = experienceReviewImage(target, row.anchor.label)
    if (image) {
      return image
    }
    return target &&
      (row.reference.revisionId === revisionId ||
        target.dataset.experienceLabel === row.anchor.label)
      ? target
      : null
  }
  useEffect(() => {
    if (!available) {
      return
    }
    const items = rows.slice(0, 100).map(({ id, anchor, status }) => ({ id, anchor, status }))
    if (rich) {
      tell('paint', items)
    } else if (composition) {
      setLocations(
        Object.fromEntries(
          rows.map((row) => [
            row.id,
            row.anchor.kind === 'page'
              ? row.reference.revisionId === revisionId
              : Boolean(objectTarget(row)),
          ]),
        ),
      )
    } else if (markdown.current) {
      setLocations(
        Object.fromEntries([
          ...markdown.current
            .paint(items.filter((item) => item.anchor.kind !== 'object'))
            .map((item) => [item.id, item.located]),
          ...rows
            .filter((row) => row.anchor.kind === 'object')
            .map((row) => [row.id, Boolean(objectTarget(row))]),
        ]),
      )
    }
  }, [available, rich, composition, paneBody, rows, tell, revisionId])
  const openAnchor = useCallback((value) => {
    setPick(false)
    setOpenIds([])
    setAnchor(value)
    setOpen(true)
  }, [])
  const receive = useCallback(
    (kind, value) => {
      if (kind === 'selection' && value === null) {
        setSelection(null)
      }
      if (
        kind === 'activate' &&
        Array.isArray(value) &&
        value.length <= 100 &&
        value.every((id) => /^[a-f0-9-]{36}$/.test(id))
      ) {
        activate(value)
      }
      if (
        kind === 'selection' &&
        value?.kind === 'text' &&
        typeof value.quote === 'string' &&
        value.quote.length <= 1200 &&
        typeof value.prefix === 'string' &&
        value.prefix.length <= 120 &&
        typeof value.suffix === 'string' &&
        value.suffix.length <= 120
      ) {
        setSelection(value)
      }
      if (
        kind === 'object' &&
        value?.kind === 'object' &&
        typeof value.anchorId === 'string' &&
        /^[a-z][\w.-]{0,79}$/.test(value.anchorId) &&
        typeof value.label === 'string' &&
        value.label.length <= 160
      ) {
        openAnchor(value)
      }
      if (kind === 'locations' && Array.isArray(value) && value.length <= 100) {
        setLocations(
          Object.fromEntries(
            value
              .filter((item) => typeof item?.id === 'string' && typeof item.located === 'boolean')
              .map((item) => [item.id, item.located]),
          ),
        )
      }
      if (kind === 'jump' && value === false) {
        setError(t('inline-review.this-comment-cannot-be-reliably-located-in'))
      }
    },
    [activate, openAnchor],
  )
  useEffect(() => {
    if (!available || !isMarkdown) {
      return
    }
    const body = paneBody.current
    const root = body?.querySelector('article.document')
    if (!root) {
      return
    }
    const blocks = pick
      ? Array.from(root.querySelectorAll(MARKDOWN_REVIEW_BLOCKS)).filter(hasMarkdownReviewText)
      : []
    for (const block of blocks) {
      block.tabIndex = 0
      block.setAttribute('data-markdown-review-block', '')
    }

    function handlePick(event) {
      const image = event.target.closest('.markdown-review-image[role="button"]')
      const block =
        pick &&
        !event.target.closest('[data-wp-asset]') &&
        event.target.closest('[data-markdown-review-block]')
      const target = image || block
      if (!target || !isReviewActivation(event, target)) {
        return
      }
      const textAnchor = !image && markdown.current?.captureBlock(block)
      if (!image && !textAnchor) {
        return
      }
      event.preventDefault()
      event.stopPropagation()
      if (textAnchor) {
        openAnchor(textAnchor)
      } else if (pick) {
        const node = image.querySelector('[data-markdown-image-anchor]')
        openAnchor({
          kind: 'object',
          anchorId: node.dataset.markdownImageAnchor,
          label: node.alt.slice(0, 160),
        })
      } else {
        activate(image.dataset.markdownReviewNotes.split(' ').filter(Boolean))
      }
    }

    // Handle this before ordinary link navigation and existing text mark activation.
    root.addEventListener('click', handlePick, true)
    root.addEventListener('keydown', handlePick, true)
    return () => {
      root.removeEventListener('click', handlePick, true)
      root.removeEventListener('keydown', handlePick, true)
      for (const block of blocks) {
        block.removeAttribute('tabindex')
        block.removeAttribute('data-markdown-review-block')
      }
    }
  }, [available, isMarkdown, paneBody, pick, revisionId, openAnchor, activate])
  function start(kind) {
    if (pick) {
      tell('pick', false)
    }
    setPick(false)
    setOpenIds([])
    setAnchor(kind === 'selection' ? selection : kind === 'page' ? { kind: 'page' } : null)
    setOpen(true)
  }
  function togglePick() {
    if (!pick) {
      setOpen(false)
    }
    setPick(!pick)
    tell('pick', !pick)
  }
  function locate(row) {
    if (isMarkdown && row.anchor.kind !== 'page') {
      setOpen(false)
    }
    requestAnimationFrame(() => {
      if (rich) {
        tell('jump', row.anchor)
      } else if ((composition || isMarkdown) && row.anchor.kind === 'object') {
        const target = objectTarget(row)
        if (target) {
          revealReviewTarget(target, paneBody.current)
        } else {
          setError(t('inline-review.this-comment-cannot-be-reliably-located-in'))
        }
      } else if (!markdown.current?.jump(row.anchor)) {
        setError(t('inline-review.this-comment-cannot-be-reliably-located-in'))
      }
    })
  }
  useEffect(() => {
    if (!available) {
      return
    }
    const load = () => {
      if (!document.hidden) {
        reload()
      }
    }
    const timer = setInterval(load, 15000)
    window.addEventListener('focus', load)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', load)
    }
  }, [available, reload])
  return {
    available,
    rich,
    canPick: rich || composition || isMarkdown,
    openCount,
    openIds,
    setOpenIds,
    reference,
    rows,
    next,
    selection,
    anchor,
    command,
    receive,
    open,
    setOpen,
    setAnchor,
    locations,
    error,
    pick,
    start,
    togglePick,
    reload,
    locate,
    hasChanges: rows.some((row) => row.status === 'open'),
  }
}

function ReviewComposer({
  title,
  anchor,
  label,
  initial = '',
  onClose,
  onSave,
  action = t('inline-review.add-comment'),
}) {
  const [text, setText] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const form = useId()
  const request = useRef(null)
  async function submit(event) {
    event.preventDefault()
    if (busy || !text.trim()) {
      return
    }
    if (request.current?.text !== text) {
      request.current = { text, id: crypto.randomUUID() }
    }
    setBusy(true)
    setError('')
    try {
      await onSave(text, request.current.id)
    } catch (error) {
      setError(error.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <MobilePanel
      title={title}
      onClose={onClose}
      variant="mobile-modal review-composer"
      overlay
      footer={
        <>
          <button type="button" className="button" onClick={onClose}>
            {t('explorer.cancel')}
          </button>
          <button className="button primary" form={form} disabled={busy || !text.trim()}>
            {action}
          </button>
        </>
      }
    >
      <form id={form} className="review-compose" onSubmit={submit}>
        {anchor && anchor.kind !== 'page' && <blockquote>{anchorText(anchor)}</blockquote>}
        <DictationField
          multiline
          label={label}
          rows="3"
          required
          maxLength={1600}
          value={text}
          placeholder={t('inline-review.you-can-also-listen-to-system-keyboards')}
          onValueChange={setText}
        />
        {error && <p role="alert">{error}</p>}
      </form>
    </MobilePanel>
  )
}

function ReviewRow({ row, controller, api, focus }) {
  const [mode, setMode] = useState(null)
  const [history, setHistory] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const node = useRef(null)
  const more = useRef(null)
  const historical = row.reference.revisionId !== controller.reference.revisionId
  const located = controller.locations[row.id]
  useEffect(() => {
    if (focus && node.current) {
      node.current.focus({ preventScroll: true })
      node.current.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
  }, [focus])
  async function change(action, note, id = crypto.randomUUID()) {
    await api('/api/reviews/update', {
      workspaceId: row.reference.workspaceId,
      id: row.id,
      expectedVersion: row.version,
      action,
      requestId: id,
      ...(note ? { note } : {}),
    })
    setMode(null)
    setHistory(null)
    controller.reload()
  }
  async function status() {
    setBusy(true)
    setError('')
    try {
      await change(row.status === 'open' ? 'resolve' : 'reopen')
    } catch (error) {
      setError(error.message)
    } finally {
      setBusy(false)
    }
  }
  async function showHistory() {
    try {
      if (history) {
        setHistory(null)
        return
      }
      const item = await api(
        reviewPath('/item', { workspaceId: row.reference.workspaceId, id: row.id }),
      )
      setHistory(item.history)
    } catch (error) {
      setError(error.message)
    }
  }
  return (
    <li className={'review-note' + (focus ? ' review-focused' : '')} ref={node} tabIndex={-1}>
      <div className="review-thread-top">
        <span className="review-meta">
          {row.author} ·{' '}
          {new Date(row.createdAt).toLocaleString(locale, {
            month: 'numeric',
            day: 'numeric',
            hour: 'numeric',
            minute: '2-digit',
          })}
          {row.status === 'resolved' ? t('inline-review.solved') : t('inline-review.pending')}
          {historical ? t('inline-review.historical-revision') : ''}
          {located === false ? t('inline-review.current-body-is-not-located') : ''}
        </span>
        <div className="review-actions">
          <IconAction
            icon={CornerUpLeft}
            label={t('collaboration.reply')}
            onClick={() => setMode('reply')}
          />
          <IconAction
            icon={row.status === 'open' ? Check : RotateCcw}
            label={row.status === 'open' ? t('inline-review.solve') : t('inline-review.reopen')}
            disabled={busy}
            onClick={status}
          />
          <details className="review-more" ref={more}>
            <summary
              aria-label={t('inline-review.more-notes-operations')}
              title={t('inline-review.more-notes-operations')}
            >
              <MoreHorizontal size={17} />
            </summary>
            <div>
              {historical && (
                <a
                  href={
                    '/w/' +
                    row.reference.workspaceId +
                    '?content=' +
                    row.reference.contentId +
                    '&revision=' +
                    row.reference.revisionId
                  }
                >
                  {t('inline-review.open-original-revision')}
                </a>
              )}
              {row.canEdit && (
                <button
                  type="button"
                  className="button"
                  onClick={() => {
                    more.current.open = false
                    setMode('edit')
                  }}
                >
                  {t('inline-review.edit-your-own-comments')}
                </button>
              )}
              <button
                type="button"
                className="button"
                onClick={() => {
                  more.current.open = false
                  showHistory()
                }}
              >
                {history ? t('inline-review.put-the-record-away') : t('inline-review.view-records')}
              </button>
            </div>
          </details>
        </div>
      </div>
      <button
        type="button"
        className="review-quote"
        aria-label={t('inline-review.position-body')}
        disabled={located !== true}
        onClick={() => controller.locate(row)}
      >
        {anchorText(row.anchor)}
      </button>
      <button
        type="button"
        className="review-text review-locate"
        disabled={located !== true}
        onClick={() => controller.locate(row)}
      >
        {row.note}
      </button>
      {error && (
        <p className="review-meta" role="alert">
          {error}{' '}
          <button type="button" onClick={() => controller.reload()}>
            {t('assets.try-again')}
          </button>
        </p>
      )}
      {history && (
        <ul className="review-history">
          {history.map((line) => (
            <li key={line.sequence}>
              <span>
                {
                  {
                    create: t('inline-review.add'),
                    edit: t('experience-visual-components.edit'),
                    reply: t('collaboration.reply'),
                    resolve: t('inline-review.solve'),
                    reopen: t('inline-review.reopen'),
                  }[line.kind]
                }{' '}
                · {line.actor}
              </span>
              {line.note && <p className="review-text">{line.note}</p>}
              {line.processedRevisionId && (
                <a
                  href={
                    '/w/' +
                    row.reference.workspaceId +
                    '?content=' +
                    row.reference.contentId +
                    '&revision=' +
                    line.processedRevisionId
                  }
                >
                  {t('inline-review.view-processing-revisions')}
                </a>
              )}
            </li>
          ))}
        </ul>
      )}
      {mode && (
        <ReviewComposer
          title={
            mode === 'edit' ? t('inline-review.edit-comment') : t('inline-review.reply-to-comment')
          }
          anchor={row.anchor}
          label={mode === 'edit' ? t('inline-review.modify-remarks') : t('inline-review.reply')}
          initial={mode === 'edit' ? row.note : ''}
          onClose={() => setMode(null)}
          onSave={(text, id) => change(mode, text, id)}
          action={t('explorer.save')}
        />
      )}
    </li>
  )
}

export function ReviewDialog({ controller, api }) {
  const [filter, setFilter] = useState('open')
  useEffect(() => {
    if (controller.openIds.length) {
      setFilter('open')
    }
  }, [controller.openIds])
  if (!controller.open) {
    return null
  }
  if (controller.anchor) {
    return (
      <ReviewComposer
        title={t('inline-review.inline-comments')}
        label={t('inline-review.remarks')}
        anchor={controller.anchor}
        onClose={() => {
          controller.setAnchor(null)
          controller.setOpen(false)
        }}
        onSave={async (note, requestId) => {
          const item = await api('/api/reviews', {
            reference: controller.reference,
            anchor: controller.anchor,
            note,
            requestId,
          })
          controller.setAnchor(null)
          controller.setOpenIds([item.id])
          controller.reload()
        }}
      />
    )
  }
  const list = controller.rows.filter((row) => filter === 'all' || row.status === filter)
  const items = controller.openIds.length
    ? [
        ...list.filter((row) => controller.openIds.includes(row.id)),
        ...list.filter((row) => !controller.openIds.includes(row.id)),
      ]
    : list
  return (
    <MobilePanel
      title={t('inline-review.inline-comments')}
      onClose={() => controller.setOpen(false)}
      half
      variant="review-panel"
      actions={
        <IconAction
          icon={MessageSquarePlus}
          label={t('inline-review.page-wide-feedback')}
          onClick={() => controller.setAnchor({ kind: 'page' })}
        />
      }
    >
      <Sections
        items={[
          ['open', t('experience-components.to-do')],
          ['all', t('inline-review.all')],
          ['resolved', t('inline-review.resolved')],
        ]}
        value={filter}
        onChange={setFilter}
        label={t('inline-review.filter-comments')}
      />
      {controller.error && (
        <p role="alert">
          {controller.error}{' '}
          <button type="button" onClick={() => controller.reload()}>
            {t('assets.try-again')}
          </button>
        </p>
      )}
      <ul className="review-list">
        {items.map((row) => (
          <ReviewRow
            key={row.id}
            row={row}
            api={api}
            controller={controller}
            focus={row.id === controller.openIds[0]}
          />
        ))}
      </ul>
      {!items.length && (
        <p className="review-meta">{t('inline-review.this-view-is-not-commented-on')}</p>
      )}
      {controller.next && (
        <button type="button" className="button" onClick={() => controller.reload(controller.next)}>
          {t('inline-review.early-comment')}
        </button>
      )}
    </MobilePanel>
  )
}
