import { Writable } from 'node:stream'
import { renderToPipeableStream } from 'react-dom/server'
import { StaticRouter } from 'react-router-dom/server'
import { ThemeProvider } from '@smo/ui'
import App from './App.jsx'

/** The page as HTML, once everything it loads is there. Must match what main.jsx renders. */
export const render = (path) => new Promise((resolve, reject) => {
  let html = ''
  const out = new Writable({ write(chunk, _encoding, done) { html += chunk; done() }, final(done) { resolve(html); done() } })
  out.setDefaultEncoding('utf8')
  const { pipe } = renderToPipeableStream(
    <StaticRouter location={path} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <ThemeProvider defaultTheme="system" storageKey="smo-theme">
        <App />
      </ThemeProvider>
    </StaticRouter>,
    // Infinity: the page stays in one piece, in order, however long it is
    { progressiveChunkSize: Infinity, onAllReady: () => pipe(out), onError: reject },
  )
})
