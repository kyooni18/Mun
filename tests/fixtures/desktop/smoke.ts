import { mount } from '@mun-ui/web'
import { isDesktop, windowInfo, readText, DesktopError } from '@mun-ui/desktop'
const invoke = <T>(command: string, args?: Record<string, unknown>): Promise<T> => (window as any).__TAURI_INTERNALS__.invoke(command, args)
import App from './App.mun'
import './index.css'
const errors: string[] = []
window.addEventListener('error', e => errors.push(e.message))
window.addEventListener('unhandledrejection', e => errors.push(String(e.reason)))
window.addEventListener('securitypolicyviolation', e => errors.push(`CSP: ${e.violatedDirective} ${e.blockedURI}`))
const assert = (value: unknown, message: string) => { if (!value) throw new Error(message) }
const settle = () => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done())))
async function run() {
  const mountStarted = performance.now()
  mount(App, document.getElementById('root')!)
  await settle()
  const mountThroughTwoFramesMs = performance.now() - mountStarted
  const loadToFirstFrameMs = performance.now()
  assert(isDesktop(), 'Not a system WebView host')
  const info = await windowInfo()
  assert(info.label === 'main' && info.scaleFactor >= 1, 'Window metadata')
  assert(/Desktop framework (smoke|HMR)/.test(document.querySelector('h1')?.textContent ?? ''), 'Mün View rendering')
  assert(document.querySelector('aside')?.textContent?.includes('Row 999'), '1,000 item sidebar')
  const buttons = document.querySelectorAll('button')
  const textarea = document.querySelector('textarea')!
  textarea.focus(); textarea.setSelectionRange(7, 9)
  buttons[0].click(); await settle()
  assert(buttons[0].textContent === 'Updates: 1', 'Reactive update')
  assert(document.activeElement === textarea && textarea.selectionStart === 7 && textarea.selectionEnd === 9, 'Focus and Unicode selection survive unrelated update')
  buttons[1].click(); await settle()
  assert(document.querySelector('section')?.textContent?.includes('main'), '.mun async foreign call')
  const longText = '# Long document\n한글 🌏 browser-native text\n'.repeat(5000)
  const start = performance.now()
  textarea.value = longText; textarea.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }))
  await settle()
  const longDocumentUpdateMs = performance.now() - start
  assert(document.querySelector('textarea') === textarea && textarea.value === longText, 'Long document input preserves node')
  assert(document.querySelector('section')?.textContent?.includes(`Length: ${longText.length}`), 'Text binding updates state')
  textarea.setSelectionRange(30, 42)
  buttons[0].click(); await settle()
  assert(textarea.selectionStart === 30 && textarea.selectionEnd === 42, 'Long document selection')
  // Synthetic composition regression only; actual OS Korean IME is a separate manual check.
  textarea.dispatchEvent(new CompositionEvent('compositionstart', { data: 'ㅎ', bubbles: true }))
  textarea.value += '한'; textarea.dispatchEvent(new InputEvent('input', { data: '한', isComposing: true, bubbles: true }))
  await settle()
  textarea.dispatchEvent(new CompositionEvent('compositionend', { data: '한', bubbles: true }))
  assert(textarea.value.endsWith('한'), 'Composition text retained')
  const canvas = document.querySelector('canvas')!
  const ctx = canvas.getContext('2d')!; ctx.fillStyle = 'rgb(0, 128, 0)'; ctx.fillRect(0, 0, 20, 20)
  assert(ctx.getImageData(1, 1, 1, 1).data[1] === 128, 'Canvas rendering')
  assert(document.querySelector('circle')?.namespaceURI === 'http://www.w3.org/2000/svg', 'SVG namespace')
  try { await readText({ id: 'not-issued', name: 'fake', kind: 'directory' }, '../secret'); throw new Error('Traversal accepted') }
  catch (error) { assert(error instanceof DesktopError && error.code === 'INVALID_ARGUMENT', 'Structured native traversal error') }
  try { await readText({ id: 'not-issued', name: 'fake', kind: 'directory' }, 'file.txt'); throw new Error('Grant accepted') }
  catch (error) { assert(error instanceof DesktopError && error.code === 'INVALID_GRANT', 'Structured native grant error') }
  try { await invoke('plugin:fs|read_text_file', { path: '/etc/passwd' }); throw new Error('Unrestricted FS accepted') }
  catch (error) { assert(/not allowed|denied/i.test(String(error)), 'Tauri capability denial') }
  const navigationBefore = location.href
  assert(window.open('https://example.com') === null, 'New windows blocked')
  location.href = 'https://example.com'
  await settle()
  assert(location.href === navigationBefore, 'Remote navigation blocked')
  assert(errors.length === 0, errors.join('\n'))
  return { status: import.meta.env.DEV && document.querySelector('h1')?.textContent === 'Desktop framework smoke' ? 'ready' : 'pass', engine: navigator.userAgent, window: info, mountThroughTwoFramesMs, loadToFirstFrameMs, rows: 1000, documentCharacters: longText.length, longDocumentUpdateMs, startupToAssertionsMs: performance.now(), resources: [...new Set([...performance.getEntriesByType('resource').map(entry => entry.name), ...Array.from(document.scripts).map(script => script.src).filter(Boolean), ...Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel=stylesheet]')).map(link => link.href)])], errors }
}
run().then(result => invoke('report', { result }), error => invoke('report', { result: { status: 'fail', error: String(error), errors } }))
