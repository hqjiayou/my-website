import { useCallback, useRef, useState } from 'react'

import {
  applySessionLocationResult,
  beginSessionLocationToggle,
  initialSessionLocationState,
  requestBrowserLocation,
  sessionLocationFields,
  type SessionLocationCoords,
  type SessionLocationState,
} from './sessionLocation'

/**
 * 聊天定位开关：默认 off；用户开启才请求 geolocation；关闭立即清坐标。
 * fieldsForSend 同步读取，不阻塞发送。
 */
export function useSessionLocation() {
  const [state, setState] = useState<SessionLocationState>(() => initialSessionLocationState())
  // 只在事件 / 异步回调里读写；与 state 同步更新，避免 render 期写 ref。
  const stateRef = useRef<SessionLocationState>(initialSessionLocationState())

  const setEnabled = useCallback((enable: boolean) => {
    const next = beginSessionLocationToggle(stateRef.current, enable)
    stateRef.current = next
    setState(next)
    if (!enable) return

    const epoch = next.epoch
    const geolocation = typeof navigator !== 'undefined' ? navigator.geolocation : undefined
    void requestBrowserLocation(geolocation).then((coords) => {
      const applied = applySessionLocationResult(stateRef.current, epoch, coords)
      if (applied === stateRef.current) return
      stateRef.current = applied
      setState(applied)
    })
  }, [])

  const toggle = useCallback(() => {
    const current = stateRef.current.status
    const enable = current === 'off' || current === 'failed'
    setEnabled(enable)
  }, [setEnabled])

  const fieldsForSend = useCallback((): SessionLocationCoords | Record<string, never> => {
    return sessionLocationFields(stateRef.current)
  }, [])

  return {
    status: state.status,
    coords: state.coords,
    toggle,
    setEnabled,
    fieldsForSend,
  }
}
