import { startSession, useReadingPosition } from './session-restore.js'
import { LoadingPlaceholder } from './loading-feedback.jsx'
import {
  appHref,
  appLocation,
  appRequest,
  galleryMode,
  readPreference,
  writePreference,
} from './browser-runtime.js'
import { localizeError, t, locale } from './i18n.js'
import { WorkspaceActivity } from './workspace-activity.jsx'
import { usePaneWorkspace } from './pane-workspace.jsx'
import { readWorkspaceLink } from '../src/workspace-link.js'
import { openPaneReference, returnFromPane } from './pane-navigation.js'
import { IconAction, ShellBar } from './mobile-ui.jsx'
import { ReviewDialog, useInlineReview } from './inline-review.jsx'
import React, {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { createRoot } from 'react-dom/client'
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  BookOpen,
  ChevronDown,
  CircleHelp,
  Code2,
  Copy,
  FileCode2,
  FileText,
  Film,
  FolderOpen,
  Image,
  Layers3,
  LayoutList,
  Download,
  Link2,
  Maximize2,
  MessagesSquare,
  Minimize2,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Square,
  TextSelect,
  Upload,
  X,
} from 'lucide-react'
import { version } from '../package.json'
import { ContextDialog, referenceFor, useDisplaySession } from './collaboration.jsx'
import { copyContentBody, SourceView } from './content-source.jsx'
import { ImageAnnotations } from './image-annotations.jsx'
import { DictationField, DictationProvider } from './dictation.jsx'
import { ShellMenu, ShellMenuItem } from './shell-menu.jsx'
import { Explorer } from './explorer.jsx'
import { WorkspaceIcon, WorkspaceIconEditor } from './workspace-icon.jsx'
import { AssetPdf, AssetUploader, MarkdownDocument } from './assets.jsx'
const LazyExperienceDocument = lazy(() =>
  import('./experience.jsx').then((m) => ({ default: m.ExperienceDocument })),
)
function ExperienceDocument(props) {
  return (
    <Suspense fallback={<LoadingPlaceholder label={t('main.opening-interactive-page')} />}>
      <LazyExperienceDocument {...props} />
    </Suspense>
  )
}
import './style.css'

const FileBrowser = lazy(() => import('./file-browser.jsx'))
import TaskPortal from './tasks/portal.jsx'
import GlobalHome from './global-home.jsx'
import { useInstall } from './pwa.jsx'
import { SettingsPage } from './settings.jsx'
import { useAppearance } from './appearance.js'
import { registerWorker } from './tasks/common.jsx'
import './craft.css'
const kinds = {
  experience: [LayoutList, t('main.interactive-pages')],
  html: [Code2, t('main.app')],
  markdown: [BookOpen, t('main.document')],
  text: [FileText, t('main.text')],
  image: [Image, t('file-browser.picture')],
  video: [Film, t('file-browser.video')],
  pdf: [FileText, 'PDF'],
  file: [FileText, t('file-browser.file')],
}
const stamp = (value) =>
  value
    ? new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(
        new Date(value),
      )
    : ''
const emptyLayout = {
  panes: [null, null],
  spaces: [null, null],
  trails: [[], []],
  split: false,
  ratio: 55,
}
const pageSize = 20
const workspaceSidebarButtonWidth = 380
const workspaceSplitButtonWidth = 424
const compactWidth = 880
const shellKey = 'workpane.shell'
const densities = {
  auto: t('main.automatic'),
  normal: t('main.normal'),
  compact: t('main.compact'),
}

async function api(path, input, signal) {
  const response = await appRequest(path, {
    method: input ? 'POST' : 'GET',
    headers: input ? { 'Content-Type': 'application/json' } : undefined,
    body: input ? JSON.stringify(input) : undefined,
    signal,
  })
  const result = await response.json()
  if (!response.ok) {
    const error = new Error(result.error ?? t('main.request-failed'))
    Object.assign(error, result)
    error.status = response.status
    error.message = localizeError(error.message)
    throw error
  }
  return result
}
function readLocal(key) {
  try {
    return JSON.parse(readPreference(key))
  } catch {
    return null
  }
}
function writeLocal(key, value) {
  try {
    writePreference(key, JSON.stringify(value))
  } catch {
    /* Storage can be disabled. */
  }
}
function readRecent(id) {
  const saved = readLocal('workpane.recent.' + id)
  return Array.isArray(saved) ? saved : []
}
function getLayout(id, reference, startsInCatalog) {
  const cached = { ...emptyLayout, ...readLocal('workpane.layout.' + id), trails: [[], []] }
  if (reference) {
    return {
      ...cached,
      active: 0,
      spaces: [id, cached.spaces[1]],
      panes: [reference, cached.panes[1]],
    }
  }
  if (startsInCatalog) {
    return { ...cached, panes: [null, cached.panes[1]], spaces: [id, cached.spaces[1]] }
  }
  const navigation = galleryMode ? null : history.state?.workpanePaneNavigation
  return navigation?.workspaceId === id
    ? { ...cached, panes: navigation.panes, spaces: navigation.spaces, trails: navigation.trails }
    : cached
}
function Button({
  icon: Icon,
  label,
  title = label,
  onClick,
  onPointerDown,
  active,
  disabled,
  children,
  className = '',
  buttonRef,
}) {
  return (
    <button
      type="button"
      ref={buttonRef}
      title={title}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      className={`button ${children ? '' : 'icon-button'} ${className}`}
      onClick={onClick}
      onPointerDown={onPointerDown}
    >
      {Icon && <Icon size={17} aria-hidden="true" />}
      {children}
    </button>
  )
}
function EmptyPaneContent({ loading, kind }) {
  if (loading) {
    return (
      <LoadingPlaceholder
        label={t('file-browser.opening')}
        shape={kind === 'pdf' ? 'pdf' : 'document'}
      />
    )
  }
  return (
    <div className="blank">
      <Layers3 size={32} />
      <p>{t('main.nothing-open-in-this-pane')}</p>
    </div>
  )
}

