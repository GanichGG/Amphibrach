// The first thing seen on launch: a thank you, and a note that the program is still being tested
import { useEffect, useState } from 'react'
import banner from './assets/welcome.jpg'
import { Switch } from './Home'
import { setLang, useLang } from './i18n'

const HIDE_KEY = 'amphibrach.welcome.hidden'
export const welcomeHidden = (): boolean => localStorage.getItem(HIDE_KEY) === '1'

export function Welcome({ onClose }: { onClose: () => void }) {
  const [skip, setSkip] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const lang = useLang()
  const close = () => {
    if (leaving) return
    if (skip) localStorage.setItem(HIDE_KEY, '1')
    setLeaving(true)
    window.setTimeout(onClose, 420)
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); e.stopImmediatePropagation(); close() } }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className={`welcome-scrim${leaving ? ' leaving' : ''}`} data-ui onPointerDown={(e) => { if (e.target === e.currentTarget) close() }}>
      <div className="welcome" role="dialog" aria-label="Welcome">
        <div className="welcome-art">
          <img src={banner} alt="" draggable={false} />
          <div className="welcome-lang" data-notr>
            <Switch label="Language" value={lang} onChange={setLang} options={[{ value: 'en', label: 'EN' }, { value: 'ru', label: 'RU' }]} />
          </div>
        </div>
        <div className="welcome-body">
          <h2>Thank you for trying Amphibrach</h2>
          <p>It means a lot that you are here. Amphibrach is still in testing: some things are unfinished, some will change, and you may run into bugs.</p>
          <p>Projects are saved on their own, but keep a copy of anything important. If something gets in your way, tell us. That is exactly what this test is for.</p>
          <div className="welcome-actions">
            <label className="welcome-skip">
              <input type="checkbox" checked={skip} onChange={(e) => setSkip(e.target.checked)} />
              <span className="welcome-box" aria-hidden><svg viewBox="0 0 16 16" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3.5 8.4l3 3 6-6.6" pathLength="1" /></svg></span>
              <span className="welcome-skip-text">Don’t show again</span>
            </label>
            <span className="grow" />
            <button className="button-primary welcome-go" onClick={close} autoFocus>Get started</button>
          </div>
        </div>
      </div>
    </div>
  )
}
