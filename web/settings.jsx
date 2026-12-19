import { LoadingPlaceholder } from './loading-feedback.jsx'
import { palettes } from './appearance.js'
import { chooseStartup, startupMode } from './session-restore.js'
import { appRequest, galleryMode } from './browser-runtime.js'
import { chooseLanguage, languages, locale, t } from './i18n.js'
import { useEffect, useState } from 'react'
import { Bell, Check, Languages, Monitor, Moon, Palette, Sun } from 'lucide-react'
import { Sections, ShellBar } from './mobile-ui.jsx'
import PushSettings from './tasks/push-settings.jsx'
import './settings.css'

const displayModes = [
  ['system', 'settings.mode-system', Monitor],
  ['light', 'settings.mode-light', Sun],
  ['dark', 'settings.mode-dark', Moon],
]

function DisplayMode({ appearance }) {
  const label = t('settings.display-mode')
  return (
    <div className="display-mode">
      <div className="appearance-label">{label}</div>
      <Sections
        items={displayModes.map(([value, key, Icon]) => [
          value,
          <>
            <Icon size={16} aria-hidden="true" />
            <span>{t(key)}</span>
          </>,
        ])}
        label={label}
        value={appearance.mode}
        onChange={(value) => appearance.choose('mode', value)}
      />
    </div>
  )
}

function StartupOptions() {
  const [mode, setMode] = useState(startupMode)
  const [error, setError] = useState(false)
  const label = t('settings.startup')
  function handleChange(value) {
    const saved = chooseStartup(value)
    setError(!saved)
    if (saved) {
      setMode(value)
    }
  }
  return (
    <section
      className="settings-group display-mode startup-options"
      aria-labelledby="startup-heading"
    >
      <h2 id="startup-heading">{label}</h2>
      <Sections
        label={label}
        items={[
          ['resume', t('settings.resume')],
          ['home', t('global-home.home')],
        ]}
        value={mode}
        onChange={handleChange}
      />
      <p>{t('settings.startup-help')}</p>
      {error && <p role="alert">{t('settings.startup-error')}</p>}
    </section>
  )
}

function NotificationSettings({ tasks, capabilityError, retry, worker, workerError }) {
  if (capabilityError) {
    return (
      <div role="alert" className="task-error">
        {t('settings.notifications-error')}
        <button type="button" onClick={retry}>
          {t('assets.try-again')}
        </button>
      </div>
    )
  }
  if (tasks === null) {
    return <LoadingPlaceholder label={t('settings.loading-notifications')} shape="list" />
  }
  return <PushSettings worker={worker} workerError={workerError} />
}

export function SettingsPage({ appearance, worker, workerError }) {
  const [tasks, setTasks] = useState(null)
  const [capabilityError, setCapabilityError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    setCapabilityError(false)
    appRequest('/api/version', { signal: controller.signal })
      .then((response) => {
        if (!response.ok) {
          throw new Error('Unable to read Workpane capabilities')
        }
        return response.json()
      })
      .then((value) => setTasks(value.tasks === true))
      .catch(() => {
        if (!controller.signal.aborted) {
          setCapabilityError(true)
        }
      })
    return () => controller.abort()
  }, [attempt])
  return (
    <div className="craft-theme settings-page task-portal">
      <ShellBar current="settings" tasks={tasks !== false} />
      <main className="settings-content">
        <h1 tabIndex={-1}>{t('mobile-ui.settings')}</h1>
        <section className="settings-group" aria-labelledby="language-heading">
          <h2 id="language-heading">
            <Languages size={20} aria-hidden="true" />
            {t('general.language')}
          </h2>
          <select
            className="settings-language"
            aria-labelledby="language-heading"
            value={locale}
            onChange={(event) => chooseLanguage(event.target.value)}
          >
            {Object.entries(languages).map(([value, name]) => (
              <option key={value} value={value} lang={value}>
                {name}
              </option>
            ))}
          </select>
        </section>
        <section className="settings-group" aria-labelledby="appearance-heading">
          <h2 id="appearance-heading">
            <Palette size={20} aria-hidden="true" />
            {t('settings.appearance')}
          </h2>
          <DisplayMode appearance={appearance} />
          <fieldset className="palette-picker">
            <legend className="appearance-label">{t('settings.color-palette')}</legend>
            <div className="palette-options">
              {palettes.map((value) => (
                <label key={value} className="palette-option" data-workpane-palette={value}>
                  <input
                    type="radio"
                    name="palette"
                    checked={appearance.palette === value}
                    onChange={() => appearance.choose('palette', value)}
                  />
                  <span className="palette-preview" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                  </span>
                  <span>{t('settings.' + value)}</span>
                  {appearance.palette === value && (
                    <Check size={16} className="palette-check" aria-hidden="true" />
                  )}
                </label>
              ))}
            </div>
          </fieldset>
        </section>
        {!galleryMode && <StartupOptions />}
        {tasks !== false && (
          <section className="settings-group" aria-labelledby="notifications-heading">
            <h2 id="notifications-heading">
              <Bell size={20} aria-hidden="true" />
              {t('mobile-ui.notifications')}
            </h2>
            <NotificationSettings
              tasks={tasks}
              capabilityError={capabilityError}
              retry={() => setAttempt((value) => value + 1)}
              worker={worker}
              workerError={workerError}
            />
          </section>
        )}
      </main>
    </div>
  )
}