function Pane({
  session,
  initialOffset,
  workspaceId,
  workspaceTitle,
  goBack,
  canGoBack,
  homeContentId,
  reference,
  current,
  index,
  active,
  hidden,
  maximized,
  setActive,
  toggleMax,
  openLibrary,
  setReference,
  report,
  saveSelection,
  recordVisit,
  restore,
  suspended,
  workspacePending,
}) {
  const [displayed, setDisplayed] = useState(null)
  const [loading, setLoading] = useState(false)
  const [retry, setRetry] = useState(0)
  const [revisions, setRevisions] = useState(null)
  const [error, setError] = useState('')
  const [feedback, setFeedback] = useState('')
  const [bodyCopy, setBodyCopy] = useState('idle')
  const [showSource, setShowSource] = useState(false)
  const copyRequest = useRef(null)
  const sharedQuote = useRef('')
  const feedbackTimer = useRef(null)
  const versionRequest = useRef(null)
  const frameLoad = useRef(null)
  const paneBody = useRef(null)
  const [selectionSaved, setSelectionSaved] = useState(false)
  const id = reference?.id
  const rev = reference?.follow ? current?.revisionId : reference?.rev
  const currentStatus = current?.status
  const data = id && displayed?.workspaceId === workspaceId ? displayed : null
  const opening = !error && (loading || workspacePending)
  const visited = useRef(null)
  const saveScroll = useCallback((top) => session.scroll(index, top), [session, index])
  useReadingPosition({
    body: paneBody,
    offset: initialOffset,
    visible: !hidden && !suspended && !showSource,
    ready: Boolean(id && data?.id === id && !opening && !error),
    reference,
    save: saveScroll,
  })
  function reveal(next, message = '') {
    clearTimeout(frameLoad.current?.timer)
    frameLoad.current = null
    setDisplayed(next)
    setLoading(false)
    setError(message)
    setRevisions(null)
    sharedQuote.current = ''
    setBodyCopy('idle')
    setShowSource(false)
    setSelectionSaved(false)
    if (next?.id !== data?.id) {
      paneBody.current?.scrollTo(0, 0)
    }
  }
  useLayoutEffect(() => {
    const controller = new AbortController()
    setError('')
    setFeedback('')
    if (!id) {
      reveal(null)
    } else {
      setLoading(true)
      const request = {
        result: null,
        timer: setTimeout(() => {
          controller.abort()
          reveal(null, t('main.page-loading-timeout'))
        }, 30_000),
      }
      frameLoad.current = request
      const params = new URLSearchParams({ workspaceId })
      if (rev) {
        params.set('revision', rev)
      }
      api('/api/content/' + encodeURIComponent(id) + '?' + params, null, controller.signal)
        .then((result) => {
          if (controller.signal.aborted) {
            return
          }
          reveal(result)
        })
        .catch((error) => {
          if (!controller.signal.aborted) {
            reveal(null, error.message)
          }
        })
    }
    return () => {
      controller.abort()
      clearTimeout(frameLoad.current?.timer)
      frameLoad.current = null
      copyRequest.current?.abort()
      versionRequest.current?.abort()
      clearTimeout(feedbackTimer.current)
    }
  }, [id, rev, workspaceId, currentStatus, retry])
  const trashed = currentStatus === 'trashed' || (data?.id === id && data?.status === 'trashed')
  const review = useInlineReview({
    data,
    paneBody,
    api,
    available:
      !hidden &&
      !showSource &&
      !trashed &&
      data?.id === id &&
      Boolean(data && ['markdown', 'experience'].includes(data.kind)),
  })
  useEffect(() => {
    if (!active && review.open) {
      review.setOpen(false)
    }
  }, [active, review.open])
  const visitKey = reference?.visit ?? id
  useEffect(() => {
    if (
      !hidden &&
      data?.id === id &&
      id &&
      data.status === 'active' &&
      !trashed &&
      visitKey !== visited.current
    ) {
      visited.current = visitKey
      recordVisit(workspaceId, data.id)
    }
  }, [hidden, data, id, trashed, visitKey, workspaceId, recordVisit])
  const update =
    !loading &&
    !trashed &&
    !reference?.follow &&
    data &&
    current &&
    current.currentRevision !== data.revisionId
  const displayTitle =
    data?.revisionId === current?.currentRevision ? current?.title : (data?.title ?? current?.title)
  function selectedQuote() {
    const selected = window.getSelection()
    const article = paneBody.current?.querySelector('.rendered-view:not([hidden])')
    return article?.contains(selected?.anchorNode) && article.contains(selected?.focusNode)
      ? selected.toString().trim().slice(0, 1500)
      : ''
  }
  function announce(message) {
    setFeedback(message)
    clearTimeout(feedbackTimer.current)
    feedbackTimer.current = setTimeout(() => setFeedback(''), 1800)
  }
  async function publishTextSelection() {
    const quote = sharedQuote.current || selectedQuote()
    sharedQuote.current = ''
    try {
      if (!quote && !selectionSaved) {
        report(t('main.share-text-selection'), t('main.select-a-text-in-the-current-pane'))
        return
      }
      await saveSelection(index + 1, referenceFor(data), quote ? { kind: 'text', quote } : null)
      setSelectionSaved(Boolean(quote))
      if (quote) {
        window.getSelection()?.removeAllRanges()
      }
      announce(quote ? t('main.shared-selection') : t('main.cleared-shared-selection'))
    } catch (error) {
      report(t('main.select-save-failed'), error.message)
    }
  }
  function navigateContent(contentId, revisionId, targetSpace) {
    if (suspended) {
      return
    }
    const target = targetSpace === workspaceId ? (contentId ?? homeContentId) : contentId
    if (target || targetSpace !== workspaceId) {
      setReference(
        index,
        target ? { id: target, rev: revisionId ?? undefined, follow: !revisionId } : null,
        targetSpace,
      )
    }
  }
  function navigateFromExperience(link) {
    const target = readWorkspaceLink(appLocation(link), location.origin)
    if (target) {
      navigateContent(target.contentId, target.revisionId, target.workspaceId)
    }
  }
  const hasBody = !trashed && data && ['html', 'markdown', 'text', 'experience'].includes(data.kind)
  async function copyBody() {
    const controller = new AbortController()
    copyRequest.current = controller
    setBodyCopy('busy')
    try {
      const fallback = await copyContentBody(data, api, controller.signal)
      if (controller.signal.aborted) {
        return
      }
      if (fallback === null) {
        setBodyCopy('idle')
        announce(t('main.text-copied'))
      } else {
        setBodyCopy('idle')
        report(t('main.copy-text'), fallback, true)
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        setBodyCopy('idle')
        report(t('main.copy-text'), error.message)
      }
    }
  }

  async function copyLink() {
    const url = new URL(appHref(data.link), location.origin).href
    try {
      await navigator.clipboard.writeText(url)
      announce(t('main.link-copied'))
    } catch {
      report(t('file-browser.copy-link'), url)
    }
  }

  return (
    <section
      className={'pane' + (active ? ' active-pane' : '')}
      hidden={hidden}
      aria-label={t('main.pane-0', index + 1)}
      onPointerDown={() => setActive(index)}
      onFocus={() => setActive(index)}
    >
      <header className="pane-bar" data-opening={opening || undefined}>
        {canGoBack && (
          <Button
            icon={ArrowLeft}
            label={t('main.pane') + (index + 1) + t('main.back')}
            onClick={() => goBack(index)}
          />
        )}
        <Button
          icon={data ? kinds[data.kind][0] : Square}
          label={t('main.open-contents-to-pane-0', index + 1)}
          title={displayTitle ?? t('main.open-content')}
          className="pane-select"
          onClick={() => openLibrary(index)}
        >
          <span>
            {displayTitle ?? t('main.open-content')}
            {workspaceTitle && <small className="pane-space-label">{workspaceTitle}</small>}
          </span>
          <ChevronDown size={13} aria-hidden="true" />
        </Button>
        <div className="pane-tools">
          {update && (
            <Button
              label={t('main.open-the-latest-version')}
              className="update"
              onClick={() => setReference(index, { id, rev: current.currentRevision })}
            >
              {t('main.updated')}
            </Button>
          )}
          {data && !trashed && !loading && (
            <ShellMenu
              key={data.revisionId}
              label={t('main.pane-0-actions', index + 1)}
              icon={MoreHorizontal}
              onOpen={() => {
                sharedQuote.current = selectedQuote()
              }}
            >
              {({ section, setSection, run }) =>
                section === 'versions' ? (
                  <>
                    <ShellMenuItem icon={ArrowLeft} onClick={() => setSection(null)}>
                      {t('main.back-options')}
                    </ShellMenuItem>
                    <div className="shell-menu-note" role="presentation">
                      {data.source || 'Workpane'}
                    </div>
                    {!revisions && (
                      <div className="shell-menu-note" role="status">
                        {t('main.reading-version')}
                      </div>
                    )}
                    {revisions?.map((revision) => (
                      <ShellMenuItem
                        key={revision.id}
                        checked={revision.id === data.revisionId}
                        onClick={() => run(() => setReference(index, { id, rev: revision.id }))}
                      >
                        {stamp(revision.createdAt)} · {revision.id.slice(0, 8)}
                      </ShellMenuItem>
                    ))}
                  </>
                ) : (
                  <>
                    <ShellMenuItem
                      icon={CircleHelp}
                      onClick={() => {
                        setSection('versions')
                        if (!revisions) {
                          versionRequest.current?.abort()
                          const controller = new AbortController()
                          versionRequest.current = controller
                          api('/api/content/' + id + '/revisions', null, controller.signal)
                            .then(setRevisions)
                            .catch((error) => {
                              if (!controller.signal.aborted) {
                                setSection(null)
                                report(t('main.version-reading-failed'), error.message)
                              }
                            })
                        }
                      }}
                    >
                      {t('main.source-and-revisions')}
                    </ShellMenuItem>
                    {review.available && (
                      <ShellMenuItem
                        icon={MessagesSquare}
                        onClick={() => run(() => review.start('list'))}
                      >
                        {t('inline-review.inline-comments')}
                      </ShellMenuItem>
                    )}
                    {review.available && review.selection && (
                      <ShellMenuItem
                        icon={TextSelect}
                        onClick={() => run(() => review.start('selection'))}
                      >
                        {t('main.comment-on-selection')}
                      </ShellMenuItem>
                    )}
                    {!showSource && ['markdown', 'text'].includes(data.kind) && (
                      <ShellMenuItem icon={TextSelect} onClick={() => run(publishTextSelection)}>
                        {selectionSaved
                          ? t('main.clear-or-update-sharing-options')
                          : t('main.share-selected-text')}
                      </ShellMenuItem>
                    )}
                    <ShellMenuItem icon={Link2} onClick={() => run(copyLink)}>
                      {t('main.copy-version-link')}
                    </ShellMenuItem>
                    {data.download && (
                      <ShellMenuItem
                        icon={Download}
                        onClick={() =>
                          run(() => {
                            const link = document.createElement('a')
                            link.href = data.download
                            link.click()
                          })
                        }
                      >
                        {t('main.download-original')}
                      </ShellMenuItem>
                    )}
                    {hasBody && (
                      <>
                        <ShellMenuItem
                          icon={Copy}
                          disabled={bodyCopy === 'busy'}
                          onClick={() => run(copyBody)}
                        >
                          {data.kind === 'experience'
                            ? t('main.copy-page-source')
                            : t('main.copy-text')}
                        </ShellMenuItem>
                        <ShellMenuItem
                          icon={FileCode2}
                          onClick={() => run(() => setShowSource((value) => !value))}
                        >
                          {showSource ? t('main.back-to-content') : t('main.view-source')}
                        </ShellMenuItem>
                      </>
                    )}
                  </>
                )
              }
            </ShellMenu>
          )}
          {review.available && (
            <div className="pane-review-tools">
              {review.canPick && (
                <IconAction
                  icon={TextSelect}
                  label={t('main.select-control-comment')}
                  title={
                    review.pick ? t('main.unselect-control') : t('main.select-control-comment')
                  }
                  aria-pressed={review.pick}
                  onClick={review.togglePick}
                />
              )}
              <IconAction
                icon={MessagesSquare}
                label={t('inline-review.inline-comments')}
                aria-pressed={review.open}
                onClick={() => (review.open ? review.setOpen(false) : review.start('list'))}
              >
                {review.openCount > 0 && (
                  <span className="pane-review-count">{review.openCount}</span>
                )}
              </IconAction>
            </div>
          )}
          {review.available && review.selection && (
            <Button
              icon={MessagesSquare}
              label={t('main.comment-on-selection')}
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => review.start('selection')}
            />
          )}
          <Button
            icon={maximized ? Minimize2 : Maximize2}
            label={maximized ? t('main.restore-layout') : t('main.maximize-the-pane')}
            onClick={() => toggleMax(index)}
          />
        </div>
      </header>
      {review.pick && review.available && (
        <span className="pane-review-prompt" role="status">
          {t(
            data?.kind === 'markdown'
              ? 'main.pick-markdown-area'
              : 'main.click-on-a-control-with-a-contour',
          )}
        </span>
      )}
      <div
        className="pane-body"
        ref={paneBody}
        aria-busy={opening || undefined}
        data-review-picking={(review.pick && review.available) || undefined}
      >
        {feedback && (
          <span className="pane-feedback" role="status">
            {feedback}
          </span>
        )}
        {showSource && hasBody && <SourceView key={data.revisionId} content={data} api={api} />}
        <div className="rendered-view" hidden={showSource && !trashed}>
          {trashed ? (
            <div className="blank" role="status">
              <p>{t('main.this-item-is-in-the-trash')}</p>
              <Button label={t('main.select-other-contents')} onClick={() => openLibrary(index)}>
                {t('main.select-other-contents')}
              </Button>
              <Button label={t('main.restore-this-content')} onClick={() => restore(id)}>
                {t('main.restore-this-content')}
              </Button>
            </div>
          ) : error ? (
            <div className="blank" role="alert">
              <p>{error}</p>
              <Button label={t('assets.try-again')} onClick={() => setRetry((value) => value + 1)}>
                {t('assets.try-again')}
              </Button>
              <Button
                icon={BookOpen}
                label={t('main.select-other-contents')}
                onClick={() => openLibrary(index)}
              >
                {t('main.select-other-contents')}
              </Button>
            </div>
          ) : !data ? (
            <EmptyPaneContent loading={Boolean(id || opening)} kind={current?.kind} />
          ) : data.kind === 'experience' ? (
            <ExperienceDocument
              key={data.revisionId}
              artifact={data.experience}
              reference={data}
              navigate={navigateFromExperience}
              api={api}
              review={review.available ? review : null}
            />
          ) : data.kind === 'markdown' ? (
            <MarkdownDocument
              markup={data.markup}
              embeds={data.embeds}
              navigate={navigateContent}
              review={review.available ? review : null}
            />
          ) : data.kind === 'html' ? (
            <div className="blank">
              <p>{t('main.the-old-interactive-format-of-this-page')}</p>
              <Button onClick={() => setShowSource(true)}>{t('main.view-source')}</Button>
            </div>
          ) : data.kind === 'text' ? (
            <pre className="document plaintext">{data.text}</pre>
          ) : data.kind === 'image' ? (
            <ImageAnnotations key={data.revisionId} content={data} api={api} />
          ) : data.kind === 'pdf' || data.kind === 'file' ? (
            <div className="asset-pane">
              {data.kind === 'pdf' ? (
                <AssetPdf key={data.revisionId} url={data.preview} />
              ) : (
                <p className="asset-source">
                  {t('main.this-format-can-be-downloaded-for-viewing')}
                </p>
              )}
              <a className="asset-download" href={data.download}>
                {t('main.download-original')}
              </a>
            </div>
          ) : (
            <figure className="media">
              <video
                src={data.preview}
                controls
                playsInline
                preload="metadata"
                aria-label={data.title}
              />
            </figure>
          )}
        </div>
      </div>
      {!suspended && review.available && (
        <ReviewDialog key={data.revisionId} controller={review} api={api} />
      )}
    </section>
  )
}

