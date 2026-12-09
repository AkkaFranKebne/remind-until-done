import { SEED, addReminder, expect, openList, row, test } from './fixtures'

test('create a reminder, then mark it done', async ({ page }) => {
  await openList(page)
  await addReminder(page, 'Pay the electricity bill')

  await row(page, 'Pay the electricity bill').click()
  await expect(page.getByRole('heading', { name: 'Pay the electricity bill' })).toBeVisible()
  await page.getByRole('button', { name: 'Mark as done' }).click()
  await expect(page.getByText('Completed')).toBeVisible()

  await page.getByRole('link', { name: 'Back' }).click()
  await page
    .getByRole('group', { name: 'Filter reminders' })
    .getByRole('button', { name: /^Done/ })
    .click()
  await expect(row(page, 'Pay the electricity bill')).toBeVisible()
})

test('after Done on its page, the Done list says hello: rows hop one after another', async ({
  page,
}) => {
  await openList(page)
  // One done already (via Back, which says no hello), so the list has at least two rows.
  await addReminder(page, 'Water the plant')
  await row(page, 'Water the plant').click()
  await page.getByRole('button', { name: 'Mark as done' }).click()
  await expect(page.getByText('Completed')).toBeVisible()
  await page.getByRole('link', { name: 'Back' }).click()

  await addReminder(page, 'Call the bank')
  await row(page, 'Call the bank').click()
  const wash = page.getByTestId('done-wash')
  await page.getByRole('button', { name: 'Mark as done' }).click()
  // It really grows: a transition runs on it (a layer that appeared already on would just show).
  expect(await wash.evaluate((el) => el.getAnimations().length)).toBeGreaterThan(0)

  // First the page turns green: the done wash grows as a circle from the button over 0.7 s
  // (Inventory → Motion 3f), what jsdom can't check. By test id: the layer is aria-hidden decoration.
  await expect(wash).toHaveCSS('transition-duration', '0.7s')
  await expect(wash).toHaveCSS('clip-path', 'circle(150% at 50% 100%)')

  // After the done pause the page leaves for the Done list by itself.
  const list = page.getByRole('list', { name: 'done reminders' })
  await expect(list).toBeVisible({ timeout: 5000 })
  // A real browser works out each row's own delay from its --i: the stagger (Inventory → Motion 3e "Done list hello").
  // jsdom can't: it doesn't compute animations, hence this check here.
  const delays = await list
    .getByRole('link')
    .evaluateAll((links) => links.map((l) => getComputedStyle(l).animationDelay))
  // The seed may hold other done ones too: rows 1-6 start 60ms apart from 220ms, the rest are still.
  expect(delays.length).toBeGreaterThanOrEqual(2)
  expect(delays).toEqual(
    delays.map((_, i) => (i < 6 ? `${Math.round(220 + i * 60) / 1000}s` : '0s')),
  )
  // The newest, the one just done, sparkles; three, all with their own delay.
  // By class, against the e2e rule, on purpose: the sparkles are aria-hidden decoration, so no
  // role or label can find them. Don't copy this for anything a user can see or use.
  const sparkles = await row(page, 'Call the bank')
    .locator('svg.animate-sparkle')
    .evaluateAll((icons) => icons.map((i) => getComputedStyle(i).animationDelay))
  expect(sparkles).toEqual(['0.32s', '0.42s', '0.52s'])
})

test('at 5 active reminders the + button gives way to a note', async ({ page }) => {
  await openList(page) // the mock starts with 4 active
  await addReminder(page, 'Return the library books')

  await expect(page.getByRole('button', { name: 'Add reminder' })).toHaveCount(0)
  await expect(
    page.getByText(
      "You've hit 5 active reminders. Finish one before adding another. We believe in you.",
    ),
  ).toBeVisible()
})

test('edit the interval, then delete the reminder', async ({ page }) => {
  await openList(page)
  await row(page, SEED.plumber.title).click()

  await page.getByRole('button', { name: 'Edit' }).click()
  const sheet = page.getByRole('dialog', { name: 'Adjust the trap' })
  await sheet.getByRole('radio', { name: '2 h', exact: true }).check()
  await sheet.getByRole('button', { name: 'Save changes' }).click()
  await expect(sheet).toBeHidden()
  await expect(page.getByText('2 h', { exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'Delete' }).click()
  const confirm = page.getByRole('alertdialog', { name: 'Delete this reminder?' })
  await confirm.getByRole('button', { name: 'Delete' }).click()
  await expect(page.getByText("Gone. We'll pretend it never happened.")).toBeVisible()
  await expect(row(page, SEED.plumber.title)).toHaveCount(0)
})

test('on an Android phone the add sheet takes focus first, and the title once it has slid in', async ({
  page,
}) => {
  // Chrome on Android scrolls to a focused field at once; mid-slide the field is still below
  // the screen, and the scroll pushed the whole sheet above the top (2026-11-25).
  await openList(page)
  // Each focused element's role, label or tag, in order, kept on <body> for the test to read.
  await page.evaluate(() => {
    document.addEventListener('focusin', (e) => {
      if (!(e.target instanceof HTMLElement)) return
      const el = e.target
      const name = el.getAttribute('role') ?? el.getAttribute('aria-label') ?? el.tagName
      document.body.dataset.focusSeen = `${document.body.dataset.focusSeen ?? ''} ${name}`.trim()
    })
  })
  await page.getByRole('button', { name: 'Add reminder' }).click()

  const title = page
    .getByRole('dialog', { name: 'Set the trap' })
    .getByLabel('What are you forgetting?')
  await expect(title).toBeFocused()
  const seen = await page.evaluate(() => document.body.dataset.focusSeen ?? '')
  expect(seen.split(' ').slice(-2)).toEqual(['dialog', 'INPUT'])
})
