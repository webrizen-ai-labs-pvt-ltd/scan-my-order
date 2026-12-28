import { lazy, Suspense } from 'react'
import { Routes, Route, useLocation } from 'react-router-dom'
import HomePage from './pages/home-page'
import { Navbar } from './components/navbar'
import { Footer } from './components/footer'
import { ScrollManager } from './components/scroll-manager'
import { topics } from './data/topics'
import { isNight } from './lib/night'

const PricingPage = lazy(() => import('./pages/pricing-page'))
const ContactPage = lazy(() => import('./pages/contact-page'))
const PrivacyPage = lazy(() => import('./pages/privacy-page'))
const TermsPage = lazy(() => import('./pages/terms-page'))
const WindowsPage = lazy(() => import('./pages/windows-page'))
const AndroidPage = lazy(() => import('./pages/android-page'))
const TopicPage = lazy(() => import('./pages/topic-page'))
const NotFoundPage = lazy(() => import('./pages/not-found-page'))

function App() {
  const { pathname } = useLocation()
  return (
    <div className={isNight(pathname) ? `dark text-foreground${pathname === '/' ? '' : ' bg-[#0a0605]'}` : undefined}>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:bg-primary focus:px-4 focus:py-2 focus:text-primary-foreground"
      >
        Skip to content
      </a>
      <ScrollManager />
      <Navbar />
      <main id="main">
        <Suspense fallback={<div className="min-h-[60vh]" aria-busy="true" />}>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/pricing" element={<PricingPage />} />
            <Route path="/windows" element={<WindowsPage />} />
            <Route path="/android" element={<AndroidPage />} />
            {topics.map(({ path }) => <Route key={path} path={path} element={<TopicPage />} />)}
            <Route path="/contact" element={<ContactPage />} />
            <Route path="/privacy" element={<PrivacyPage />} />
            <Route path="/terms" element={<TermsPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </Suspense>
      </main>
      <Footer />
    </div>
  )
}

export default App