function App({
  session,
  resumed,
  entryPath,
  entrySearch = '',
  directory = false,
  suspended = false,
  showCatalog = false,
  navigate,
}) {
  const query = new URLSearchParams(entrySearch)
  const revision = query.get('revision')
  const startsInCatalog = query.get('view') === 'contents'
  const deepLink = query.has('content')
    ? { id: query.get('content'), rev: revision ?? undefined, follow: !revision }
    : null
  const initialId = directory ? '' : entryPath.split('/')[2]

  const workbench = useRef(null)
  const upload = useRef(null)
  const topMenu = useRef(null)
  const restoreFocus = useRef(null)
  const focusTransition = useRef(false)
  const preservedSelection = useRef(null)
  const [width, setWidth] = useState(() => document.documentElement.clientWidth)
  const [shell, setShell] = useState(() => {
    const saved = readLocal(shellKey)
    return {
      choice: Object.hasOwn(densities, saved?.choice) ? saved.choice : 'auto',
      focused: !directory && saved?.focused === true,
    }
  })
  const density =
    shell.choice === 'auto' ? (width < compactWidth ? 'compact' : 'normal') : shell.choice
  const floatingLibrary = width < compactWidth || density === 'compact'
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const nextWidth = entry.contentRect.width
      if (nextWidth > 0) {
        setWidth(nextWidth)
      }
    })
    observer.observe(workbench.current)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    if (!directory) {
      writeLocal(shellKey, shell)
    }
  }, [directory, shell])
  useEffect(() => {
    if (!suspended) {
      return
    }
    for (const dialog of workbench.current?.querySelectorAll('dialog[open]') || []) {
      dialog.close()
    }
    setActivityOpen(false)
  }, [suspended])
  useEffect(() => {
    if (focusTransition.current) {
      focusTransition.current = false
      const control = shell.focused ? restoreFocus.current : topMenu.current
      control?.focus({ preventScroll: true })
    }
    const range = preservedSelection.current
    preservedSelection.current = null
    if (
      range &&
      !range.collapsed &&
      range.startContainer.isConnected &&
      range.endContainer.isConnected
    ) {
      const selection = window.getSelection()
      selection?.removeAllRanges()
      selection?.addRange(range)
    }
  }, [shell.focused, shell.choice])

  function rememberSelection() {
    const selection = window.getSelection()
    const content = selection?.anchorNode?.parentElement?.closest('.pane-body')
    preservedSelection.current =
      selection?.rangeCount && !selection.isCollapsed && content?.contains(selection.focusNode)
        ? selection.getRangeAt(0).cloneRange()
        : null
  }
  function changeFocus(focused) {
    focusTransition.current = true
    setShell((value) => ({ ...value, focused }))
  }

  const [layoutId, setLayoutId] = useState(initialId || '')
  const [sections, setSections] = useState([])
  const [spacesLoading, setSpacesLoading] = useState(true)
  const [online, setOnline] = useState(navigator.onLine)
  useEffect(() => {
    const changed = () => {
      setOnline(navigator.onLine)
      if (navigator.onLine) {
        setRefresh((x) => x + 1)
      }
    }
    window.addEventListener('online', changed)
    window.addEventListener('offline', changed)
    return () => {
      window.removeEventListener('online', changed)
      window.removeEventListener('offline', changed)
    }
  }, [])
  const [filter, setFilter] = useState('')
  const [page, setPage] = useState(0)
  const [archivedWorkspaces, setArchivedWorkspaces] = useState(false)
  const [changingWorkspaceStatus, setChangingWorkspaceStatus] = useState(false)
  const [hasNext, setHasNext] = useState(false)
  const [layout, setLayout] = useState(
    () => resumed?.layout ?? getLayout(initialId || '', deepLink, startsInCatalog),
  )
  const [awaitingFirstSelection, setAwaitingFirstSelection] = useState(
    resumed?.awaitingFirstSelection ?? (startsInCatalog && !deepLink),
  )
  const [active, setActive] = useState(() =>
    layout.split && (resumed?.active ?? layout.active) === 1 ? 1 : 0,
  )
  const [max, setMax] = useState(resumed?.max ?? null)
  const [drawer, setDrawer] = useState(startsInCatalog || awaitingFirstSelection)
  const [sidebar, setSidebar] = useState(resumed?.sidebar ?? true)
  const [fileBrowserAvailable, setFileBrowserAvailable] = useState(false)
  const [taskPortalAvailable, setTaskPortalAvailable] = useState(null)
  useEffect(() => {
    const controller = new AbortController()
    api('/api/file-browser', null, controller.signal)
      .then((value) => setFileBrowserAvailable(Boolean(value.available)))
      .catch(() => {})
    api('/api/version', null, controller.signal)
      .then((value) => setTaskPortalAvailable(Boolean(value.tasks)))
      .catch(() => {})
    return () => controller.abort()
  }, [directory])
  const [mode, setMode] = useState(directory ? 'workspaces' : 'content')
  const [browsedWorkspaceId, setBrowsedWorkspaceId] = useState(null)
  const [refresh, setRefresh] = useState(0)
  const spaceIds = layout.spaces.map((id) => id || layoutId)
  const firstSpace = usePaneWorkspace(spaceIds[0], refresh, api)
  const secondSpace = usePaneWorkspace(
    spaceIds[1] !== spaceIds[0] ? spaceIds[1] : null,
    refresh,
    api,
  )
  const rightSpace = spaceIds[1] === spaceIds[0] ? firstSpace : secondSpace
  const paneSpaces = [firstSpace, rightSpace]
  const workspaceId = spaceIds[active]
  const workspace = paneSpaces[active]?.data
  const libraryWorkspaceId = browsedWorkspaceId ?? workspaceId
  const libraryPane = spaceIds.indexOf(libraryWorkspaceId)
  const browsedSpace = usePaneWorkspace(libraryPane < 0 ? libraryWorkspaceId : null, refresh, api)
  const librarySpace = libraryPane < 0 ? browsedSpace : paneSpaces[libraryPane]
  const libraryWorkspace = librarySpace.data
  const [recent, setRecent] = useState(() => readRecent(libraryWorkspaceId))
  const [error, setError] = useState('')
  const [notice, setNotice] = useState(null)
  const [newTitle, setNewTitle] = useState('')
  const [creating, setCreating] = useState(false)
  const initialized = useRef(false)
  const noticeDialog = useRef(null)
  const createDialog = useRef(null)
  const panels = useRef(null)
  const contextDialog = useRef(null)
  const [activityOpen, setActivityOpen] = useState(false)
  const [iconWorkspace, setIconWorkspace] = useState(null)
  const [contextOpen, setContextOpen] = useState(false)
  const views = layout.panes.flatMap((reference, index) => {
    const visible = max === null ? index === 0 || layout.split : max === index
    const space = paneSpaces[index].data
    const rev =
      reference?.rev ?? space?.content.find((item) => item.id === reference?.id)?.revisionId
    return visible && space
      ? [
          {
            workspaceId: space.id,
            pane: index + 1,
            reference:
              reference && rev
                ? { workspaceId: space.id, contentId: reference.id, revisionId: rev }
                : null,
          },
        ]
      : []
  })
  const applyDisplay = ({ reference, pane }) =>
    setReference(
      pane - 1,
      { id: reference.contentId, rev: reference.revisionId },
      reference.workspaceId,
    )
  const viewsFor = (id) =>
    views.filter((view) => view.workspaceId === id).map(({ workspaceId, ...view }) => view)
  const primaryViews = viewsFor(spaceIds[0])
  const secondaryViews = spaceIds[0] !== spaceIds[1] ? viewsFor(spaceIds[1]) : []
  const primaryDisplay = useDisplaySession(
    api,
    !galleryMode && !suspended && primaryViews.length ? spaceIds[0] : null,
    primaryViews,
    applyDisplay,
  )
  const secondaryDisplay = useDisplaySession(
    api,
    !galleryMode && !suspended && secondaryViews.length ? spaceIds[1] : null,
    secondaryViews,
    applyDisplay,
  )
  const displayFor = (index) =>
    index === 1 && spaceIds[1] !== spaceIds[0] ? secondaryDisplay : primaryDisplay

  function report(title, value, clipboard = false) {
    setNotice({ title, value, clipboard })
  }
  useEffect(() => {
    if (notice && !noticeDialog.current.open) {
      noticeDialog.current.showModal()
    }
  }, [notice])
  function browseWorkspace(id) {
    if (directory) {
      navigate('/w/' + id + '?view=contents')
      return
    }
    if (appLocation().pathname === '/workspaces') {
      navigate('/w/' + layoutId)
    }

    setBrowsedWorkspaceId(id)
    setMode('content')
    setSidebar(true)
    setDrawer(true)
  }

  function selectWorkspace(id) {
    if (!id) {
      return
    }
    if (directory) {
      navigate('/w/' + id)
      return
    }
    setError('')
    setMode('content')
    setDrawer(false)
    setBrowsedWorkspaceId(null)
    if (!layoutId) {
      writeLocal('workpane.last', id)
      history.replaceState(null, '', appHref('/w/' + id))
      setLayoutId(id)
      return
    }
    if (appLocation().pathname === '/workspaces') {
      navigate('/w/' + layoutId)
    }
    setReference(
      active,
      id === workspaceId && workspace?.homeContentId
        ? { id: workspace.homeContentId, follow: true }
        : null,
      id,
    )
  }

  useEffect(() => {
    const controller = new AbortController()
    const status = archivedWorkspaces ? 'archived' : 'active'
    setSpacesLoading(true)
    api(
      '/api/workspaces?' + new URLSearchParams({ q: filter, offset: page * pageSize, status }),
      null,
      controller.signal,
    )
      .then((rows) => {
        setSections(rows)
        setError('')
        setHasNext(rows.length === pageSize)
        if (!initialized.current) {
          initialized.current = true
          if (!directory && !layoutId && rows.length) {
            selectWorkspace(rows[0].id)
          }
        }
      })
      .catch((error) => {
        if (error.name !== 'AbortError') {
          setError(error.message)
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setSpacesLoading(false)
        }
      })
    return () => controller.abort()
  }, [filter, page, creating, archivedWorkspaces, mode, refresh])

  useEffect(() => {
    setLayout((previous) => {
      let changed = false
      const panes = previous.panes.map((pane, index) => {
        if (pane || (index === 0 ? awaitingFirstSelection : !previous.split)) {
          return pane
        }
        const space = [firstSpace.data, rightSpace.data][index]
        if (!space || space.id !== (previous.spaces[index] || layoutId)) {
          return pane
        }
        const initial =
          space.homeContentId || space.content.find((item) => item.status === 'active')?.id
        if (!initial) {
          return pane
        }
        changed = true
        return { id: initial, follow: true, visit: crypto.randomUUID() }
      })
      return changed ? { ...previous, panes } : previous
    })
  }, [
    firstSpace.data,
    rightSpace.data,
    layout.spaces,
    layout.split,
    layout.panes,
    layoutId,
    awaitingFirstSelection,
  ])
  useLayoutEffect(() => {
    if (layoutId && !directory && !suspended) {
      session.remember({ id: layoutId, layout, active, max, sidebar, awaitingFirstSelection })
    }
  }, [
    session,
    layoutId,
    layout,
    active,
    max,
    sidebar,
    directory,
    suspended,
    awaitingFirstSelection,
  ])
  useEffect(() => {
    if (!layoutId || directory || suspended) {
      return
    }
    const { trails, ...savedLayout } = layout
    writeLocal('workpane.layout.' + layoutId, { ...savedLayout, active })
    // Scope the return trail to this browser entry, including after a reload.
    if (!galleryMode && appLocation().pathname.replace(/\/$/, '') === '/w/' + layoutId) {
      const workpanePaneNavigation = {
        workspaceId: layoutId,
        panes: layout.panes,
        spaces: layout.spaces,
        trails,
      }
      history.replaceState({ ...history.state, workpanePaneNavigation }, '', location.href)
    }
  }, [layoutId, layout, active, directory, suspended])
  useEffect(() => {
    setRecent(readRecent(libraryWorkspaceId))
  }, [libraryWorkspaceId])
  useEffect(() => {
    panels.current?.style.setProperty('--ratio', layout.ratio / (100 - layout.ratio) + 'fr')
  }, [layout.ratio, workspaceId])

  function setReference(index, reference, nextWorkspace) {
    if (suspended) {
      return
    }
    if (index === 0 && reference) {
      setAwaitingFirstSelection(false)
    }
    if (layoutId && appLocation().search) {
      history.replaceState(history.state, '', appHref('/w/' + layoutId))
    }
    setLayout((previous) =>
      openPaneReference(previous, {
        index,
        reference,
        workspaceId: nextWorkspace,
        fallbackWorkspaceId: layoutId,
        createVisitId: () => crypto.randomUUID(),
      }),
    )
    setDrawer(false)
  }
  function goBack(index) {
    setLayout((previous) => returnFromPane(previous, index))
  }
  const recordVisit = useCallback(
    (id, contentId) => {
      const entries = [
        { id: contentId, lastOpenedAt: Date.now() },
        ...readRecent(id).filter((visit) => visit.id !== contentId),
      ].slice(0, 50)
      writeLocal('workpane.recent.' + id, entries)
      if (id === libraryWorkspaceId) {
        setRecent(entries)
      }
    },
    [libraryWorkspaceId],
  )
  useEffect(() => {
    const key = 'workpane.recent.' + libraryWorkspaceId
    const sync = (event) => {
      if (event.key === key) {
        setRecent(readRecent(libraryWorkspaceId))
      }
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [libraryWorkspaceId])
  function forget(contentId) {
    const entries = readRecent(libraryWorkspaceId).filter((visit) => visit.id !== contentId)
    writeLocal('workpane.recent.' + libraryWorkspaceId, entries)
    setRecent(entries)
  }
  async function mutate(operation, input) {
    const result = await api('/api/organization/' + operation, { workspaceId, ...input })
    setRefresh((value) => value + 1)
    return result
  }
  async function saveWorkspaceIcon(id, icon) {
    const updated = await mutate('workspace', { workspaceId: id, icon })
    setSections((rows) => rows.map((row) => (row.id === id ? { ...row, icon: updated.icon } : row)))
  }
  async function restore(contentId, ownerSpace = workspaceId) {
    try {
      const result = await mutate('lifecycle', {
        workspaceId: ownerSpace,
        contentId,
        action: 'restore',
      })
      if (result.restoredToRoot) {
        report(t('explorer.recovered'), t('explorer.the-original-folder-does-not-exist-and'))
      }
    } catch (error) {
      report(t('main.restore-failed'), error.message)
    }
  }
  function openLibrary(index) {
    setBrowsedWorkspaceId(null)
    setActive(index)
    setSidebar(true)
    setDrawer(true)
    setMode('content')
  }
  function openWorkspaceCatalog() {
    setMode('workspaces')
    setSidebar(true)
    setDrawer(true)
  }
  useEffect(() => {
    if (showCatalog) {
      openWorkspaceCatalog()
    }
  }, [showCatalog])
  function closeLibrary() {
    setBrowsedWorkspaceId(null)
    setDrawer(false)
  }
  function toggleLibrary() {
    setBrowsedWorkspaceId(null)
    setMode('content')
    if (floatingLibrary) {
      setSidebar(true)
      setDrawer(!drawer)
    } else {
      setSidebar(!sidebar)
      setDrawer(false)
    }
  }
  function toggleSplit(value, axis = layout.axis || 'vertical') {
    setLayout((previous) => {
      const spaces = [...previous.spaces]
      if (value && !spaces[1]) {
        spaces[1] = spaces[active] || layoutId
      }
      return { ...previous, spaces, split: value, axis }
    })
    setMax(null)
    if (!value) {
      setActive(0)
    }
  }
  const horizontal = layout.axis === 'horizontal' && width >= 680
  async function createWorkspace(event) {
    event.preventDefault()
    if (creating) {
      return
    }
    setCreating(true)
    try {
      const created = await api('/api/workspaces', { title: newTitle })
      setNewTitle('')
      createDialog.current.close()
      selectWorkspace(created.id)
      setArchivedWorkspaces(false)
      setFilter('')
      setPage(0)
    } catch (error) {
      report(t('main.failed-to-create-workspace'), error.message)
    } finally {
      setCreating(false)
    }
  }
  async function changeWorkspaceStatus(item) {
    if (changingWorkspaceStatus) {
      return
    }
    setChangingWorkspaceStatus(true)
    const action = item.status === 'archived' ? 'restore' : 'archive'
    try {
      await api('/api/workspaces/lifecycle', { workspaceId: item.id, action })
      setPage(0)
      setRefresh((value) => value + 1)
      report(
        action === 'archive' ? t('main.workspace-archived') : t('main.workspace-restored'),
        item.title,
      )
    } catch (error) {
      report(t('main.failed-to-update-workspace'), error.message)
    } finally {
      setChangingWorkspaceStatus(false)
    }
  }
  function resize(event) {
    if (event.button !== 0) {
      return
    }
    const grip = event.currentTarget
    grip.setPointerCapture(event.pointerId)
  }
  function resizeMove(event) {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) {
      return
    }
    const bounds = panels.current.getBoundingClientRect()
    const ratio = Math.round(
      (horizontal
        ? (event.clientX - bounds.left) / bounds.width
        : (event.clientY - bounds.top) / bounds.height) * 100,
    )
    setLayout((previous) => ({ ...previous, ratio: Math.min(75, Math.max(25, ratio)) }))
  }
  const Library = directory ? 'main' : 'aside'
  const LibraryHeading = directory ? 'h1' : 'h2'

  return (
    <div
      ref={workbench}
      className={`workbench ${directory ? 'directory-workbench craft-theme ' : ''}density-${density}${floatingLibrary ? ' library-floating' : ''}${shell.focused ? ' shell-focused' : ''}`}
      data-density={shell.focused ? 'focus' : density}
      onKeyDown={(event) => {
        if (shell.focused && event.key === 'Escape' && !document.querySelector('dialog[open]')) {
          changeFocus(false)
        }
      }}
    >
      <ShellBar
        current="workspaces"
        workspace={workspaceId}
        tasks={taskPortalAvailable !== false}
        hidden={shell.focused}
        onWorkspaceCatalog={directory ? undefined : openWorkspaceCatalog}
        catalogOpen={mode === 'workspaces' && sidebar && (!floatingLibrary || drawer)}
        actions={
          !directory && (
            <div className="workspace-nav-actions" aria-label={t('main.workspace-actions')}>
              {width >= workspaceSplitButtonWidth && (
                <Button
                  icon={layout.split ? Square : LayoutList}
                  label={layout.split ? t('main.single-pane') : t('main.stacked-panes')}
                  active={layout.split}
                  onClick={() => toggleSplit(!layout.split)}
                />
              )}
              {width >= workspaceSidebarButtonWidth && (
                <Button
                  icon={(floatingLibrary ? drawer : sidebar) ? PanelLeftClose : PanelLeftOpen}
                  label={floatingLibrary ? t('main.open-sidebar') : t('main.toggle-sidebar')}
                  active={floatingLibrary ? drawer : sidebar}
                  onClick={toggleLibrary}
                />
              )}
              <ShellMenu
                label={t('main.workspace-menu')}
                icon={MoreHorizontal}
                anchorRef={topMenu}
                onOpen={rememberSelection}
              >
                {({ run }) => (
                  <>
                    <ShellMenuItem icon={Layers3} onClick={() => run(openWorkspaceCatalog)}>
                      {t('main.toggle-workspace')}
                    </ShellMenuItem>
                    {workspace && (
                      <ShellMenuItem
                        icon={Image}
                        onClick={() => run(() => setIconWorkspace(workspace))}
                      >
                        {t('main.set-the-workspace-icon')}{' '}
                      </ShellMenuItem>
                    )}
                    {width < workspaceSidebarButtonWidth && (
                      <ShellMenuItem icon={PanelLeftOpen} onClick={() => run(toggleLibrary)}>
                        {t('main.toggle-sidebar')}
                      </ShellMenuItem>
                    )}
                    {layout.split && (
                      <ShellMenuItem icon={Square} onClick={() => run(() => toggleSplit(false))}>
                        {t('main.single-pane')}
                      </ShellMenuItem>
                    )}
                    <ShellMenuItem
                      icon={LayoutList}
                      onClick={() => run(() => toggleSplit(true, 'horizontal'))}
                    >
                      {t('main.side-by-side-panes')}
                    </ShellMenuItem>
                    <ShellMenuItem
                      icon={LayoutList}
                      onClick={() => run(() => toggleSplit(true, 'vertical'))}
                    >
                      {t('main.stacked-panes')}
                    </ShellMenuItem>
                    {workspace && (
                      <ShellMenuItem
                        icon={LayoutList}
                        onClick={() => run(() => setActivityOpen(true))}
                      >
                        {t('main.workspace-activity')}
                      </ShellMenuItem>
                    )}
                    {fileBrowserAvailable && (
                      <ShellMenuItem
                        icon={FolderOpen}
                        onClick={() =>
                          run(() => (galleryMode ? navigate('/files') : location.assign('/files')))
                        }
                      >
                        {t('file-browser.file-browser')}
                      </ShellMenuItem>
                    )}
                    <ShellMenuItem
                      icon={MessagesSquare}
                      disabled={!workspace}
                      onClick={() =>
                        run(() => {
                          setContextOpen(true)
                          contextDialog.current.showModal()
                        })
                      }
                    >
                      {t('collaboration.workspace-context')}
                    </ShellMenuItem>
                    {workspace && (
                      <ShellMenuItem
                        icon={workspace.status === 'archived' ? ArchiveRestore : Archive}
                        disabled={changingWorkspaceStatus}
                        onClick={() => run(() => changeWorkspaceStatus(workspace))}
                      >
                        {workspace.status === 'archived'
                          ? t('main.restoring-workspace')
                          : t('main.archive-workspace')}
                      </ShellMenuItem>
                    )}
                    <div className="shell-menu-section" role="presentation">
                      {t('main.show-density')}
                    </div>
                    {Object.entries(densities).map(([choice, label]) => (
                      <ShellMenuItem
                        key={choice}
                        checked={shell.choice === choice}
                        onClick={() => run(() => setShell((value) => ({ ...value, choice })))}
                      >
                        {label}
                      </ShellMenuItem>
                    ))}
                    <div className="shell-menu-section" role="presentation" />
                    <ShellMenuItem icon={Maximize2} onClick={() => run(() => changeFocus(true))}>
                      {t('main.enter-focus-mode')}
                    </ShellMenuItem>
                  </>
                )}
              </ShellMenu>
            </div>
          )
        }
      />
      <div className="work-area">
        {drawer && floatingLibrary && (
          <button
            type="button"
            className="backdrop"
            aria-label={t('main.close-sidebar')}
            onClick={closeLibrary}
          />
        )}
        <Library
          className={`library ${sidebar ? '' : 'collapsed'} ${drawer ? 'drawer-open' : ''}`}
          onDragOver={(event) => {
            if (
              mode === 'content' &&
              libraryWorkspace &&
              event.dataTransfer.types.includes('Files')
            ) {
              event.preventDefault()
              event.dataTransfer.dropEffect = 'copy'
            }
          }}
          onDrop={(event) => {
            if (mode !== 'content' || !libraryWorkspace || !event.dataTransfer.files.length) {
              return
            }
            event.preventDefault()
            const folderId =
              event.target.closest('[data-upload-folder]')?.dataset.uploadFolder ?? null
            upload.current?.drop(libraryWorkspace.id, folderId, event.dataTransfer.files[0])
          }}
        >
          <div className="library-header">
            <LibraryHeading>
              {mode === 'workspaces'
                ? archivedWorkspaces
                  ? t('main.archived-workspace')
                  : t('main.all-workspaces')
                : libraryWorkspace?.title || t('main.content')}
            </LibraryHeading>
            <div className="library-actions">
              {mode === 'workspaces' && (
                <Button
                  icon={Plus}
                  label={t('main.create-workspace')}
                  onClick={() => createDialog.current.showModal()}
                />
              )}
              {mode === 'workspaces' && (
                <Button
                  icon={Archive}
                  label={
                    archivedWorkspaces
                      ? t('main.view-active-workspaces')
                      : t('main.view-archived-workspace')
                  }
                  active={archivedWorkspaces}
                  onClick={() => {
                    setArchivedWorkspaces((value) => !value)
                    setPage(0)
                  }}
                />
              )}
              {mode === 'workspaces' && !directory && (
                <Button
                  icon={BookOpen}
                  label={t('main.return-contents')}
                  onClick={() => setMode('content')}
                />
              )}
              {mode === 'content' && (
                <Button
                  icon={ArrowLeft}
                  label={t('main.all-workspaces')}
                  onClick={() => setMode('workspaces')}
                >
                  {t('main.all-workspaces')}
                </Button>
              )}
              {mode === 'content' &&
                libraryWorkspace?.status === 'archived' &&
                browsedWorkspaceId && (
                  <Button
                    icon={ArchiveRestore}
                    label={t('main.restoring-workspace')}
                    disabled={changingWorkspaceStatus}
                    onClick={() => changeWorkspaceStatus(libraryWorkspace)}
                  />
                )}
              {!galleryMode && mode === 'content' && libraryWorkspace && (
                <Button
                  icon={Upload}
                  label={t('assets.upload-file')}
                  onClick={() => upload.current.pick(libraryWorkspace.id)}
                />
              )}
              {floatingLibrary && !directory && (
                <Button icon={X} label={t('main.close-sidebar')} onClick={closeLibrary} />
              )}
            </div>
          </div>
          {mode === 'content' && libraryWorkspace && (
            <Explorer
              key={libraryWorkspace.id}
              workspace={libraryWorkspace}
              content={libraryWorkspace.content}
              activeId={libraryWorkspaceId === workspaceId ? layout.panes[active]?.id : undefined}
              visible={!suspended && !shell.focused && sidebar && (!floatingLibrary || drawer)}
              recent={recent}
              readLocal={readLocal}
              writeLocal={writeLocal}
              open={(item, home) => {
                setReference(
                  active,
                  home ? { id: item.id, follow: true } : { id: item.id, rev: item.revisionId },
                  libraryWorkspace.id,
                )
                setBrowsedWorkspaceId(null)
              }}
              forget={forget}
              mutate={(operation, input) =>
                mutate(operation, { ...input, workspaceId: libraryWorkspace.id })
              }
              announce={report}
              upload={
                galleryMode
                  ? undefined
                  : (folderId) => upload.current.pick(libraryWorkspace.id, folderId)
              }
            />
          )}
          {mode === 'content' && libraryWorkspaceId && !libraryWorkspace && !librarySpace.error && (
            <LoadingPlaceholder label={t('main.loading-workspace')} shape="list" />
          )}
          {mode === 'content' && libraryWorkspaceId !== workspaceId && librarySpace.error && (
            <p className="empty-list" role="alert">
              {librarySpace.error}
              <Button
                label={t('assets.try-again')}
                onClick={() => setRefresh((value) => value + 1)}
              >
                {t('assets.try-again')}
              </Button>
            </p>
          )}
          {mode === 'workspaces' && (
            <>
              <div className="search">
                <Search size={16} />
                <DictationField
                  aria-label={t('main.search-workspace')}
                  placeholder={t('main.search-workspace')}
                  value={filter}
                  onValueChange={(value) => {
                    setFilter(value)
                    setPage(0)
                  }}
                />
              </div>
              <ul className="library-list">
                {sections.map((item) => (
                  <li
                    key={item.id}
                    className={
                      'workspace-list-row' + (item.id === libraryWorkspaceId ? ' selected' : '')
                    }
                  >
                    <button
                      type="button"
                      className="workspace-edit-icon"
                      aria-label={t('main.set-the-workspace-icon-2') + item.title}
                      title={t('main.set-icon') + item.title}
                      aria-haspopup="dialog"
                      onClick={(event) => {
                        event.currentTarget.focus({ preventScroll: true })
                        setIconWorkspace(item)
                      }}
                    >
                      <span className="kind-icon html">
                        <WorkspaceIcon icon={item.icon} size={16} />
                      </span>
                    </button>
                    <button
                      type="button"
                      className="workspace-open"
                      onClick={() => browseWorkspace(item.id)}
                    >
                      <span className="list-title">
                        <strong>{item.title}</strong>
                        {item.summary && <small>{item.summary}</small>}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
          {directory && error && (
            <p className="empty-list" role="alert">
              {error}
              <Button label={t('assets.try-again')} onClick={() => setRefresh((x) => x + 1)}>
                {t('assets.try-again')}
              </Button>
            </p>
          )}
          {mode === 'workspaces' && spacesLoading && !sections.length && (
            <LoadingPlaceholder label={t('main.loading-workspace')} shape="list" />
          )}
          {mode === 'workspaces' && !spacesLoading && !error && sections.length === 0 && (
            <p className="empty-list">
              {t(
                filter.trim()
                  ? 'main.no-matching-workspace'
                  : archivedWorkspaces
                    ? 'main.no-archived-workspaces'
                    : 'main.no-workspaces-yet',
              )}
            </p>
          )}
          {mode === 'workspaces' && (page > 0 || hasNext) && (
            <div className="pagination">
              <Button
                label={t('file-pdf.previous-page')}
                disabled={page === 0}
                onClick={() => setPage(page - 1)}
              >
                {t('file-pdf.previous-page')}
              </Button>
              <Button
                label={t('file-pdf.next-page')}
                disabled={!hasNext}
                onClick={() => setPage(page + 1)}
              >
                {t('file-pdf.next-page')}
              </Button>
            </div>
          )}
          {libraryWorkspace && (
            <footer className="library-footer">
              <span
                className={
                  online && !error && !librarySpace.error ? 'connection' : 'connection disconnected'
                }
              />
              {!online
                ? t('main.offline-loaded-and-still-available')
                : error || librarySpace.error
                  ? t('main.connection-is-not-currently-available')
                  : t(galleryMode ? 'gallery.demo-label' : 'main.connected')}
              <span className="quiet">v{version}</span>
            </footer>
          )}
        </Library>
        <main className="main" hidden={directory}>
          {(error || paneSpaces[active]?.error) && (
            <div role="alert" className="banner">
              {error || paneSpaces[active]?.error}
              <Button label={t('main.reconnect')} onClick={() => setRefresh((x) => x + 1)}>
                {t('assets.try-again')}
              </Button>
              <Button
                label={t('main.browse-workspace')}
                icon={Layers3}
                onClick={() => {
                  setSidebar(true)
                  setDrawer(true)
                  setMode('workspaces')
                }}
              >
                {t('main.browse-workspace')}
              </Button>
            </div>
          )}
          {layoutId ? (
            <>
              <div className="context-line">
                <span>{t('collaboration.workspace')}</span>
                <strong>{workspace?.title || '…'}</strong>
                {layout.split && (
                  <span className="current-pane">{t('main.pane-0', active + 1)}</span>
                )}
              </div>
              <div
                ref={panels}
                className={`panels ${layout.split && max === null ? 'split' + (horizontal ? ' split-horizontal' : '') : ''}`}
              >
                {[0, 1].map((index) => (
                  <React.Fragment key={index}>
                    {index === 1 && layout.split && max === null && (
                      <div
                        role="separator"
                        className="grip"
                        tabIndex={0}
                        aria-label={t('main.resize-panes')}
                        aria-orientation={horizontal ? 'vertical' : 'horizontal'}
                        aria-valuemin={25}
                        aria-valuemax={75}
                        aria-valuenow={layout.ratio}
                        onPointerDown={resize}
                        onPointerMove={resizeMove}
                        onKeyDown={(event) => {
                          if (
                            !(
                              horizontal ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown']
                            ).includes(event.key)
                          ) {
                            return
                          }
                          event.preventDefault()
                          setLayout((previous) => ({
                            ...previous,
                            ratio: Math.max(
                              25,
                              Math.min(
                                75,
                                previous.ratio +
                                  (['ArrowDown', 'ArrowRight'].includes(event.key) ? 3 : -3),
                              ),
                            ),
                          }))
                        }}
                      >
                        <span />
                      </div>
                    )}
                    <Pane
                      session={session}
                      initialOffset={resumed?.offsets[index] ?? 0}
                      workspaceId={spaceIds[index]}
                      workspacePending={Boolean(
                        spaceIds[index] && !paneSpaces[index].error && !paneSpaces[index].data,
                      )}
                      workspaceTitle={layout.split ? paneSpaces[index]?.data?.title : null}
                      canGoBack={layout.trails[index].length > 0}
                      goBack={goBack}
                      homeContentId={paneSpaces[index]?.data?.homeContentId}
                      recordVisit={recordVisit}
                      restore={(id) => restore(id, spaceIds[index])}
                      reference={layout.panes[index]}
                      current={paneSpaces[index]?.data?.content.find(
                        (item) => item.id === layout.panes[index]?.id,
                      )}
                      index={index}
                      active={active === index}
                      hidden={max !== null ? index !== max : index === 1 && !layout.split}
                      maximized={max === index}
                      setActive={setActive}
                      toggleMax={(value) => setMax(max === value ? null : value)}
                      suspended={suspended}
                      openLibrary={openLibrary}
                      setReference={setReference}
                      report={report}
                      saveSelection={displayFor(index).saveSelection}
                    />
                  </React.Fragment>
                ))}
              </div>
            </>
          ) : (
            !error && (
              <div className="blank initial">
                <Layers3 size={40} />
                <h1>{workspaceId ? t('main.loading-workspace-2') : t('main.create-workspace')}</h1>
                {!workspaceId && (
                  <Button
                    icon={Plus}
                    label={t('main.create-workspace')}
                    className="primary"
                    onClick={() => createDialog.current.showModal()}
                  >
                    {t('main.new-workspace')}
                  </Button>
                )}
              </div>
            )
          )}
        </main>
      </div>
      {shell.focused && (
        <Button
          buttonRef={restoreFocus}
          icon={Minimize2}
          label={t('main.exit-focus-mode')}
          className="focus-exit"
          onPointerDown={rememberSelection}
          onClick={() => changeFocus(false)}
        >
          {t('main.exit-focus')}
        </Button>
      )}
      {iconWorkspace && (
        <WorkspaceIconEditor
          workspace={iconWorkspace}
          onClose={() => setIconWorkspace(null)}
          save={saveWorkspaceIcon}
        />
      )}
      {activityOpen && workspace && (
        <WorkspaceActivity
          key={workspaceId}
          workspaceId={workspaceId}
          api={api}
          onClose={() => setActivityOpen(false)}
          onContent={(id, rev) => {
            setActivityOpen(false)
            setReference(active, { id, rev }, workspaceId)
          }}
        />
      )}
      <ContextDialog
        dialog={contextDialog}
        isOpen={contextOpen}
        close={() => setContextOpen(false)}
        workspaceId={workspace?.id}
        contentId={layout.panes[active]?.id}
        clientId={displayFor(active).clientId}
        api={api}
        openReference={(reference) => {
          setReference(
            active,
            { id: reference.contentId, rev: reference.revisionId },
            reference.workspaceId,
          )
          contextDialog.current.close()
        }}
      />
      <dialog ref={createDialog}>
        <form onSubmit={createWorkspace}>
          <h2>{t('main.create-workspace')}</h2>
          <DictationField
            label={t('explorer.name')}
            autoFocus
            value={newTitle}
            maxLength={180}
            required
            onValueChange={setNewTitle}
          />
          <div className="dialog-actions">
            <Button label={t('explorer.cancel')} onClick={() => createDialog.current.close()}>
              {t('explorer.cancel')}
            </Button>
            <button
              type="submit"
              className="button primary"
              disabled={creating || !newTitle.trim()}
            >
              {t('explorer.create')}
            </button>
          </div>
        </form>
      </dialog>
      {!galleryMode && (
        <AssetUploader controls={upload} onSaved={() => setRefresh((value) => value + 1)} />
      )}
      <dialog ref={noticeDialog} onClose={() => setNotice(null)}>
        <h2>{notice?.title}</h2>
        {notice?.clipboard ? (
          <textarea
            className="clipboard-fallback"
            aria-label={t('main.copyable-text')}
            value={notice.value}
            readOnly
            autoFocus
            onFocus={(event) => event.target.select()}
          />
        ) : (
          <p>{notice?.value}</p>
        )}
        <div className="dialog-actions">
          <Button label={t('assets.close')} onClick={() => noticeDialog.current.close()}>
            {t('assets.close')}
          </Button>
        </div>
      </dialog>
    </div>
  )
}

// Retain one Workspace workbench during visits to the top-level shell. The viewport
// stays laid out so returning cannot reset nested scroll containers or running frames.
const workspacePath = (path) => /^\/w\/[0-9a-f-]{36}\/?$/.test(path)
const readRoute = () => ({
  path: appLocation().pathname,
  search: appLocation().search,
  restore: history.state?.workpaneReturn,
})
function resumeForRoute(bench, route, entry) {
  if (!bench || route.path !== '/w/' + bench.id) {
    return null
  }
  return route === entry || !route.search ? bench : null
}

function CoreRouter() {
  const [session] = useState(startSession)
  const resume = useRef(session.initial)
  useEffect(() => session.listen(), [session])
  const [route, setRoute] = useState(readRoute)
  const entry = useRef(route)
  const lastPath = useRef(route.path)
  const mounted = useRef(null)
  const homeVisited = useRef(false)
  const install = useInstall()
  const [worker, setWorker] = useState(null)
  const [workerError, setWorkerError] = useState('')
  const isWorkspace = workspacePath(route.path)
  const home = route.path === '/'
  const directory = route.path === '/workspaces'
  const workspaceTab = isWorkspace || directory
  const settings = route.path === '/settings'
  const appearance = useAppearance()
  const taskPortal = ['/tasks', '/notifications'].includes(route.path)
  if (home) {
    homeVisited.current = true
  }
  if (
    isWorkspace &&
    (!mounted.current ||
      mounted.current.path !== route.path ||
      (route.search && mounted.current.search !== route.search))
  ) {
    const resumed = resumeForRoute(resume.current, route, entry.current)
    mounted.current = { path: route.path, search: route.search, key: crypto.randomUUID(), resumed }
    resume.current = null
  }
  useLayoutEffect(() => session.flush(), [session, route])
  const navigate = useCallback((path, link) => {
    if (mounted.current?.path === appLocation().pathname) {
      mounted.current.search = appLocation().search
    }
    const prior = {
      ...history.state,
      workpaneReturn: { scroll: window.scrollY, focus: link?.dataset.coreFocus },
    }
    history.replaceState(prior, '', location.href)
    history.pushState(null, '', appHref(path))
    window.dispatchEvent(new PopStateEvent('popstate'))
  }, [])
  useEffect(() => {
    let active = true
    let registration
    let update
    const refreshWorker = () => {
      if (!registration || update || document.visibilityState !== 'visible') {
        return
      }
      // A resumed home-screen app can keep its existing document and active worker.
      update = registration
        .update()
        .catch(() => {})
        .finally(() => {
          update = null
        })
    }
    if (galleryMode) {
      return
    }
    registerWorker()
      .then((value) => {
        if (!active) {
          return
        }
        registration = value
        setWorker(value)
        refreshWorker()
      })
      .catch((error) => {
        if (active) {
          setWorkerError(error.message)
        }
      })
    document.addEventListener('visibilitychange', refreshWorker)
    return () => {
      active = false
      document.removeEventListener('visibilitychange', refreshWorker)
    }
  }, [])
  useEffect(() => {
    const update = () => setRoute(readRoute())
    const click = (event) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return
      }
      const link = event.target.closest?.('a[href]')
      if (!link || link.target || link.hasAttribute('download')) {
        return
      }
      if (!link.closest('.mobile-shell-links,.global-home,.task-portal,.task-panel')) {
        return
      }
      const url = appLocation(link.href)
      if (
        url.origin !== location.origin ||
        !(
          ['/', '/tasks', '/notifications', '/workspaces', '/settings'].includes(url.pathname) ||
          workspacePath(url.pathname)
        )
      ) {
        return
      }
      event.preventDefault()
      const previousWorkspace =
        mounted.current || (resume.current && { path: '/w/' + resume.current.id, search: '' })
      // The tab resumes the workbench. Home's catalog link opens its sidebar.
      if (
        url.pathname === '/workspaces' &&
        link.dataset.coreFocus === 'workspaces' &&
        previousWorkspace
      ) {
        navigate(previousWorkspace.path + previousWorkspace.search, link)
        return
      }
      if (link.getAttribute('aria-current') === 'page') {
        return
      }
      navigate(url.pathname + url.search + url.hash, link)
    }
    const previous = history.scrollRestoration
    history.scrollRestoration = 'manual'
    window.addEventListener('popstate', update)
    document.addEventListener('click', click)
    return () => {
      history.scrollRestoration = previous
      window.removeEventListener('popstate', update)
      document.removeEventListener('click', click)
    }
  }, [navigate])
  useLayoutEffect(() => {
    if (lastPath.current === route.path) {
      return
    }
    lastPath.current = route.path
    const link =
      route.restore?.focus &&
      [...document.querySelectorAll('[data-core-focus]')].find(
        (item) =>
          item.dataset.coreFocus === route.restore.focus && !item.closest('[inert],[hidden]'),
      )
    const headingSelector = [home && '.home-content h1', settings && '.settings-content h1']
      .filter(Boolean)
      .join(',')
    const target = link || (headingSelector ? document.querySelector(headingSelector) : null)
    target?.focus({ preventScroll: true })
    if (!isWorkspace) {
      window.scrollTo(0, route.restore?.scroll || 0)
    }
  }, [route, isWorkspace, home, settings])
  return (
    <DictationProvider>
      {homeVisited.current && (
        <div hidden={!home}>
          <GlobalHome active={home} install={install} />
        </div>
      )}
      {taskPortal && <TaskPortal />}
      {settings && (
        <SettingsPage appearance={appearance} worker={worker} workerError={workerError} />
      )}
      {directory && !mounted.current && (
        <App key="catalog" entryPath="/workspaces" directory navigate={navigate} />
      )}
      {mounted.current && (
        <div hidden={!workspaceTab}>
          <App
            session={session}
            resumed={mounted.current.resumed}
            key={mounted.current.key}
            entryPath={mounted.current.path}
            entrySearch={mounted.current.search}
            suspended={!workspaceTab}
            showCatalog={directory}
            navigate={navigate}
          />
        </div>
      )}
      {!home && !taskPortal && !isWorkspace && !directory && !settings && (
        <Suspense fallback={<LoadingPlaceholder label={t('main.opening-file-browser')} />}>
          <FileBrowser />
        </Suspense>
      )}
    </DictationProvider>
  )
}
function ExperiencePreview({ example = false }) {
  const [preview, setPreview] = useState(null)
  const [error, setError] = useState('')
  useAppearance()
  useEffect(() => {
    const controller = new AbortController()
    const search = example ? '?locale=' + encodeURIComponent(locale) : appLocation().search
    api('/api' + appLocation().pathname + search, null, controller.signal)
      .then(setPreview)
      .catch((error) => {
        if (!controller.signal.aborted) {
          setError(error.message)
        }
      })
    return () => controller.abort()
  }, [example])
  return (
    <main className="craft-theme experience-preview">
      {example && (
        <header className="experience-document experience-example-header">
          <a href={appHref('/')}>{t('experience.example-back')}</a>
          <p>{t('experience.example-unsaved')}</p>
        </header>
      )}
      {error ? (
        <p role="alert">{error}</p>
      ) : preview ? (
        <ExperienceDocument
          artifact={preview.artifact}
          reference={preview.reference}
          preview
          showSave={!example}
          fixtureState={preview.savedState}
          resources={preview.resources}
          tasks={preview.tasks}
          api={api}
        />
      ) : (
        <LoadingPlaceholder label={t('file-browser.opening')} />
      )}
    </main>
  )
}
const browserExample = appLocation().pathname === '/examples/object-comparison'
createRoot(document.getElementById('root')).render(
  browserExample || appLocation().pathname.startsWith('/experience-preview/') ? (
    <ExperiencePreview example={browserExample} />
  ) : (
    <CoreRouter />
  ),
)
