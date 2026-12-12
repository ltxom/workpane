import { LoadingPlaceholder } from './loading-feedback.jsx'
import { localizeError, t } from './i18n.js'
import {
  lazy,
  Suspense,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { EMBEDDED_ASSET_LIMIT, embeddedAssetIds } from '../src/asset-embeds.js'
import { readWorkspaceLink } from '../src/workspace-link.js'
import { appLocation } from './browser-runtime.js'
import { createPortal } from 'react-dom'
import { MarkdownReviewImage } from './markdown-review-image.jsx'
import './asset.css'
import './file-browser.css'

const FilePdf = lazy(() => import('./file-pdf.jsx'))
const loading = <LoadingPlaceholder label={t('assets.reading-pdf')} shape="pdf" />

export function AssetPdf({ url }) {
  return (
    <Suspense fallback={loading}>
      <FilePdf url={url} />
    </Suspense>
  )
}

function InlineAsset({ asset, anchorId, showPreview, review }) {
  if (!asset?.url) {
    return <span role="status">{t('assets.file-not-available')}</span>
  }
  const { kind, filename, link, url } = asset
  return (
    <>
      {showPreview && kind === 'image' && (
        <MarkdownReviewImage asset={asset} anchorId={anchorId} review={review} />
      )}
      {showPreview && kind === 'pdf' && (
        <span className="embedded-pdf">
          <AssetPdf url={url} />
        </span>
      )}
      <a href={link} target="_blank" rel="noopener noreferrer">
        {t('assets.open-original')} {filename}
      </a>
    </>
  )
}
export function MarkdownDocument({ markup, embeds, navigate, review }) {
  const body = useRef(null)
  const [targets, setTargets] = useState([])
  const rendered = useMemo(() => ({ __html: markup }), [markup])
  const records = new Map(embeds?.map((asset) => [asset.id, asset]))
  useLayoutEffect(() => {
    const allowed = new Set(embeddedAssetIds(markup))
    const elements = [...body.current.querySelectorAll('[data-wp-asset]')].filter((element) =>
      allowed.has(element.dataset.wpAsset),
    )
    // Reserve a preview for each distinct asset before mounting any repeats.
    // Each PDF preview mounts its own renderer and worker.
    const firstById = new Map()
    const counts = new Map()
    for (const element of elements) {
      const id = element.dataset.wpAsset
      counts.set(id, (counts.get(id) ?? 0) + 1)
      if (!firstById.has(id)) {
        firstById.set(id, element)
      }
    }
    const previews = new Set(firstById.values())
    for (const element of elements) {
      if (previews.size >= EMBEDDED_ASSET_LIMIT) {
        break
      }
      previews.add(element)
    }
    const occurrences = new Map()
    setTargets(
      elements.map((element) => {
        const id = element.dataset.wpAsset
        const occurrence = (occurrences.get(id) ?? 0) + 1
        occurrences.set(id, occurrence)
        // A repeated image is identified by its position within this revision.
        const suffix = counts.get(id) > 1 ? '.' + occurrence : ''
        return {
          element,
          anchorId: 'markdown-image-' + id + suffix,
          showPreview: previews.has(element),
        }
      }),
    )
  }, [markup])
  function openLink(event) {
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
    const link = event.target.closest('a[href]')
    if (!link || link.target || link.hasAttribute('download')) {
      return
    }
    const target = readWorkspaceLink(appLocation(link.href), location.origin)
    if (target) {
      event.preventDefault()
      navigate(target.contentId, target.revisionId, target.workspaceId)
    }
  }
  return (
    <>
      <article
        className="document"
        ref={body}
        onClick={openLink}
        dangerouslySetInnerHTML={rendered}
      />
      {targets.map(({ element, anchorId, showPreview }, index) =>
        createPortal(
          <InlineAsset
            asset={records.get(element.dataset.wpAsset)}
            anchorId={anchorId}
            showPreview={showPreview}
            review={review}
          />,
          element,
          index,
        ),
      )}
    </>
  )
}

const acceptedFiles = '.pdf,.png,.jpg,.jpeg,.webp,.txt,.csv'
const uploadLimit = 50 * 1024 * 1024
const pack = (data) =>
  btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(data))))
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')

