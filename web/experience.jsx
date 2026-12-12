import { appHref } from './browser-runtime.js'
import { t } from './i18n.js'
import { mergeSaveResponse, sameStateValue } from './experience-save-response.js'
import { canCompleteTask } from './experience-task.js'
import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { Renderer } from '@openuidev/react-lang'
import { ThemeProvider } from '@openuidev/intelligent-ui-library'
import { compileProgram, createRuntimeGuard } from '../src/experience/engine.js'
import { createExperienceLibrary } from '../src/experience/catalog.js'
import { SPACING_COMPONENTS, SPACING_PRESETS } from '../src/experience/layout-spacing.js'
import { materializeArtifact } from '../src/experience/calculation-materialize.js'
import { useCalculations } from './experience-calculations.js'
import { ExperienceHost, experienceComponents } from './experience-components.jsx'
import { ExperienceTextArea } from './experience-text-area.jsx'
import './experience.css'
import { useExperienceContext } from './experience-context.js'
const emptyTasks = Object.freeze({})
const CALCULATION_OUTPUTS = new Set([
  'Title',
  'Text',
  'Caption',
  'Label',
  'Badge',
  'List',
  'ListItem',
  'Quote',
  'Table',
  'FactRow',
  'Chart',
  'Svg',
  'Progress',
  'StatusSteps',
  'Timeline',
])

