import { expect, test } from 'claude-code/testing'

const PANE = { plugin: 'call-sheet-live', component: 'Pane', requestId: 'crew', props: {}, surface: 'terminal' } as const
const seeded = (value: object) => ({ value: { value, version: 1 } })
const rows = [
  { id: 'aaaaaaaa1', face: '🦊', active: true, head: '🦊 Fox · running', task: '“Count”', who: 'Explore · under 🎬 main' },
  { id: 'bbbbbbbb2', face: '🐙', active: false, head: '🐙 Octopus · completed', task: '“Read”', who: 'Explore · under 🎬 main' },
]

test('the pane lists every agent and offers a nudge only for active ones', async ($, on) => {
  on('state.get', () => seeded({ rows, summary: '', pending: null, notice: '' }))
  const ui = await $.ui.mount(PANE)

  expect(await ui.find({ type: 'Text', text: /Explore/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /Octopus · completed/ })).toBeTruthy()
  expect(await ui.find({ type: 'Button', text: /Nudge 🦊/ })).toBeTruthy()
  expect(await ui.find({ type: 'Button', text: /Nudge 🐙/ })).toBeFalsy()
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
  const out: any = await $.command.run({ command: 'nudge', args: 'send fox other', origin: { kind: 'composer' }, presentation: { isFullscreen: true } as any })

  expect(out.text).toContain('Nothing was sent')
  expect(sent.length).toBe(0)
})

const talkView = { rows, summary: '', pending: null, notice: '', mascots: { aaaaaaaa1: { face: '🦊', name: 'Fox' }, bbbbbbbb2: { face: '🐙', name: 'Octopus' } }, talk: [
  { kind: 'brief', from: 'main', to: 'aaaaaaaa1', text: 'count the files', at: 1 },
  { kind: 'message', from: 'aaaaaaaa1', to: 'main', text: 'halfway', at: 2 },
  { kind: 'report', from: 'bbbbbbbb2', to: 'main', text: 'all read', at: 3, status: 'completed' },
] }

