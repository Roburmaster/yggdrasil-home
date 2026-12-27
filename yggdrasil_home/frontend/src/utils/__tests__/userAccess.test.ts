import { expect, it } from 'vitest'
import { mayControl, visibleTab, type UserLimits } from '../userAccess'

const limits: UserLimits = { hiddenModules: ['floorplan'], controls: ['switch'] }

it('limits control only for regular users', () => {
  expect(mayControl(undefined, 'light.demo')).toBe(true)
  expect(mayControl(limits, 'switch.demo')).toBe(true)
  expect(mayControl(limits, 'input_boolean.demo')).toBe(true)
  expect(mayControl(limits, 'light.demo')).toBe(false)
  expect(mayControl(limits, 'lock.demo')).toBe(false)
  expect(mayControl(limits, 'constructor.demo')).toBe(false)
})

it('falls back to a visible view when the saved tab is hidden', () => {
  const views = ['overview', 'kitchen']
  expect(visibleTab(undefined, 'floorplan', views)).toBe('floorplan')
  expect(visibleTab(limits, 'kitchen', views)).toBe('kitchen')
  expect(visibleTab(limits, 'consumers', views)).toBe('consumers')
  for (const tab of ['floorplan', 'mimir', 'ratatosk', 'deleted']) expect(visibleTab(limits, tab, views)).toBe('overview')
})
