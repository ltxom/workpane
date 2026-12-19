import { t } from './i18n.js'
import { useEffect, useState } from 'react'
import { Download } from 'lucide-react'

export const standaloneMode = () =>
  window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true

export function useInstall() {
  const [installed, setInstalled] = useState(standaloneMode)
  const [offer, setOffer] = useState(null)
  useEffect(() => {
    const media = window.matchMedia('(display-mode: standalone)')
    const update = () => setInstalled(standaloneMode())
    const available = (event) => {
      event.preventDefault()
      setOffer(event)
    }
    const completed = () => {
      setInstalled(true)
      setOffer(null)
    }
    media.addEventListener('change', update)
    window.addEventListener('beforeinstallprompt', available)
    window.addEventListener('appinstalled', completed)
    return () => {
      media.removeEventListener('change', update)
      window.removeEventListener('beforeinstallprompt', available)
      window.removeEventListener('appinstalled', completed)
    }
  }, [])
  const ua = navigator.userAgent
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)
  const iosSafari = ios && /Version\/.+Safari\//.test(ua) && !/(CriOS|FxiOS|EdgiOS|OPiOS)/.test(ua)
  return { installed, iosSafari, offer, clearOffer: () => setOffer(null) }
}

export function InstallHelp({ install }) {
  const [failed, setFailed] = useState(false)
  if (install.installed || !window.isSecureContext) {
    return null
  }
  if (install.offer || failed) {
    return (
      <div className="home-install">
        {install.offer && (
          <button
            type="button"
            onClick={async () => {
              try {
                await install.offer.prompt()
              } catch {
                setFailed(true)
              } finally {
                install.clearOffer()
              }
            }}
          >
            <Download size={18} aria-hidden="true" />
            {t('pwa.install-workpane')}
          </button>
        )}
        {failed && <p role="status">{t('pwa.could-not-open-the-installation-hint-for')}</p>}
      </div>
    )
  }
  if (!install.iosSafari) {
    return null
  }
  return (
    <details className="home-install">
      <summary>{t('pwa.add-to-main-screen')}</summary>
      <p>{t('pwa.the-share-menu-in-safari-selects-add')}</p>
      <p>{t('pwa.opens-the-workpane-from-the-main-screen')}</p>
    </details>
  )
}
