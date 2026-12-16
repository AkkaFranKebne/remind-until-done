import { expect, openList, test } from './fixtures'

// rud. 2.0, "Nags that learn" (2.0 doc 10.2, 10.3, 10.5): the TopBar icon and the Settings switch.

test('the Sparkles icon on the list opens Settings with focus on the switch', async ({ page }) => {
  await openList(page)
  await page.getByRole('link', { name: 'Nags that learn is on. Open in Settings.' }).click()

  await expect(page).toHaveURL('/settings#nags-that-learn')
  const toggle = page.getByRole('switch', { name: 'Nags that learn' })
  await expect(toggle).toBeFocused()
  await expect(toggle).toBeInViewport()
})

test('turning learning off asks first; on again needs no sheet; the icon follows', async ({
  page,
}) => {
  await page.goto('/settings')
  const toggle = page.getByRole('switch', { name: 'Nags that learn' })
  await expect(toggle).toBeChecked()

  await toggle.click()
  const sheet = page.getByRole('alertdialog', { name: 'Stop learning?' })
  await sheet.getByRole('button', { name: 'Keep it' }).click()
  await expect(sheet).toBeHidden()
  await expect(toggle).toBeChecked()

  await toggle.click()
  await sheet.getByRole('button', { name: 'Stop learning' }).click()
  await expect(sheet).toBeHidden()
  await expect(toggle).not.toBeChecked()
  await expect(page.getByText('Not learning.')).toBeVisible()

  await page.getByRole('link', { name: 'Back' }).click()
  await expect(
    page.getByRole('link', { name: 'Nags that learn is off. Open in Settings.' }),
  ).toBeVisible()

  await page.getByRole('link', { name: 'Nags that learn is off. Open in Settings.' }).click()
  // The row text is a tap target too.
  await page.getByText('Not learning.').click()
  await expect(page.getByRole('alertdialog')).toBeHidden()
  await expect(page.getByRole('switch', { name: 'Nags that learn' })).toBeChecked()
})
