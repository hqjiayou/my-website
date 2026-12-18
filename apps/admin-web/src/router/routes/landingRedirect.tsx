import { Navigate } from 'react-router-dom'

import { useAdminPreferencesStore } from '@/stores/adminPreferencesStore'

import { ROUTES } from '../config/routePaths'

/** V6 值班台：登录落点按偏好（inbox＝需要你处置队列 / agents＝旧列表落点）。 */
export function LandingRedirect() {
  const landing = useAdminPreferencesStore((state) => state.preferences.landing)
  return <Navigate to={landing === 'agents' ? ROUTES.apps.sites : ROUTES.inbox} replace />
}
