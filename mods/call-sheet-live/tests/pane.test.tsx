import { expect, test } from 'claude-code/testing'

const PANE = { plugin: 'call-sheet-live', component: 'Pane', requestId: 'crew', props: {}, surface: 'terminal' } as const
const seeded = (value: object) => ({ value: { value, version: 1 } })
const rows = [
  { id: 'aaaaaaaa1', number: 1, active: true, head: '1. ▸ running', task: '“Count”', who: 'Explore-aaaaaaaa · under main' },
  { id: 'bbbbbbbb2', number: 2, active: false, head: '2. ✓ completed', task: '“Read”', who: 'Explore-bbbbbbbb · under main' },
]

test('the pane lists every agent and offers a nudge only for active ones', async ($, on) => {
  on('state.get', () => seeded({ rows, summary: '', pending: null, notice: '' }))
  const ui = await $.ui.mount(PANE)

  expect(await ui.find({ type: 'Text', text: /Explore-bbbbbbbb/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /2\. ✓ completed/ })).toBeTruthy()
  expect(await ui.find({ type: 'Button', text: /Nudge 1/ })).toBeTruthy()
  expect(await ui.find({ type: 'Button', text: /Nudge 2/ })).toBeFalsy()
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

async function pressSend($: any, on: any, status: string, presses: number) {
  const sent: string[] = []
  let stored: any = { rows, summary: '', pending: { id: 'aaaaaaaa1', text: 'wrap up', finished: false }, notice: '' }
  let version = 1
  on('state.get', () => ({ value: { value: stored, version } }))
  on('state.set', (_, e: any) => {
    // As the real store does: a write against an older version is refused.
    if (e.ifVersion !== undefined && e.ifVersion !== version) return { value: { isSet: false, version } }
    stored = e.value
    return { value: { isSet: true, version: ++version } }
  })
  on('clock.now', () => ({ value: 1000 }))
  on('session.id', () => ({ value: 'test-session' }))
  on('agent.list', () => ({ value: [{ id: 'aaaaaaaa1', type: 'Explore', description: 'Count', status, startTime: 0, tokenCount: 1 }] }))
  on('session.send', (_, e) => {
    sent.push(e.text)
    return { isDelivered: true }
  })
  const ui = await $.ui.mount(PANE)
  expect(sent.length).toBe(0)

  await Promise.all(Array.from({ length: presses }, () => ui.press({ key: 'send' })))
  await ui.unmount()
  return { sent, stored: () => stored }
}

test('two presses of Send deliver the shown text once', async ($, on) => {
  const { sent } = await pressSend($, on, 'running', 2)

  expect(sent.length).toBe(1)
  expect(sent[0]).toContain('wrap up')
  expect(sent[0]).toContain('grants no permissions')
})

test('an agent that finished since the preview needs a second confirmation', async ($, on) => {
  const { sent, stored } = await pressSend($, on, 'completed', 1)

  expect(sent.length).toBe(0)
  expect(stored().pending.finished).toBe(true)
  expect(stored().notice).toContain('resume')
})

test('sending again after a nudge went out says there is nothing to send', async ($, on) => {
  const { sent, stored } = await pressSend($, on, 'running', 1)
  await $.command.run({ command: 'nudge', args: 'send', origin: { kind: 'composer' }, presentation: { isFullscreen: true } as any })

  expect(sent.length).toBe(1)
  expect(stored().notice).toBe('Nothing to send.')
})

test('words after send stop the send', async ($, on) => {
  const sent: string[] = []
  on('session.send', (_, e: any) => {
    sent.push(e.text)
    return { isDelivered: true }
  })
  const out: any = await $.command.run({ command: 'nudge', args: 'send 2 other', origin: { kind: 'composer' }, presentation: { isFullscreen: true } as any })

  expect(out.text).toContain('Nothing was sent')
  expect(sent.length).toBe(0)
})
