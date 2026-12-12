import { t } from './i18n.js'
import { canCompleteTask } from './experience-task.js'
import { timeLabel, useDeviceZone } from './tasks/time-ui.jsx'
import {
  experienceVisualComponents,
  Playback,
  RecordField,
} from './experience-visual-components.jsx'
import { createContext, useContext, useEffect, useId, useState } from 'react'
import { useStateField } from '@openuidev/react-lang'
import {
  Button,
  Input,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@openuidev/react-components'

export const ExperienceHost = createContext({ resolveAsset: () => null, setInvalid: () => {} })

function NumericInput({ value, onChange, label, unit, identity }) {
  const id = useId()
  const [draft, setDraft] = useState(null)
  const [invalid, setInvalid] = useState(false)
  const { setInvalid: reportInvalid } = useContext(ExperienceHost)
  useEffect(() => {
    reportInvalid?.(identity, invalid)
    return () => reportInvalid?.(identity, false)
  }, [identity, invalid, reportInvalid])
  function change(event) {
    const raw = event.target.value
    setDraft(raw)
    if (raw.trim() === '') {
      setInvalid(onChange(null) === false)
      return
    }
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw.trim()) || !Number.isFinite(Number(raw))) {
      setInvalid(true)
      return
    }
    setInvalid(onChange(Number(raw)) === false)
  }
  const hint = invalid
    ? t('experience-components.numbers-are-invalid-or-non-binding-not')
    : value == null
      ? t('experience-components.unknown-empty')
      : null
  return (
    <div className="experience-field experience-numeric-field" data-experience-id={identity}>
      <div className="experience-numeric-layout">
        <label htmlFor={id}>
          {label}
          {unit && <span className="experience-unit">{unit}</span>}
        </label>
        <Input
          id={id}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={draft ?? String(value ?? '')}
          onChange={change}
          onBlur={() => {
            if (!invalid) {
              setDraft(null)
            }
          }}
          aria-invalid={invalid || undefined}
          aria-describedby={hint ? `${id}-help` : undefined}
        />
        {hint && (
          <small
            id={`${id}-help`}
            className={invalid ? 'experience-error' : 'experience-field-hint'}
          >
            {hint}
          </small>
        )}
      </div>
    </div>
  )
}
function useGuardedField(statementId, binding) {
  const field = useStateField(statementId, binding)
  const host = useContext(ExperienceHost)
  return {
    ...field,
    setValue: (value) => {
      if (host.checkChange?.(binding?.target, value) === false) {
        return false
      }
      field.setValue(value)
      return true
    },
  }
}
function NullableField({ props, statementId }) {
  const field = useGuardedField(statementId, props.value)
  return (
    <NumericInput
      identity={statementId}
      value={field.value}
      onChange={field.setValue}
      label={props.label}
      unit={props.unit}
    />
  )
}
function MoneyField({ props, statementId }) {
  return (
    <NullableField statementId={statementId} props={{ ...props, unit: props.currency || 'USD' }} />
  )
}
// Preserve Grid's public sizing inputs; the host adds a floor only for readable objects.
function Grid({ props, statementId, renderNode }) {
  const columns = Math.min(12, Math.max(1, Math.round(props.columns ?? 2)))
  const gap = Number.isFinite(props.gap) ? Math.max(0, props.gap) * 4 : 12
  const min = props.minChildWidth ? Math.max(0, props.minChildWidth) : 0
  return (
    <div
      className="experience-grid openui-intelligent-grid"
      data-experience-id={statementId}
      style={{
        '--experience-grid-columns': columns,
        '--experience-grid-gap': `${gap}px`,
        '--experience-grid-min': `${min}px`,
      }}
    >
      {renderNode(props.children)}
    </div>
  )
}
function WorkspaceTabs({ props, statementId, renderNode }) {
  const field = useGuardedField(statementId, props.value)
  return (
    <Tabs
      className="experience-tabs"
      value={field.value}
      onValueChange={field.setValue}
      data-experience-id={statementId}
    >
      <TabsList aria-label={t('experience-components.page-view')}>
        {props.tabs.map((tab) => (
          <TabsTrigger
            key={tab.id}
            value={tab.id}
            data-experience-id={`${statementId}:${tab.id}`}
            text={tab.label}
          />
        ))}
      </TabsList>
      {props.tabs.map((tab, index) => (
        <TabsContent key={tab.id} value={tab.id}>
          {renderNode(props.children[index])}
        </TabsContent>
      ))}
    </Tabs>
  )
}
function KeyedRows({ props, statementId }) {
  statementId = statementId || props.value?.target?.replace(/^\$/, '')
  const field = useGuardedField(statementId, props.value)
  const rows = field.value || []
  function update(id, amount) {
    return field.setValue(rows.map((row) => (row.id === id ? { ...row, amount } : row)))
  }
  function move(id) {
    const index = rows.findIndex((row) => row.id === id)
    if (index < 1) {
      return
    }
    const next = [...rows]
    ;[next[index - 1], next[index]] = [next[index], next[index - 1]]
    field.setValue(next)
  }
  return (
    <div className="experience-edit-rows" data-experience-id={statementId}>
      {rows.map((row, index) => (
        <div className="experience-edit-row" key={row.id} data-record-id={row.id}>
          <NumericInput
            key={`${statementId}:${row.id}`}
            identity={`${statementId}:${row.id}`}
            label={row.label}
            unit={props.currency || 'USD'}
            value={row.amount}
            onChange={(amount) => update(row.id, amount)}
          />
          {props.reorderable && (
            <div className="experience-row-actions">
              <button
                type="button"
                disabled={index === 0}
                onClick={() => move(row.id)}
                aria-label={t('experience-components.move-up-0', row.label)}
              >
                {t('experience-components.move-up')}
              </button>
              <button
                type="button"
                onClick={() => field.setValue(rows.filter((item) => item.id !== row.id))}
                aria-label={t('experience-components.delete-0', row.label)}
              >
                {t('experience-components.delete')}
              </button>
            </div>
          )}
        </div>
      ))}
    </div>
  )
}
function AssetImage({ props, statementId }) {
  const { resolveAsset } = useContext(ExperienceHost)
  const asset = resolveAsset?.(props.assetId)
  // Only the host resolves authorized resources; the program cannot supply a URL.
  return (
    <figure
      className="experience-asset"
      data-experience-id={statementId}
      data-experience-image-label={props.alt?.trim().slice(0, 160)}
    >
      {asset?.url ? (
        <img
          src={asset.url}
          alt={props.alt}
          loading="lazy"
          style={{ aspectRatio: props.aspectRatio || 2 }}
        />
      ) : (
        <div className="experience-asset-unavailable" role="img" aria-label={props.alt}>
          {t('experience-components.pictures-not-available')}
        </div>
      )}
      {asset?.attribution && <figcaption>{asset.attribution}</figcaption>}
    </figure>
  )
}
function Disclosure({ props, statementId, renderNode }) {
  return (
    <details className="experience-disclosure" data-experience-id={statementId}>
      <summary>
        <strong>{props.title}</strong>
        <span>{props.summary}</span>
      </summary>
      <div className="experience-disclosure-body">{renderNode(props.children)}</div>
    </details>
  )
}
function Timeline({ props, statementId }) {
  return (
    <ol className="experience-timeline" data-experience-id={statementId}>
      {props.items.map((item) => (
        <li key={item.id}>
          <span className="experience-timeline-date">{item.date}</span>
          <div>
            <strong>{item.title}</strong>
            <span className="experience-timeline-status">{item.status}</span>
            <p>{item.detail}</p>
          </div>
        </li>
      ))}
    </ol>
  )
}
const taskStates = {
  open: t('experience-components.to-do'),
  in_progress: t('experience-components.in-progress'),
  waiting_user: t('experience-components.needs-my-decision'),
  waiting_external: t('experience-components.waiting-on-others'),
  deferred: t('experience-components.deferred'),
  completed: t('experience-components.completed'),
  cancelled: t('experience-components.canceled'),
}
function HostAction({ props, statementId }) {
  const host = useContext(ExperienceHost)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const action = host.actions?.find((action) => action.id === props.actionId)
  const task = host.tasks?.[action?.taskId]
  const isTask = action?.type === 'task.complete'
  useEffect(() => {
    if (host.taskContextStatus === 'loading') {
      setError('')
    }
  }, [host.taskContextStatus])
  const blocked =
    !action ||
    host.actionsBlocked ||
    (isTask &&
      (host.taskContextStatus !== 'ready' || host.taskActionsReadOnly || !canCompleteTask(task)))
  return (
    <div>
      <Button
        data-experience-id={statementId}
        disabled={pending || blocked}
        onClick={async () => {
          setPending(true)
          setError('')
          try {
            await host.onAction?.({ actionId: props.actionId })
          } catch (err) {
            setError(err.message)
          } finally {
            setPending(false)
          }
        }}
      >
        {isTask && task?.state === 'completed'
          ? t('experience-components.task-completed')
          : isTask && task?.state === 'cancelled'
            ? t('experience-components.job-cancelled')
            : pending
              ? t('experience-components.processing')
              : props.label}
      </Button>
      {error && (
        <p role="alert" className="experience-error">
          {error}
        </p>
      )}
    </div>
  )
}
function TaskRef({ props, statementId }) {
  const host = useContext(ExperienceHost)
  const zone = useDeviceZone()
  const source = host.sources?.find(
    (source) => source.id === props.sourceId && source.type === 'task',
  )
  const action = props.actionId
    ? host.actions?.find((action) => action.id === props.actionId)
    : null
  const mismatch =
    !!props.actionId &&
    (!action || action.type !== 'task.complete' || action.taskId !== source?.taskId)
  const task = source && host.tasks?.[source.taskId]
  const loading = host.taskContextStatus === 'loading'
  const failed = host.taskContextStatus === 'error'
  const message = !source
    ? t('experience-components.source-not-available')
    : mismatch
      ? t('experience-components.job-operation-does-not-match-source')
      : loading
        ? t('experience-components.reading-tasks')
        : failed
          ? t('experience-components.job-reading-failed')
          : !task
            ? t('experience-components.task-not-available')
            : null
  const due =
    task?.due?.type === 'date'
      ? task.due.date
      : task?.due?.type === 'time'
        ? Number.isFinite(task.dueAt)
          ? timeLabel(task.dueAt, zone)
          : t('experience-components.time-to-be-verified')
        : ''
  const deferred = Number.isFinite(task?.deferUntil)
    ? timeLabel(task.deferUntil, zone)
    : task?.deferred
      ? t('experience-components.time-to-be-verified')
      : ''
  return (
    <section
      className="experience-task-ref"
      data-experience-id={statementId}
      aria-label={t('experience-components.linked-task')}
      aria-busy={loading || undefined}
    >
      <div className="experience-task-reading">
        {message ? (
          <p role={failed ? 'alert' : 'status'}>
            {message}
            {failed && host.taskContextError && (
              <span className="experience-task-detail">{host.taskContextError}</span>
            )}
          </p>
        ) : (
          <>
            <strong>{task.title}</strong>
            <span className="experience-task-status">
              {taskStates[task.state] || t('experience-components.status-unknown')}
            </span>
            {due && (
              <span className="experience-task-detail">
                {t('experience-components.deadline')} {due}
              </span>
            )}
            {deferred && (
              <span className="experience-task-detail">
                {t('experience-components.snoozed-until')} {deferred}
              </span>
            )}
          </>
        )}
      </div>
      <div className="experience-task-actions">
        {host.refreshTasks && (
          <button
            type="button"
            disabled={loading}
            data-experience-id={`${statementId}:refresh`}
            aria-label={t('experience-components.refresh-task-status')}
            onClick={() => host.refreshTasks()}
          >
            {t('experience-components.refresh')}
          </button>
        )}
        {props.actionId && source && !mismatch && (
          <HostAction
            key={props.actionId}
            props={{ actionId: props.actionId, label: t('experience-components.tag-completed') }}
            statementId={`${statementId}:complete`}
          />
        )}
      </div>
    </section>
  )
}
function HostRecordField(input) {
  const host = useContext(ExperienceHost)
  return <RecordField {...input} host={host} NumericInput={NumericInput} />
}
function HostPlayback(input) {
  const host = useContext(ExperienceHost)
  return <Playback {...input} host={host} />
}
export const experienceComponents = {
  ...experienceVisualComponents,
  Playback: HostPlayback,
  RecordField: HostRecordField,
  Grid,
  WorkspaceTabs,
  NullableField,
  MoneyField,
  KeyedRows,
  AssetImage,
  Disclosure,
  Timeline,
  HostAction,
  TaskRef,
}
