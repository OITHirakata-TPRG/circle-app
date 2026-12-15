import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Route, Routes } from 'react-router'
import './index.css'
import { AuthProvider } from './auth/AuthProvider'
import { RequireAuth } from './components/RequireAuth'
import { ToastProvider } from './components/ToastProvider'
import { GameDetailPage } from './pages/GameDetailPage'
import { GameEditPage } from './pages/GameEditPage'
import { GameNewPage } from './pages/GameNewPage'
import { GamesPage } from './pages/GamesPage'
import { HomePage } from './pages/HomePage'
import { LoginPage } from './pages/LoginPage'
import { MySchedulePage } from './pages/MySchedulePage'
import { NotFoundPage } from './pages/NotFoundPage'
import { SettingsPage } from './pages/SettingsPage'
import { CircleLayout } from './pages/circle/CircleLayout'
import { CirclePage } from './pages/circle/CirclePage'
import { LogsPage } from './pages/circle/LogsPage'
import { MemberDetailPage } from './pages/circle/MemberDetailPage'
import { MembersPage } from './pages/circle/MembersPage'
import { RolePanelEditPage } from './pages/circle/RolePanelEditPage'
import { RolePanelsPage } from './pages/circle/RolePanelsPage'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <ToastProvider>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route element={<RequireAuth />}>
              <Route index element={<HomePage />} />
              <Route path="games" element={<GamesPage />} />
              <Route path="games/new" element={<GameNewPage />} />
              <Route path="games/:id" element={<GameDetailPage />} />
              <Route path="games/:id/edit" element={<GameEditPage />} />
              <Route path="myschedule" element={<MySchedulePage />} />
              <Route path="settings" element={<SettingsPage />} />
              <Route path="circle" element={<CircleLayout />}>
                <Route index element={<CirclePage />} />
                <Route path="members" element={<MembersPage />} />
                <Route path="members/:userId" element={<MemberDetailPage />} />
                <Route path="logs" element={<LogsPage />} />
                <Route path="bots" element={<RolePanelsPage />} />
                <Route path="bots/new" element={<RolePanelEditPage />} />
                <Route path="bots/:id" element={<RolePanelEditPage />} />
                <Route path="*" element={<NotFoundPage />} />
              </Route>
              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Routes>
        </ToastProvider>
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>,
)
