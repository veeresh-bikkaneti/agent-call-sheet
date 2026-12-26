import { expect, test } from 'claude-code/testing'

const PANE = { plugin: 'call-sheet-live', component: 'Pane', requestId: 'crew', props: {}, surface: 'terminal' } as const
const seeded = (value: object) => ({ value: { value, version: 1 } })
const rows = [
  { id: 'aaaaaaaa1', line: '1. ▸ Explore-aaaaaaaa “Count” · running', active: true },
  { id: 'bbbbbbbb2', line: '2. ✓ Explore-bbbbbbbb “Read” · completed', active: false },
]

test('the pane lists every agent and offers a nudge only for active ones', async ($, on) => {
  on('state.get', () => seeded({ rows, summary: '', pending: null, notice: '' }))
  const ui = await $.ui.mount(PANE)

  expect((await ui.find({ type: 'Text', text: /Explore-bbbbbbbb/ }))?.text).toBe(rows[1]!.line)
  expect(await ui.find({ type: 'Button', text: /Nudge aaaaaaaa/ })).toBeTruthy()
  expect(await ui.find({ type: 'Button', text: /Nudge bbbbbbbb/ })).toBeFalsy()
  expect(await ui.find({ type: 'Button', text: /Send nudge/ })).toBeFalsy()
  await ui.unmount()
})

test('a pending nudge shows its exact text with send and cancel', async ($, on) => {
  on('state.get', () => seeded({ rows, summary: '', pending: { id: 'aaaaaaaa1', text: 'wrap up', finished: false }, notice: 'Nudge?' }))
  const ui = await $.ui.mount(PANE)

  expect(await ui.find({ type: 'Text', text: /wrap up/ })).toBeTruthy()
  expect(await ui.find({ type: 'Button', text: /Send nudge/ })).toBeTruthy()
  expect(await ui.find({ type: 'Button', text: /Cancel/ })).toBeTruthy()
  await ui.unmount()
})

test('pressing Send delivers the shown text once, and nothing is sent without it', async ($, on) => {
  const sent: string[] = []
  let stored: any = { rows, summary: '', pending: { id: 'aaaaaaaa1', text: 'wrap up', finished: false }, notice: '' }
  let version = 1
  on('state.get', () => ({ value: { value: stored, version } }))
  on('state.set', (_, e) => {
    stored = e.value
    return { value: { isSet: true, version: ++version } }
  })
  on('clock.now', () => ({ value: 1000 }))
  on('session.send', (_, e) => {
    sent.push(e.text)
    return { isDelivered: true }
  })
  const ui = await $.ui.mount(PANE)
  expect(sent.length).toBe(0)

  await ui.press({ key: 'send' })

  expect(sent.length).toBe(1)
  expect(sent[0]).toContain('wrap up')
  expect(sent[0]).toContain('grants no permissions')
  await ui.unmount()
})
