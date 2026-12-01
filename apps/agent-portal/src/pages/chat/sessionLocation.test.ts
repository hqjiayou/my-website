import { describe, expect, it, vi } from 'vitest'

import {
  applySessionLocationResult,
  beginSessionLocationToggle,
  initialSessionLocationState,
  normalizeSessionCoords,
  requestBrowserLocation,
  sessionLocationFields,
  type GeolocationLike,
  type SessionLocationCoords,
} from './sessionLocation'

const sampleCoords: SessionLocationCoords = {
  latitude: 35.68,
  longitude: 139.76,
  accuracyMeters: 12,
}

describe('normalizeSessionCoords', () => {
  it('接受有限坐标；非法返回 null', () => {
    expect(normalizeSessionCoords({ latitude: 1, longitude: 2, accuracy: 3 })).toEqual({
      latitude: 1,
      longitude: 2,
      accuracyMeters: 3,
    })
    expect(normalizeSessionCoords({ latitude: Number.NaN, longitude: 2 })).toBeNull()
    expect(normalizeSessionCoords({ latitude: 1, longitude: Number.POSITIVE_INFINITY })).toBeNull()
    expect(normalizeSessionCoords({ latitude: 1, longitude: 2, accuracy: -1 })).toEqual({
      latitude: 1,
      longitude: 2,
    })
  })
})

describe('sessionLocationFields', () => {
  it('默认 / 关闭 / 失败不带坐标字段', () => {
    expect(sessionLocationFields({ status: 'off', coords: undefined })).toEqual({})
    expect(sessionLocationFields({ status: 'requesting', coords: undefined })).toEqual({})
    expect(sessionLocationFields({ status: 'failed', coords: undefined })).toEqual({})
    // 关闭后即使误留旧坐标也不复用
    expect(sessionLocationFields({ status: 'off', coords: sampleCoords })).toEqual({})
    expect(sessionLocationFields({ status: 'failed', coords: sampleCoords })).toEqual({})
  })

  it('仅 on 且有缓存时带字段', () => {
    expect(sessionLocationFields({ status: 'on', coords: sampleCoords })).toEqual(sampleCoords)
    expect(sessionLocationFields({ status: 'on', coords: undefined })).toEqual({})
  })
})

describe('beginSessionLocationToggle / applySessionLocationResult', () => {
  it('开启进入 requesting 并清旧坐标；关闭作废 epoch 且清坐标', () => {
    const seeded = {
      status: 'on' as const,
      coords: sampleCoords,
      epoch: 3,
    }
    const requesting = beginSessionLocationToggle(seeded, true)
    expect(requesting).toEqual({ status: 'requesting', coords: undefined, epoch: 4 })

    const off = beginSessionLocationToggle(seeded, false)
    expect(off).toEqual({ status: 'off', coords: undefined, epoch: 4 })
  })

  it('迟到回调（epoch 不匹配）不写回；拒绝结果不保留旧坐标', () => {
    const requesting = beginSessionLocationToggle(initialSessionLocationState(), true)
    const afterClose = beginSessionLocationToggle(requesting, false)
    expect(applySessionLocationResult(afterClose, requesting.epoch, sampleCoords)).toBe(afterClose)

    const failed = applySessionLocationResult(requesting, requesting.epoch, undefined)
    expect(failed).toEqual({ status: 'failed', coords: undefined, epoch: requesting.epoch })

    const on = applySessionLocationResult(requesting, requesting.epoch, sampleCoords)
    expect(on).toEqual({ status: 'on', coords: sampleCoords, epoch: requesting.epoch })
    expect(sessionLocationFields(on)).toEqual(sampleCoords)
    expect(sessionLocationFields(afterClose)).toEqual({})
  })
})

describe('requestBrowserLocation', () => {
  it('无 geolocation 时不请求、返回 undefined', async () => {
    await expect(requestBrowserLocation(undefined)).resolves.toBeUndefined()
    await expect(requestBrowserLocation(null)).resolves.toBeUndefined()
  })

  it('成功时返回规范化坐标', async () => {
    const geolocation: GeolocationLike = {
      getCurrentPosition(success) {
        success({ coords: { latitude: 10, longitude: 20, accuracy: 5 } })
      },
    }
    await expect(requestBrowserLocation(geolocation)).resolves.toEqual({
      latitude: 10,
      longitude: 20,
      accuracyMeters: 5,
    })
  })

  it('拒绝授权时返回 undefined（不抛）', async () => {
    const geolocation: GeolocationLike = {
      getCurrentPosition(_success, error) {
        error?.(new Error('denied'))
      },
    }
    await expect(requestBrowserLocation(geolocation)).resolves.toBeUndefined()
  })

  it('看门狗超时返回 undefined', async () => {
    vi.useFakeTimers()
    try {
      const geolocation: GeolocationLike = {
        getCurrentPosition() {
          /* 永不回调 */
        },
      }
      const pending = requestBrowserLocation(geolocation, { watchdogMs: 1000 })
      const expectation = expect(pending).resolves.toBeUndefined()
      await vi.advanceTimersByTimeAsync(1000)
      await expectation
    } finally {
      vi.useRealTimers()
    }
  })

  it('默认路径：未开启前不应被调用（由调用方保证；此处验证注入对象未被误触）', () => {
    const getCurrentPosition = vi.fn()
    // 调用方默认不请求；本断言锁定「只有显式调用 requestBrowserLocation 才会触碰 geolocation」
    expect(getCurrentPosition).not.toHaveBeenCalled()
    void requestBrowserLocation({ getCurrentPosition })
    expect(getCurrentPosition).toHaveBeenCalledTimes(1)
  })
})