function decorate(Component, name) {
  if (name === 'Grid') {
    Component = experienceComponents.Grid
  }
  if (name === 'TextArea') {
    const fallback = Component
    Component = (props) => <ExperienceTextArea {...props} fallback={fallback} />
  }
  return function AnchoredComponent(props) {
    const host = useContext(ExperienceHost)
    const gap = props.props?.gap
    const spacing =
      SPACING_COMPONENTS.has(name) && typeof gap === 'string' && Object.hasOwn(SPACING_PRESETS, gap)
        ? gap
        : undefined
    if (spacing) {
      props = { ...props, props: { ...props.props, gap: SPACING_PRESETS[spacing] } }
    }
    // Upstream joins suffix units directly; separate words/CJK in visual and ARIA readouts.
    if (
      name === 'Slider' &&
      typeof props.props?.unit === 'string' &&
      /^[\p{L}\p{N}]/u.test(props.props.unit)
    ) {
      props = { ...props, props: { ...props.props, unit: ' ' + props.props.unit } }
    }
    const recordCandidates =
      name === 'RecordField'
        ? host.recordStatements?.filter(
            (s) =>
              s.target === props.props?.value?.target &&
              s.field === props.props?.field &&
              (s.recordId === undefined || s.recordId === props.props?.recordId),
          )
        : []
    // Runtime branches keep parser component provenance, even without a statementId.
    // Named statements are persistent annotation anchors. Inline component paths
    // are only interaction targets, scoped to an existing declared owner.
    const sourceId = props.bindSource?.()?.['data-openui-source']
    const sourceOwner =
      typeof sourceId === 'string'
        ? sourceId.match(/^([A-Za-z_]\w*)\.(0|[1-9]\d*)$/)?.[1]
        : undefined
    const sourceIsDeclared = host.statementArgs?.has(sourceId)
    const sourceHasOwner = sourceOwner && host.statementArgs?.has(sourceOwner)
    const fallbackId =
      recordCandidates?.length === 1
        ? recordCandidates[0].id
        : host.bindingStatements?.[name + ':' + props.props?.value?.target]
    const targetId =
      props.statementId ||
      (sourceIsDeclared || sourceHasOwner ? sourceId : undefined) ||
      (sourceId == null ? fallbackId : undefined)
    const anchorId = host.statementArgs?.has(targetId) ? targetId : undefined
    const ownerId = anchorId || (targetId === sourceId && sourceHasOwner ? sourceOwner : undefined)
    // SVG children must stay in the SVG namespace; an HTML review wrapper breaks
    // their coordinate system. The encompassing named Svg is the review target.
    if (
      ['G', 'Circle', 'Ellipse', 'Rect', 'Line', 'Path', 'Polyline', 'Polygon', 'SvgText'].includes(
        name,
      )
    ) {
      return <Component {...props} />
    }
    if (!targetId && !host.hasCalculations) {
      return <Component {...props} />
    }
    const label = String(
      props.props?.title || props.props?.label || props.props?.text || targetId,
    ).slice(0, 160)
    const notes = anchorId
      ? host.review?.rows?.filter(
          (row) => row.anchor?.anchorId === anchorId && row.status === 'open',
        ) || []
      : []
    // Keep the latest drawing visible while a valid recalculation is in flight.
    // A rejected input or a failed calculation must withhold stale results.
    const unavailable =
      ['blocked', 'error'].includes(host.calculationStatus) &&
      (!ownerId || host.derivedStatements?.has(ownerId))
    const isCalculationOutput = host.hasCalculations && CALCULATION_OUTPUTS.has(name)
    const hideOutput = isCalculationOutput && unavailable
    const metadata = {
      InlineEdit: ['title', 'value', 'detail', 'context'],
      ObjectPanel: ['title', 'meta', 'status', 'nextStep'],
      Disclosure: ['title', 'summary'],
    }[name]
    // Inline branches have no standalone argument map: mask their metadata
    // conservatively when the owner depends on unavailable calculations.
    if (unavailable && metadata) {
      const next = { ...props.props }
      const args = host.statementArgs?.get(ownerId) || []
      const names = Object.keys(library.components[name].props.shape)
      for (const key of metadata) {
        const arg = args[names.indexOf(key)]
        if (!anchorId || (arg && !['Str', 'Num', 'Bool', 'Null'].includes(arg.k))) {
          next[key] =
            key === 'value' ? null : t('experience.calculate-not-available-for-the-time-being')
        }
      }
      props = { ...props, props: next }
    }
    const editable = [
      'Input',
      'TextArea',
      'Select',
      'Slider',
      'Checkbox',
      'RadioGroup',
      'SegmentedControl',
      'NullableField',
      'MoneyField',
      'RecordField',
      'KeyedRows',
      'InlineEdit',
      'ObjectPanel',
      'Disclosure',
    ].includes(name)
    return (
      <div
        className={'experience-anchor' + (notes.length ? ' has-notes' : '')}
        style={editable ? { visibility: 'visible' } : undefined}
        role={name === 'Title' ? 'heading' : undefined}
        aria-level={name === 'Title' ? 2 : undefined}
        data-experience-anchor={anchorId}
        data-experience-label={label}
        data-experience-id={targetId}
        data-experience-component={name}
        data-experience-spacing={spacing}
        data-experience-step={name === 'Slider' ? (props.props.step ?? 1) : undefined}
        data-experience-options={
          ['Select', 'RadioGroup', 'SegmentedControl'].includes(name)
            ? JSON.stringify(props.props.options)
            : undefined
        }
        onClickCapture={(event) => {
          if (
            anchorId &&
            host.review?.pick &&
            event.target.closest('[data-experience-anchor]') === event.currentTarget
          ) {
            event.preventDefault()
            event.stopPropagation()
            const imageLabel = event.target.closest('[data-experience-image-label]')?.dataset
              .experienceImageLabel
            host.review.receive('object', { kind: 'object', anchorId, label: imageLabel || label })
          }
        }}
      >
        {isCalculationOutput ? (
          <div style={{ visibility: hideOutput ? 'hidden' : undefined }}>
            <Component {...props} statementId={targetId} />
          </div>
        ) : (
          <Component {...props} statementId={targetId} />
        )}{' '}
        {hideOutput && (
          <span role="status">{t('experience.the-calculation-is-not-available-for-the')}</span>
        )}
        {notes.length > 0 && (
          <button
            className="experience-note"
            onClick={(event) => {
              event.stopPropagation()
              host.review.receive(
                'activate',
                notes.map((note) => note.id),
              )
            }}
          >
            {notes.length} {t('experience.notes')}
          </button>
        )}
      </div>
    )
  }
}
const library = createExperienceLibrary({ components: experienceComponents, decorate })
const defaults = (artifact) =>
  Object.fromEntries(artifact.stateSchema.fields.map((f) => [f.id, f.initial]))
