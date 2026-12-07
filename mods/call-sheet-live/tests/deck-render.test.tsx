import { expect, test } from 'claude-code/testing'

const ABOVE = {
  plugin: 'call-sheet-live',
  component: 'AbovePrompt',
  props: { hasSurvey: false },
  surface: 'terminal',
} as const

const ROWS = [
  'Call sheet · seats 1/2 active · steps 3',
  'main → Explore-a0298079: handoff to Explore-a0298079',
  'Explore-a0298079: started',
]

// The mod keeps its rows in $.state; seed them the way a prior tick would have stored them.
const seeded = (rows: string[]) => ({ value: { value: rows, version: 1 } })

test('the deck draws the header and each feed row above the prompt', async ($, on) => {
  on('state.get', () => seeded(ROWS))

  const ui = await $.ui.mount(ABOVE)

  expect((await ui.find({ type: 'Text', text: /Call sheet · seats 1\/2 active · steps 3/ }))?.text).toBe(ROWS[0])
  expect((await ui.find({ type: 'Text', text: /main → Explore-a0298079/ }))?.text).toBe(ROWS[1])
  expect((await ui.find({ type: 'Text', text: /Explore-a0298079: started/ }))?.text).toBe(ROWS[2])
  await ui.unmount()
})

test('with no rows the deck draws nothing and leaves the row to the engine', async ($, on) => {
  on('state.get', () => seeded([]))
  // A hook here stands for the engine's own AbovePrompt; the deck must hand over to it.
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine row</Text>
  })

  const ui = await $.ui.mount(ABOVE)

  expect((await ui.find({ type: 'Text', text: /engine row/ }))?.text).toBe('engine row')
  expect(await ui.find({ type: 'Text', text: /Call sheet/ })).toBeFalsy()
  await ui.unmount()
})

test('a survey on screen wins: the deck steps aside', async ($, on) => {
  on('state.get', () => seeded(ROWS))
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>survey</Text>
  })

  const ui = await $.ui.mount({ ...ABOVE, props: { hasSurvey: true } })

  expect((await ui.find({ type: 'Text', text: /survey/ }))?.text).toBe('survey')
  expect(await ui.find({ type: 'Text', text: /Call sheet/ })).toBeFalsy()
  await ui.unmount()
})