test('the talk view shows the whole timeline with mascots and a way back', async ($, on) => {
  on('state.get', () => seeded({ ...talkView, mode: 'talk', thread: null }))
  const ui = await $.ui.mount(PANE)

  expect(await ui.find({ type: 'Text', text: /🎬 main → 🦊 Fox, brief/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /all read/ })).toBeTruthy()
  expect(await ui.find({ type: 'Button', text: /Back/ })).toBeTruthy()
  expect(await ui.find({ type: 'Button', text: /Nudge 🦊/ })).toBeFalsy()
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
function engine(on: any, writes: string[], agents = ['aaaaaaaa1'], world?: { session: string, agents: any[] }) {
  let stored: any
  let version = 0
  on('state.get', () => ({ value: { value: stored, version } }))
  on('state.set', (_: any, e: any) => {
    if (e.ifVersion !== undefined && e.ifVersion !== version) return { value: { isSet: false, version } }
    stored = e.value
    return { value: { isSet: true, version: ++version } }
  })
  on('clock.now', () => ({ value: 1000 }))
  on('session.id', () => ({ value: world?.session ?? 'test-session' }))
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_DATA: '/data' } }))
  on('fs.exists', () => ({ value: false }))
  on('fs.write', (_: any, e: any) => {
    writes.push(String(e.content ?? e.data ?? JSON.stringify(e)))
    return { value: undefined }
  })
  on('agent.list', () => ({ value: world?.agents ?? agents.map((id, i) => ({ id, type: 'Explore', description: 'Count', status: 'running', startTime: i, tokenCount: 1 })) }))
  on('agent.spawn', () => ({ model: 'haiku', agentId: 'aaaaaaaa1' }))
  on('agent.report', (_: any, e: any) => ({ text: e.text }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  return () => stored
}

const slash = (command: string, args = '') => ({ command, args, origin: { kind: 'composer' }, presentation: { isFullscreen: true } as any })

test('briefs and reports reach the pane, never the log or the command reply', async ($, on) => {
  const writes: string[] = []
  const stored = engine(on, writes)
  await $.agent.spawn({ prompt: 'SECRET-BRIEF', description: 'Count', subagentType: 'Explore' })
  const report: any = await $.agent.report({ agentId: 'aaaaaaaa1', subagentType: 'Explore', provider: { plugin: 'engine', tier: 'core' }, status: 'completed', text: 'SECRET-REPORT' })
  const out: any = await $.command.run(slash('crew-talk'))

  expect(report.text).toBe('SECRET-REPORT')
  expect(stored().talk.map((x: any) => x.kind)).toEqual(['brief', 'report'])
  expect(stored().mode).toBe('talk')
  expect(out.text).toBe('Crew pane opened.')
  expect(writes.length).toBeGreaterThan(0)
  expect(writes.join('')).not.toContain('SECRET')

  await $.command.run(slash('crew'))
  expect(stored().mode).toBe('status')
})

test('Talk opens a thread and Back returns to the list', async ($, on) => {
  const stored = engine(on, [])
  await $.command.run(slash('crew'))
  const list = await $.ui.mount(PANE)
  await list.press({ key: 'talk-aaaaaaaa1' })
  await list.unmount()
  expect(stored().thread).toBe('aaaaaaaa1')

  const thread = await $.ui.mount(PANE)
  await thread.press({ key: 'back' })
  await thread.unmount()
  expect(stored().mode).toBe('status')
})

async function nudge($: any, on: any, args: string, agents: string[]) {
  const stored = engine(on, [], agents)
  const out: any = await $.command.run(slash('nudge', args))
  return { text: out.text as string, pending: stored().pending }
}

test('a nudge by mascot name goes to that agent', async ($, on) => {
  const { pending, text } = await nudge($, on, 'octopus check the tests', ['a1', 'b2'])

  expect(pending).toEqual({ id: 'b2', text: 'check the tests', finished: false })
  expect(text).toContain('🐙 Octopus')
})

test('a nudge without a name goes to the only running agent', async ($, on) => {
  const { pending } = await nudge($, on, 'check the tests', ['a1'])

  expect(pending.id).toBe('a1')
  expect(pending.text).toBe('check the tests')
})

test('with two running and no name, nothing is prepared and the names are given', async ($, on) => {
  const { pending, text } = await nudge($, on, 'check the tests', ['a1', 'b2'])

  expect(pending).toBe(null)
  expect(text).toContain('/nudge fox <message> or /nudge octopus <message>')
})

async function logged($: any, on: any, read: () => any) {
  const writes: string[] = []
  on('fs.exists', () => ({ value: true }))
  on('fs.read', read)
  on('fs.write', (_: any, e: any) => {
    writes.push(String(e.content ?? e.data ?? JSON.stringify(e)))
    return { value: undefined }
  })
  on('state.get', () => ({ value: { value: undefined, version: 0 } }))
  on('state.set', () => ({ value: { isSet: true, version: 1 } }))
  on('clock.now', () => ({ value: 1000 }))
  on('session.id', () => ({ value: 'test-session' }))
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_DATA: '/data' } }))
  on('agent.list', () => ({ value: [{ id: 'aaaaaaaa1', type: 'Explore', description: 'Count', status: 'running', startTime: 0, tokenCount: 1 }] }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  await $.command.run(slash('crew'))
  return writes
}

test('a resumed session adds to its log', async ($, on) => {
  const writes = await logged($, on, () => ({ value: '{"v":1,"event":"earlier"}\n' }))

  expect(writes.length).toBe(1)
  expect(writes[0]).toContain('earlier')
  expect(writes[0]).toContain('aaaaaaaa1')
})

test('a log that cannot be read is not written over', async ($, on) => {
  const writes = await logged($, on, () => {
    throw new Error('EACCES')
  })

  expect(writes.length).toBe(0)
})

test('a draft prepared while another is sending is kept', async ($, on) => {
  const newer = { id: 'aaaaaaaa1', text: 'second', finished: false }
  let stored: any = { rows, summary: '', pending: { id: 'aaaaaaaa1', text: 'first', finished: false }, notice: '' }
  let version = 1
  on('state.get', () => ({ value: { value: stored, version } }))
  on('state.set', (_: any, e: any) => {
    if (e.ifVersion !== undefined && e.ifVersion !== version) return { value: { isSet: false, version } }
    stored = e.value
    return { value: { isSet: true, version: ++version } }
  })
  on('clock.now', () => ({ value: 1000 }))
  on('session.id', () => ({ value: 'test-session' }))
  on('agent.list', () => ({ value: [{ id: 'aaaaaaaa1', type: 'Explore', description: 'Count', status: 'running', startTime: 0, tokenCount: 1 }] }))
  on('session.send', () => {
    stored = { ...stored, pending: newer, notice: 'Nudge again?' }
    version++
    return { isDelivered: true }
  })
  const ui = await $.ui.mount(PANE)
  await ui.press({ key: 'send' })
  await ui.unmount()

  expect(stored.pending).toEqual(newer)
  expect(stored.notice).toContain('Nudge sent.')
  expect(stored.notice).toContain('Nudge again?')
})

test('/crew and a bare /nudge say so when the agent list cannot be read', async ($, on) => {
  on('agent.list', () => {
    throw new Error('gone')
  })

  for (const command of ['crew', 'nudge']) {
    const out: any = await $.command.run(slash(command))
    expect(out.text).toContain('could not be read')
  }
})

// A /clear while the engine still lists an agent that had stopped: the session id changes, the list does not.
const listed = (id: string, status: string, startTime: number) => ({ id, type: 'Explore', description: id === 'aaaaaaaa1' ? 'stopped-one' : id, status, startTime, tokenCount: 1 })

async function cleared($: any, on: any) {
  const world = { session: 'before', agents: [listed('aaaaaaaa1', 'killed', 0), listed('running-one', 'running', 1)] }
  const stored = engine(on, [], [], world)
  on('session.send', () => ({ isDelivered: true }))
  await $.command.run(slash('crew'))
  world.session = 'after'
  await $.command.run(slash('crew'))
  const listing = async () => (await $.command.run(slash('nudge'))).text as string
  return { world, stored, listing }
}

test('an agent that stopped before /clear is not listed again, a running one stays', async ($, on) => {
  const { world, listing } = await cleared($, on)

  expect(await listing()).not.toContain('stopped-one')
  expect(await listing()).toContain('running-one')
  world.agents = [listed('aaaaaaaa1', 'killed', 0), listed('running-one', 'completed', 1)]
  expect(await listing()).toContain('running-one')
  expect(await listing()).not.toContain('stopped-one')
})

test('sending a nudge after /clear does not bring the stopped agent back', async ($, on) => {
  const { stored, listing } = await cleared($, on)

  await $.command.run(slash('nudge', 'wrap up'))
  await $.command.run(slash('nudge', 'send'))

  expect(stored().notice).toContain('Nudge sent')
  expect(await listing()).not.toContain('stopped-one')
})

test('an agent stopped before /clear is listed once it runs again', async ($, on) => {
  const { world, listing } = await cleared($, on)

  world.agents = [listed('aaaaaaaa1', 'running', 0)]
  expect(await listing()).toContain('stopped-one')
  world.agents = [listed('aaaaaaaa1', 'completed', 0)]
  expect(await listing()).toContain('stopped-one')
})

test('an agent resumed and finished between two looks is listed', async ($, on) => {
  const { world, listing } = await cleared($, on)

  await $.agent.spawn({ prompt: 'again', resume: true } as any)
  world.agents = [listed('aaaaaaaa1', 'completed', 0)]
  expect(await listing()).toContain('stopped-one')
})

test('a /clear that lands between the two reads still hides the stopped agent', async ($, on) => {
  let isCleared = false
  let isArmed = false
  // The first read after arming answers from before the /clear; every later one from after it.
  const read = <T,>(before: T, after: T) => {
    const value = isCleared ? after : before
    if (isArmed) isCleared = true
    return value
  }
  engine(on, [], [], {
    get session() { return read('before', 'after') },
    get agents() { return read([listed('aaaaaaaa1', 'running', 0)], [listed('aaaaaaaa1', 'killed', 0)]) },
  })
  await $.command.run(slash('crew'))
  isArmed = true
  await $.command.run(slash('crew'))

  expect((await $.command.run(slash('nudge')) as any).text).not.toContain('stopped-one')
})
