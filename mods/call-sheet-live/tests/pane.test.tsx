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

const talkView = { rows, summary: '', pending: null, notice: '', mascots: { aaaaaaaa1: '🦊', bbbbbbbb2: '🐙' }, talk: [
  { kind: 'brief', from: 'main', to: 'aaaaaaaa1', text: 'count the files', at: 1 },
  { kind: 'message', from: 'aaaaaaaa1', to: 'main', text: 'halfway', at: 2 },
  { kind: 'report', from: 'bbbbbbbb2', to: 'main', text: 'all read', at: 3, status: 'completed' },
] }

test('the talk view shows the whole timeline with mascots and a way back', async ($, on) => {
  on('state.get', () => seeded({ ...talkView, mode: 'talk', thread: null }))
  const ui = await $.ui.mount(PANE)

  expect(await ui.find({ type: 'Text', text: /🎬 main → 🦊 #1, brief/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /all read/ })).toBeTruthy()
  expect(await ui.find({ type: 'Button', text: /Back/ })).toBeTruthy()
  expect(await ui.find({ type: 'Button', text: /Nudge 1/ })).toBeFalsy()
  await ui.unmount()
})

test('a thread holds one agent only, and says when it has no report', async ($, on) => {
  on('state.get', () => seeded({ ...talkView, mode: 'talk', thread: 'aaaaaaaa1' }))
  const ui = await $.ui.mount(PANE)

  expect(await ui.find({ type: 'Text', text: /halfway/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /all read/ })).toBeFalsy()
  expect(await ui.find({ type: 'Text', text: /no report captured/ })).toBeTruthy()
  await ui.unmount()
})

// The engine's side of a session: a stored view, the log file, and agents that start and answer.
function engine(on: any, writes: string[]) {
  let stored: any
  let version = 0
  on('state.get', () => ({ value: { value: stored, version } }))
  on('state.set', (_: any, e: any) => {
    if (e.ifVersion !== undefined && e.ifVersion !== version) return { value: { isSet: false, version } }
    stored = e.value
    return { value: { isSet: true, version: ++version } }
  })
  on('clock.now', () => ({ value: 1000 }))
  on('session.id', () => ({ value: 'test-session' }))
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_DATA: '/data' } }))
  on('fs.read', () => ({ value: '' }))
  on('fs.write', (_: any, e: any) => {
    writes.push(String(e.content ?? e.data ?? JSON.stringify(e)))
    return { value: undefined }
  })
  on('agent.list', () => ({ value: [{ id: 'aaaaaaaa1', type: 'Explore', description: 'Count', status: 'running', startTime: 0, tokenCount: 1 }] }))
  on('agent.spawn', () => ({ model: 'haiku', agentId: 'aaaaaaaa1' }))
  on('agent.report', (_: any, e: any) => ({ text: e.text }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  return () => stored
}

const crew = (args: string) => ({ command: 'crew', args, origin: { kind: 'composer' }, presentation: { isFullscreen: true } as any })

test('briefs and reports reach the pane, never the log or the command reply', async ($, on) => {
  const writes: string[] = []
  const stored = engine(on, writes)
  await $.agent.spawn({ prompt: 'SECRET-BRIEF', description: 'Count', subagentType: 'Explore' })
  const report: any = await $.agent.report({ agentId: 'aaaaaaaa1', subagentType: 'Explore', provider: { plugin: 'engine', tier: 'core' }, status: 'completed', text: 'SECRET-REPORT' })
  const out: any = await $.command.run(crew('talk'))

  expect(report.text).toBe('SECRET-REPORT')
  expect(stored().talk.map((x: any) => x.kind)).toEqual(['brief', 'report'])
  expect(stored().mode).toBe('talk')
  expect(out.text).toBe('Crew pane opened.')
  expect(writes.length).toBeGreaterThan(0)
  expect(writes.join('')).not.toContain('SECRET')

  await $.command.run(crew('1'))
  expect(stored().thread).toBe('aaaaaaaa1')
  await $.command.run(crew(''))
  expect(stored().mode).toBe('status')
})

test('Talk opens a thread and Back returns to the list', async ($, on) => {
  const stored = engine(on, [])
  await $.command.run(crew(''))
  const list = await $.ui.mount(PANE)
  await list.press({ key: 'talk-aaaaaaaa1' })
  await list.unmount()
  expect(stored().thread).toBe('aaaaaaaa1')

  const thread = await $.ui.mount(PANE)
  await thread.press({ key: 'back' })
  await thread.unmount()
  expect(stored().mode).toBe('status')
})
