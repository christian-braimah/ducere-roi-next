import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { botReason } from '../src/lib/server/google-analytics/botTraffic.ts'

describe('botReason', () => {
  it('flags data-centre towns', () => {
    assert.equal(botReason({ city: 'Ashburn', region: 'Virginia', sessions: 3, engagementRate: 0.6 }), 'dataCentre')
    assert.equal(botReason({ city: 'Boardman', region: 'Oregon', sessions: 40, engagementRate: 0 }), 'dataCentre')
  })

  it('needs the region where a city name is common', () => {
    assert.equal(botReason({ city: 'Quincy', region: 'Washington', sessions: 5, engagementRate: 0.5 }), 'dataCentre')
    assert.equal(botReason({ city: 'Quincy', region: 'Massachusetts', sessions: 5, engagementRate: 0.5 }), null)
  })

  it('flags traffic that never engages, once there is enough of it', () => {
    assert.equal(botReason({ city: 'Irvine', region: 'California', sessions: 50, engagementRate: 0.01 }), 'noEngagement')
    assert.equal(botReason({ city: 'Irvine', region: 'California', sessions: 5, engagementRate: 0 }), null)
    assert.equal(botReason({ city: 'Irvine', region: 'California', sessions: 50, engagementRate: 0.55 }), null)
  })
})
