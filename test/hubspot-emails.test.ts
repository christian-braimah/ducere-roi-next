import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { parseCsv, parseHubspotEmails } from '../src/lib/server/email/parseHubspotEmails.ts'

const header = '"Email Name","Delivered","Open Rate","Click Rate","Updated Date (Your time zone)","Last updated by","Send Date (Your time zone)"'

describe('parseCsv', () => {
  it('handles quotes, escaped quotes and commas inside fields', () => {
    assert.deepEqual(parseCsv('a,"b, c","say ""hi"""\n1,2,3\n'), [
      ['a', 'b, c', 'say "hi"'],
      ['1', '2', '3'],
    ])
  })
})

describe('parseHubspotEmails', () => {
  const csv = [
    header,
    '"Draft","","","","2026-10-05 13:11:02","Kelvin Wiredu",""',
    '"Webinar Replay","366","24.317","3.825","2026-09-21 11:36:55","Kelvin Wiredu","2026-09-21 11:34:32"',
    '"Sep Newsletter","242","33.884","9.917","2026-09-15 07:48:41","Kelvin Wiredu","2026-09-15 07:46:21"',
  ].join('\n')

  it('keeps sent emails, newest first, and counts drafts', () => {
    const parsed = parseHubspotEmails(csv, 'emails.csv', new Date('2026-10-05T12:00:00Z'))
    assert.equal(parsed.draftCount, 1)
    assert.deepEqual(
      parsed.emails.map((e) => [e.name, e.sentDate, e.delivered, e.openRate, e.clickRate]),
      [
        ['Webinar Replay', '2026-09-21', 366, 24.317, 3.825],
        ['Sep Newsletter', '2026-09-15', 242, 33.884, 9.917],
      ],
    )
  })

  it('rejects a file that is not the email export', () => {
    assert.throws(() => parseHubspotEmails('"Name","Value"\n"x","1"', 'other.csv'), /HubSpot email dashboard export/)
  })
})
