/**
 * Portal 会话定位：默认关闭；仅用户显式开启后才请求浏览器 geolocation。
 * 发送链路只读已缓存坐标，绝不 await 定位。
 */

export type SessionLocationCoords = {
  latitude: number
  longitude: number
  accuracyMeters?: number
}

export type SessionLocationStatus = 'off' | 'requesting' | 'on' | 'failed'

export type GeolocationLike = {
  getCurrentPosition: (
    success: (position: { coords: { latitude: number; longitude: number; accuracy: number } }) => void,
    error?: (error: unknown) => void,
    options?: {
      enableHighAccuracy?: boolean
      timeout?: number
      maximumAge?: number
    },
  ) => void
}

const DEFAULT_WATCHDOG_MS = 12_000
const DEFAULT_GEO_TIMEOUT_MS = 10_000
const DEFAULT_MAX_AGE_MS = 60_000

/** 非法坐标 → null；精度非负有限时才带 accuracyMeters。 */
export function normalizeSessionCoords(coords: {
  latitude: number
  longitude: number
  accuracy?: number
}): SessionLocationCoords | null {
  const { latitude, longitude, accuracy } = coords
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null
  return {
    latitude,
    longitude,
    ...(Number.isFinite(accuracy) && accuracy !== undefined && accuracy >= 0
      ? { accuracyMeters: accuracy }
      : {}),
  }
}

/**
 * 回合 payload：仅在「已开启且已有缓存坐标」时带字段；关闭或失败不复用旧坐标。
 */
export function sessionLocationFields(args: {
  status: SessionLocationStatus
  coords: SessionLocationCoords | null | undefined
}): SessionLocationCoords | Record<string, never> {
  if (args.status !== 'on' || !args.coords) return {}
  return args.coords
}

export type RequestBrowserLocationOptions = {
  watchdogMs?: number
  geoTimeoutMs?: number
  maximumAgeMs?: number
  setTimeoutFn?: (handler: () => void, timeout: number) => ReturnType<typeof setTimeout>
  clearTimeoutFn?: (id: ReturnType<typeof setTimeout>) => void
}

/**
 * 向浏览器申请一次定位。无 geolocation / 拒绝 / 超时 / 非法坐标 → undefined。
 * 调用方应在用户手势后触发；发送主链路不得 await。
 */
export function requestBrowserLocation(
  geolocation: GeolocationLike | null | undefined,
  options: RequestBrowserLocationOptions = {},
): Promise<SessionLocationCoords | undefined> {
  if (!geolocation) return Promise.resolve(undefined)

  const watchdogMs = options.watchdogMs ?? DEFAULT_WATCHDOG_MS
  const geoTimeoutMs = options.geoTimeoutMs ?? DEFAULT_GEO_TIMEOUT_MS
  const maximumAgeMs = options.maximumAgeMs ?? DEFAULT_MAX_AGE_MS
  const setTimeoutFn = options.setTimeoutFn ?? setTimeout
  const clearTimeoutFn = options.clearTimeoutFn ?? clearTimeout

  return new Promise((resolve) => {
    const timer = setTimeoutFn(() => resolve(undefined), watchdogMs)
    geolocation.getCurrentPosition(
      (position) => {
        clearTimeoutFn(timer)
        resolve(normalizeSessionCoords(position.coords) ?? undefined)
      },
      () => {
        clearTimeoutFn(timer)
        resolve(undefined)
      },
      { enableHighAccuracy: true, timeout: geoTimeoutMs, maximumAge: maximumAgeMs },
    )
  })
}

/** 纯状态机：开/关与迟到回调丢弃，便于单测。 */
export type SessionLocationState = {
  status: SessionLocationStatus
  coords: SessionLocationCoords | undefined
  epoch: number
}

export function initialSessionLocationState(): SessionLocationState {
  return { status: 'off', coords: undefined, epoch: 0 }
}

/** 关闭：作废未决请求并清坐标。开启：进入 requesting 并清旧坐标。 */
export function beginSessionLocationToggle(
  state: SessionLocationState,
  enable: boolean,
): SessionLocationState {
  const epoch = state.epoch + 1
  if (!enable) {
    return { status: 'off', coords: undefined, epoch }
  }
  return { status: 'requesting', coords: undefined, epoch }
}

/** 仅同 epoch 的结果生效；失败保持无坐标。 */
export function applySessionLocationResult(
  state: SessionLocationState,
  epoch: number,
  coords: SessionLocationCoords | undefined,
): SessionLocationState {
  if (epoch !== state.epoch) return state
  if (!coords) {
    return { ...state, status: 'failed', coords: undefined }
  }
  return { ...state, status: 'on', coords }
}