export function AssetUploader({ controls, onSaved }) {
  const picker = useRef(null)
  const dialog = useRef(null)
  const selected = useRef(null)
  const ongoing = useRef(null)
  const [state, setState] = useState(null)
  useEffect(() => () => ongoing.current?.abort(), [])

  function start(job) {
    if (ongoing.current) {
      return
    }
    selected.current = job
    const { file, workspaceId, folderId, requestId } = job
    if (!dialog.current.open) {
      dialog.current.showModal()
    }
    if (!file.size || file.size > uploadLimit) {
      setState({
        file,
        phase: 'error',
        error: t('assets.please-upload-the-non-empty-files-within'),
      })
      return
    }
    const request = new XMLHttpRequest()
    ongoing.current = request
    const finish = (result) => {
      ongoing.current = null
      setState({ file, ...result })
    }
    request.open('POST', '/api/assets/upload')
    request.setRequestHeader('Content-Type', 'application/octet-stream')
    request.setRequestHeader(
      'X-Workpane-Upload',
      pack({ workspaceId, folderId, requestId, filename: file.name, sizeBytes: file.size }),
    )
    request.responseType = 'json'
    request.timeout = 300_000
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        setState({
          file,
          phase: 'uploading',
          progress: Math.floor((event.loaded * 100) / event.total),
        })
      }
    }
    request.onload = () => {
      if (request.status === 201) {
        finish({ phase: 'saved', asset: request.response })
        onSaved(request.response)
      } else {
        finish({
          phase: 'error',
          error:
            localizeError(request.response?.error) ||
            t('assets.upload-failed-1') + request.status + '）',
        })
      }
    }
    request.onerror = () => finish({ phase: 'error', error: t('assets.interrupted-network') })
    request.ontimeout = () => finish({ phase: 'error', error: t('assets.upload-timeout') })
    request.onabort = () => finish({ phase: 'error', error: t('assets.upload-canceled') })
    setState({ file, phase: 'uploading', progress: 0 })
    request.send(file)
  }

  useImperativeHandle(controls, () => ({
    pick(workspaceId, folderId = null) {
      if (ongoing.current) {
        return
      }
      selected.current = { workspaceId, folderId }
      picker.current.click()
    },
    drop(workspaceId, folderId, file) {
      if (file) {
        start({ workspaceId, folderId, file, requestId: crypto.randomUUID() })
      }
    },
  }))

  return (
    <>
      <input
        hidden
        ref={picker}
        type="file"
        aria-label={t('assets.select-the-file-to-upload')}
        accept={acceptedFiles}
        onChange={(event) => {
          const file = event.target.files[0]
          event.target.value = ''
          if (file && selected.current) {
            start({ ...selected.current, file, requestId: crypto.randomUUID() })
          }
        }}
      />
      <dialog
        ref={dialog}
        onCancel={(event) => {
          if (ongoing.current) {
            event.preventDefault()
            ongoing.current.abort()
          }
        }}
      >
        <h2>{t('assets.upload-file')}</h2>
        <p>{state?.file.name}</p>
        {state?.phase === 'uploading' && (
          <>
            <progress aria-label={t('assets.upload-progress')} max="100" value={state.progress} />
            <p role="status">
              {state.progress === 100 ? t('assets.validate-and-save') : state.progress + '%'}
            </p>
          </>
        )}
        {state?.phase === 'error' && <p role="alert">{state.error}</p>}
        {state?.phase === 'saved' && (
          <p role="status">
            <a href={state.asset.link}>{t('assets.uploaded-open-file')}</a>
          </p>
        )}
        <div className="dialog-actions">
          {state?.phase === 'uploading' ? (
            <button className="button" onClick={() => ongoing.current?.abort()}>
              {t('assets.cancel-upload')}
            </button>
          ) : (
            <button className="button" onClick={() => dialog.current.close()}>
              {t('assets.close')}
            </button>
          )}
          {state?.phase === 'error' && (
            <button className="button primary" onClick={() => start(selected.current)}>
              {t('assets.try-again')}
            </button>
          )}
        </div>
      </dialog>
    </>
  )
}
