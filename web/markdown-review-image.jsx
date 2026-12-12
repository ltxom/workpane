import { markdownImageMatchesRevision } from '../src/review-anchors.js'
import { t } from './i18n.js'

export function MarkdownReviewImage({ asset, anchorId, review }) {
  const { filename, url } = asset
  const notes =
    review?.rows.filter(
      (row) =>
        row.status === 'open' &&
        row.anchor.kind === 'object' &&
        row.anchor.anchorId === anchorId &&
        markdownImageMatchesRevision(row, review.reference.revisionId),
    ) ?? []
  const picking = review?.pick
  const interactive = picking || notes.length > 0
  return (
    <span
      className="markdown-review-image"
      role={interactive ? 'button' : undefined}
      tabIndex={interactive ? 0 : undefined}
      aria-label={
        interactive
          ? t(picking ? 'assets.annotate-image' : 'assets.open-image-annotations') + ' ' + filename
          : undefined
      }
      data-has-notes={notes.length > 0 || undefined}
      data-markdown-review-notes={notes.map((note) => note.id).join(' ')}
    >
      <img loading="lazy" src={url} alt={filename} data-markdown-image-anchor={anchorId} />
    </span>
  )
}