export function stateChanges(before, after, path = []) {
  if (sameStateValue(before, after)) {
    return []
  }
  if (
    Array.isArray(before) &&
    Array.isArray(after) &&
    before.every((x) => x && typeof x.id === 'string') &&
    after.every((x) => x && typeof x.id === 'string') &&
    sameStateValue(
      before.map((x) => x.id),
      after.map((x) => x.id),
    )
  ) {
    return after.flatMap((item) =>
      stateChanges(
        before.find((x) => x.id === item.id),
        item,
        [...path, { recordId: item.id }],
      ),
    )
  }
  if (
    before &&
    after &&
    !Array.isArray(before) &&
    !Array.isArray(after) &&
    typeof before === 'object' &&
    typeof after === 'object'
  ) {
    return Object.keys(after).flatMap((k) => stateChanges(before[k], after[k], [...path, k]))
  }
  return [{ path, value: after }]
}
function useThemeMode(explicit) {
  const detect = () =>
    document.documentElement.dataset.theme ||
    document.documentElement.getAttribute('data-color-scheme') ||
    (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
  const [mode, setMode] = useState(() => explicit || detect())
  useEffect(() => {
    if (explicit) {
      setMode(explicit)
      return
    }
    const media = matchMedia('(prefers-color-scheme: dark)')
    const change = () => setMode(detect())
    media.addEventListener('change', change)
    const observer = new MutationObserver(change)
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'data-color-scheme'],
    })
    return () => {
      media.removeEventListener('change', change)
      observer.disconnect()
    }
  }, [explicit])
  return mode
}
class ExperienceBoundary extends React.Component {
  state = { error: null }
  static getDerivedStateFromError(error) {
    return { error }
  }
  componentDidUpdate(previous) {
    if (previous.program !== this.props.program && this.state.error) {
      this.setState({ error: null })
    }
  }
  render() {
    return this.state.error ? (
      <div role="alert" className="experience-diagnostic">
        {t('experience.can-t-display-this-page')}
        {this.state.error.message}
      </div>
    ) : (
      this.props.children
    )
  }
}
export function ExperienceRenderer({
  artifact,
  state,
  onStateChange,
  onAction,
  resolveAsset,
  theme,
  onValidityChange,
  tasks = emptyTasks,
  taskContextStatus = 'ready',
  taskContextError = '',
  refreshTasks,
  taskActionsReadOnly = false,
  review,
}) {
  const mode = useThemeMode(theme)
  const [invalid, setInvalidStatements] = useState(() => new Set())
  const inputTargets = useRef(new Map())
  const current = useRef({ ...defaults(artifact), ...state })
  current.current = { ...defaults(artifact), ...state }
  const calculation = useCalculations(
    artifact,
    current.current,
    [
      ...new Set(
        [...invalid].flatMap(
          (id) =>
            inputTargets.current.get(id) ||
            inputTargets.current.get(String(id).split(':')[0]) ||
            (artifact.calculations || []).flatMap((c) => c.inputs),
        ),
      ),
    ].sort(),
  )
  const materialized = useMemo(
    () => (calculation.values ? materializeArtifact(artifact, calculation.values) : null),
    [artifact, calculation.values],
  )
  const compiled = useMemo(
    () =>
      materialized
        ? compileProgram(artifact.program, {
            stateSchema: artifact.stateSchema,
            derivedFields: materialized.derivedFields,
            derivedValues: materialized.derivedValues,
          })
        : { statements: [], index: [], diagnostics: [], stateSchema: artifact.stateSchema },
    [artifact, materialized],
  )
  const derivedStatements = useMemo(() => {
    const byId = new Map(compiled.index.map((s) => [s.id, s]))
    const memo = new Set()
    const visiting = new Set()
    function depends(id) {
      if (id.startsWith('$derived_') || memo.has(id)) {
        return true
      }
      if (visiting.has(id)) {
        return false
      }
      visiting.add(id)
      const found = byId.get(id)?.dependencies.some(depends)
      visiting.delete(id)
      if (found) {
        memo.add(id)
      }
      return !!found
    }
    for (const id of byId.keys()) {
      depends(id)
    }
    return memo
  }, [compiled])
  inputTargets.current = new Map(
    (compiled.statements || []).map((s) => [
      s.id,
      s.ast?.k === 'Comp' && s.ast.args?.[0]?.k === 'StateRef' ? [s.ast.args[0].n.slice(1)] : [],
    ]),
  )
  const statementArgs = new Map((compiled.statements || []).map((s) => [s.id, s.ast?.args || []]))
  const setInvalid = useCallback((id, value) => {
    setInvalidStatements((previous) => {
      if (previous.has(id) === value) {
        return previous
      }
      const next = new Set(previous)
      value ? next.add(id) : next.delete(id)
      return next
    })
  }, [])
  useEffect(() => {
    onValidityChange?.(invalid.size === 0 && calculation.status === 'ready')
    window.__workpaneExperiencePreview = {
      ...window.__workpaneExperiencePreview,
      calculationStatus: calculation.status,
      calculationError: calculation.error ?? null,
    }
  }, [invalid, calculation.status, calculation.error, onValidityChange])
  const bindingStatements = useMemo(() => {
    const bindings = {}
    for (const statement of compiled.statements || []) {
      const target =
        statement.ast?.k === 'Comp' && statement.ast.args?.[0]?.k === 'StateRef'
          ? statement.ast.args[0].n
          : null
      if (target) {
        const key = statement.ast.name + ':' + target
        bindings[key] = Object.hasOwn(bindings, key) ? null : statement.id
      }
    }
    return bindings
  }, [compiled])
  const recordStatements = (compiled.statements || [])
    .filter((s) => s.ast?.k === 'Comp' && s.ast.name === 'RecordField')
    .map((s) => ({
      id: s.id,
      target: s.ast.args[0]?.n,
      field:
        s.ast.args[2]?.k === 'StateRef'
          ? current.current[s.ast.args[2].n.slice(1)]
          : s.ast.args[2]?.v,
      recordId:
        s.ast.args[1]?.k === 'StateRef'
          ? current.current[s.ast.args[1].n.slice(1)]
          : s.ast.args[1]?.v,
    }))
  const guard = useMemo(() => createRuntimeGuard(compiled), [compiled])
  const [guardError, setGuardError] = useState('')
  const checkChange = useCallback(
    (target, value) => {
      const id = target?.replace(/^\$/, '')
      if (!artifact.stateSchema.fields.some((f) => f.id === id)) {
        return false
      }
      const next = { ...current.current, [id]: value }
      const checked = guard.check(next)
      if (!checked.ok) {
        setGuardError(
          checked.diagnostics[0].code === 'STATE_TYPE'
            ? t('experience.check-the-input-the-required-entry-cannot')
            : checked.diagnostics[0].message,
        )
        return false
      }
      setGuardError('')
      return true
    },
    [artifact, guard],
  )
  const safeAction = useCallback(
    (event) => {
      if (invalid.size) {
        setGuardError(t('experience.please-fix-invalid-input-first'))
        throw Error(t('experience.please-fix-invalid-input-first'))
      }
      if (calculation.status !== 'ready') {
        setGuardError(t('experience.please-wait-for-the-current-calculation-to'))
        return
      }
      return onAction?.(event)
    },
    [calculation.status, onAction, invalid.size],
  )
  const host = {
    hasCalculations: !!artifact.calculations?.length,
    resolveAsset,
    onAction: safeAction,
    setInvalid,
    checkChange,
    tasks,
    sources: artifact.sources,
    taskContextStatus,
    taskContextError,
    refreshTasks,
    taskActionsReadOnly,
    actionsBlocked: invalid.size > 0 || calculation.status !== 'ready',
    actions: artifact.actions,
    review,
    bindingStatements,
    recordStatements,
    stateSchema: artifact.stateSchema,
    statementArgs,
    calculationStatus: calculation.status,
    derivedStatements,
  }
  function gate(event) {
    // Escape only closes a local editor. Keep this recovery path available even
    // when raw input/interaction limits block mutations and persistence.
    if (event.type === 'keydown' && event.key === 'Escape') {
      return
    }
    const result = guard.event(current.current)
    if (
      !result.ok ||
      (typeof event.target.value === 'string' && event.target.value.length > 10000)
    ) {
      event.preventDefault()
      event.stopPropagation()
      setGuardError(result.diagnostics[0]?.message || t('experience.enter-beyond-the-length-limit'))
      return
    }
    // Clearing an ancestor alert during capture can restore a controlled input
    // before its onChange reads the draft. Clear it only after accepted changes.
    if (event.type !== 'input') {
      setGuardError('')
    }
  }
  const initialState = useMemo(
    () =>
      Object.fromEntries(
        Object.entries({ ...defaults(artifact), ...state, ...calculation.values }).map(
          ([id, value]) => ['$' + id, value],
        ),
      ),
    [artifact, state, calculation.values],
  )
  const update = useCallback(
    (snapshot) => {
      const values = {}
      for (const f of artifact.stateSchema.fields) {
        if (Object.hasOwn(snapshot, '$' + f.id)) {
          values[f.id] = snapshot['$' + f.id]
        }
      }
      if (Object.values(values).some((v) => v === undefined)) {
        throw new Error('State cannot contain undefined')
      }
      onStateChange?.(values)
    },
    [artifact, onStateChange],
  )
  if (!materialized) {
    return calculation.error ? (
      <CalculationRecovery
        artifact={artifact}
        state={current.current}
        error={calculation.error}
        onStateChange={onStateChange}
        retry={calculation.retry}
      />
    ) : (
      <div className="experience-document" role="status">
        {t('experience.preparing-interactive-content')}
      </div>
    )
  }
  if (compiled.diagnostics.length) {
    return (
      <div role="alert" className="experience-document experience-diagnostic">
        {compiled.diagnostics.map((d) => `${d.statementId || 'program'}: ${d.message}`).join('; ')}
      </div>
    )
  }
  const checked = guard.check(current.current)
  if (!checked.ok) {
    return (
      <div role="alert" className="experience-document experience-diagnostic">
        {checked.diagnostics[0].message}
      </div>
    )
  }
  return (
    <div
      className="experience-document"
      aria-busy={calculation.status === 'pending'}
      onInputCapture={gate}
      onClickCapture={gate}
      onKeyDownCapture={gate}
    >
      {guardError && <p role="alert">{guardError}</p>}
      {calculation.error && (
        <p role="alert">{calculationErrorDescription(calculation.error.code)}</p>
      )}
      <ExperienceBoundary program={artifact.program}>
        <ExperienceHost.Provider value={host}>
          <ThemeProvider
            mode={mode}
            lightTheme={{
              textNeutralPrimary: 'var(--text)',
              textNeutralSecondary: 'var(--muted)',
              foreground: 'var(--surface)',
              intelligentCanvas: 'var(--surface)',
              intelligentSurface: 'var(--canvas)',
              intelligentInk: 'var(--text)',
              intelligentMuted: 'var(--muted)',
              intelligentBorder: 'var(--line)',
              intelligentFocus: 'var(--accent)',
              fontBody: 'system-ui, sans-serif',
            }}
          >
            <Renderer
              response={materialized.program}
              library={library}
              initialState={initialState}
              onStateUpdate={update}
              onAction={safeAction}
              isStreaming={false}
              publishObservability={false}
            />
          </ThemeProvider>
        </ExperienceHost.Provider>
      </ExperienceBoundary>
    </div>
  )
}
function calculationErrorDescription(code) {
  if (code === 'CALCULATION_INPUT') {
    return t('experience.calculation-input-invalid')
  }
  if (code === 'CALCULATION_TIMEOUT' || code === 'CALCULATION_START_TIMEOUT') {
    return t('experience.calculation-timeout')
  }
  return t('experience.calculation-failed')
}

