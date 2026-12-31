import { describe, expect, it } from 'vitest'
// @ts-expect-error The server is plain JavaScript, and is not there when Docker builds the frontend.
import { DEFAULT_TABLET_PROFILE as serverDefault, USER_CONTROLS as serverControls, USER_MODULES as serverModules } from '../../../../server/userAccess.mjs'
import { DEFAULT_TABLET_PROFILE, isNight, USER_CONTROLS, USER_MODULES, visibleTab } from '../userAccess'

const at = (time: string) => new Date(`2026-01-10T${time}:00`)

describe('wall tablets', () => {
  it('uses the same defaults as the server', () => {
    expect(DEFAULT_TABLET_PROFILE).toEqual(serverDefault)
    expect([...USER_MODULES]).toEqual(serverModules)
    expect([...USER_CONTROLS]).toEqual(serverControls)
  })

  it('never opens a hidden module, even when the shared layout says so', () => {
    const limits = DEFAULT_TABLET_PROFILE
    for (const tab of ['vanaheim', 'heimdall', 'activity', 'ratatosk', 'mimir']) {
      expect(visibleTab(limits, tab, ['overview'])).toBe('overview')
    }
    expect(visibleTab(limits, 'floorplan', ['overview'])).toBe('floorplan')
  })

  it('knows when it is night, also across midnight', () => {
    expect(isNight('22:00', '06:30', at('21:59'))).toBe(false)
    expect(isNight('22:00', '06:30', at('22:00'))).toBe(true)
    expect(isNight('22:00', '06:30', at('03:00'))).toBe(true)
    expect(isNight('22:00', '06:30', at('06:30'))).toBe(false)
    expect(isNight('01:00', '05:00', at('03:00'))).toBe(true)
    expect(isNight('01:00', '05:00', at('12:00'))).toBe(false)
    expect(isNight('', '', at('03:00'))).toBe(false)
  })
})
