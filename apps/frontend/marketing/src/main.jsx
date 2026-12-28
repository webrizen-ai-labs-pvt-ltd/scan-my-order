import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App.jsx'
import '@smo/ui/globals.css'
import './index.css'
import { ThemeProvider } from '@smo/ui'

const page = (
  <React.StrictMode>
    <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <ThemeProvider defaultTheme="system" storageKey="smo-theme">
        <App />
      </ThemeProvider>
    </BrowserRouter>
  </React.StrictMode>
)

// The build writes the page into the HTML (prerender.mjs), and React takes it over. In development it starts empty.
const root = document.getElementById('root')
if (root.firstElementChild) ReactDOM.hydrateRoot(root, page)
else ReactDOM.createRoot(root).render(page)