function CalculationRecovery({ artifact, state, error, onStateChange, retry }) {
  const ids = new Set((artifact.calculations || []).flatMap((c) => c.inputs))
  const fields = artifact.stateSchema.fields.filter((f) => ids.has(f.id))
  const [raw, setRaw] = useState(() =>
    JSON.stringify(Object.fromEntries(fields.map((f) => [f.id, state[f.id]])), null, 2),
  )
  const [message, setMessage] = useState('')
  function apply() {
    try {
      const values = JSON.parse(raw)
      if (
        !values ||
        typeof values !== 'object' ||
        Array.isArray(values) ||
        Object.keys(values).some((id) => !ids.has(id))
      ) {
        throw Error(t('experience.only-fill-in-the-listed-calculation-input'))
      }
      const next = { ...state, ...values }
      const checked = createRuntimeGuard({ stateSchema: artifact.stateSchema }).check(next)
      if (!checked.ok) {
        throw Error(checked.diagnostics[0].message)
      }
      setMessage('')
      onStateChange?.(next)
      retry?.()
    } catch (e) {
      setMessage(e.message)
    }
  }
  return (
    <div className="experience-document experience-diagnostic">
      <p role="alert">{calculationErrorDescription(error.code)}</p>
      <p>{t('experience.saves-the-original-input-you-can-try')}</p>
      <button onClick={retry}>{t('experience.try-again')}</button>
      <details>
        <summary>{t('experience.adjust-calculation-input')}</summary>
        <label>
          {t('experience.current-input')}
          <textarea
            aria-label={t('experience.calculate-input')}
            value={raw}
            onChange={(event) => setRaw(event.target.value)}
            rows={8}
          />
        </label>
        {message && <p role="alert">{message}</p>}
        <button onClick={apply}>{t('experience.apply-and-recalculate')}</button>
      </details>
    </div>
  )
}
export function ExperienceDocument({
  artifact,
  reference,
  api,
  review,
  navigate,
  preview = false,
  showSave = true,
  fixtureState,
  onStateChange,
  onAction,
  resolveAsset,
  resources = [],
  tasks = emptyTasks,
  theme,
}) {
  const [values, setValues] = useState(() => ({ ...defaults(artifact), ...fixtureState }))
  const [ready, setReady] = useState(preview || !!fixtureState)
  const [status, setStatus] = useState('')
  const [saving, setSaving] = useState(false)
  const [valid, setValid] = useState(true)
  const workspaceId = reference?.workspaceId
  const contentId = reference?.contentId ?? reference?.id
  const revisionId = reference?.revisionId
  const requestReference = useMemo(
    () => ({ workspaceId, contentId, revisionId }),
    [workspaceId, contentId, revisionId],
  )
  const {
    context,
    refresh: refreshTasks,
    acceptTask,
  } = useExperienceContext({
    api,
    reference: requestReference,
    isolated: preview || !!fixtureState,
    tasks,
    artifact,
  })
  const activeContent = useRef(null)
  const base = useRef({})
  const versions = useRef({})
  const latest = useRef(values)
  const mounted = useRef(true)
  latest.current = values
  const fields = artifact.stateSchema.fields
  const scopes = [...new Set(fields.map((f) => f.scope).filter((s) => s !== 'view'))]
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  useEffect(() => {
    if (preview || fixtureState) {
      base.current = { ...defaults(artifact), ...fixtureState }
      setValues(base.current)
      setReady(true)
      return
    }
    let cancelled = false
    const sameContent = activeContent.current === requestReference.contentId
    activeContent.current = requestReference.contentId
    const unsaved = sameContent
      ? Object.fromEntries(
          fields
            .filter((f) => !sameStateValue(base.current[f.id], latest.current[f.id]))
            .map((f) => [f.id, latest.current[f.id]]),
        )
      : {}
    if (!sameContent) {
      setReady(false)
    }
    Promise.all(
      scopes.map((scope) => api('/api/experience/state-read', { ...requestReference, scope })),
    )
      .then((results) => {
        if (cancelled) {
          return
        }
        const restored = { ...defaults(artifact) }
        for (const result of results) {
          Object.assign(restored, result.values)
          versions.current[result.scope] = result.version
        }
        base.current = restored
        setValues({ ...restored, ...unsaved })
        setReady(true)
      })
      .catch((error) => {
        if (!cancelled) {
          setStatus(error.message)
        }
      })
    return () => {
      cancelled = true
    }
  }, [reference?.contentId, reference?.id, reference?.revisionId, preview])
  const blockedEffects = useRef([])
  useEffect(() => {
    if (preview) {
      window.__workpaneExperiencePreview = {
        ...window.__workpaneExperiencePreview,
        state: values,
        blockedEffects: blockedEffects.current,
      }
    }
  }, [preview, values])
  const dispatch = useCallback(
    async (event) => {
      const actionId = event.actionId ?? event.params?.actionId ?? event.args?.actionId
      const action = artifact.actions.find((action) => action.id === actionId)
      const task = context.tasks[action?.taskId]
      if (!action) {
        throw Error(t('experience.this-operation-is-not-declared'))
      }
      if (
        action.type === 'task.complete' &&
        (context.status !== 'ready' || context.historical || !canCompleteTask(task))
      ) {
        throw Error(t('experience.please-read-the-current-operational-task-status'))
      }
      if (preview) {
        blockedEffects.current.push({ type: 'would-dispatch', actionId })
        return onAction?.(event)
      }
      if (onAction) {
        return onAction(event)
      }
      try {
        const result = await api('/api/experience/action', {
          ...requestReference,
          actionId,
          requestId: crypto.randomUUID(),
          ...(task ? { expectedVersion: task.version } : {}),
        })
        if (result.task) {
          acceptTask(result.task)
        }
        setStatus(t('experience.operation-completed-and-read-back'))
        if (result.link && result.link.startsWith('/w/')) {
          if (navigate) {
            navigate(result.link)
          } else {
            location.assign(appHref(result.link))
          }
        }
        return result
      } catch (error) {
        // Refresh authoritative state after a failed task write, but never retry the
        // mutation. This also handles API clients that do not expose HTTP status.
        if (action.type === 'task.complete') {
          await refreshTasks(true)
        }
        throw error
      }
    },
    [
      preview,
      onAction,
      navigate,
      api,
      requestReference,
      artifact.actions,
      context.tasks,
      context.status,
      context.historical,
      acceptTask,
      refreshTasks,
    ],
  )
  const assetResolver = useCallback(
    (id) =>
      resolveAsset?.(id) ??
      resources.find((asset) => asset.id === id) ??
      context.resources.find((asset) => asset.id === id),
    [resolveAsset, resources, context.resources],
  )
  const changed = useCallback(
    (snapshot) => {
      setValues((previous) => {
        const next = { ...previous, ...snapshot }
        return sameStateValue(previous, next) ? previous : next
      })
      onStateChange?.(snapshot)
    },
    [onStateChange],
  )
  const dirty = fields.some(
    (f) => f.scope !== 'view' && !sameStateValue(base.current[f.id], values[f.id]),
  )
  async function save() {
    setSaving(true)
    setStatus(t('experience.saving'))
    const submittedValues = structuredClone(latest.current)
    try {
      if (preview) {
        onAction?.({ type: 'would-save', values: submittedValues })
        setStatus(t('experience.preview-shared-data-not-written'))
        return
      }
      for (const scope of scopes) {
        const changes = fields
          .filter((f) => f.scope === scope)
          .flatMap((f) => stateChanges(base.current[f.id], submittedValues[f.id], [f.id]))
        if (!changes.length) {
          continue
        }
        const result = await api('/api/experience/state-patch', {
          ...requestReference,
          scope,
          expectedVersion: versions.current[scope] ?? 0,
          requestId: crypto.randomUUID(),
          changes,
        })
        versions.current[scope] = result.version
        const merged = mergeSaveResponse({
          saved: base.current,
          submitted: submittedValues,
          draft: latest.current,
          returned: result.values,
        })
        base.current = merged.saved
        latest.current = merged.draft
        if (mounted.current) {
          setValues(merged.draft)
        }
      }
      if (mounted.current) {
        setStatus(t('experience.saved-to-continue-with-other-devices'))
      }
    } catch (error) {
      if (mounted.current) {
        setStatus(
          error.code === 'STATE_CONFLICT'
            ? t('experience.the-same-field-has-also-been-modified')
            : error.message,
        )
      }
    } finally {
      if (mounted.current) {
        setSaving(false)
      }
    }
  }
  if (!ready) {
    return (
      <div className="experience-document" role="status">
        {status || t('experience.reading-saved-contents')}
      </div>
    )
  }
  return (
    <>
      <ExperienceRenderer
        artifact={artifact}
        state={values}
        onStateChange={changed}
        onAction={dispatch}
        resolveAsset={assetResolver}
        theme={theme}
        tasks={context.tasks}
        taskContextStatus={context.status}
        taskContextError={context.error}
        refreshTasks={() => refreshTasks(true)}
        taskActionsReadOnly={!!context.historical}
        review={review}
        onValidityChange={setValid}
      />
      {showSave && (!preview || dirty || status) && (
        <div className="experience-document experience-document--save">
          <div className="experience-savebar">
            <span role="status">
              {!valid
                ? t('experience.please-correct-invalid-input')
                : status ||
                  (dirty ? t('experience.unsaved-changes') : t('experience.shared-content-read'))}
            </span>
            <button
              data-experience-id="save-state"
              type="button"
              disabled={saving || !valid || !dirty}
              onClick={save}
            >
              {saving ? t('experience.saving-2') : t('experience.save-changes')}
            </button>
          </div>
        </div>
      )}
    </>
  )
}
