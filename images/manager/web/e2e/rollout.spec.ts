import {expect, test} from '@playwright/test'

import {cspRefusals, Service, setUp, virtualAuthenticator} from './service'

// The seed's draft moves every kind to 0.29.0 (seeded.py rollout): a machine sent it runs it at its next row, but r1,
// whose update fails.
test('a release to many machines goes out in waves, pauses at a failure, goes on, and stops', async ({page}) => {
    const service = new Service(true, 'rollout')
    const refused = cspRefusals(page)
    try {
        await service.start()
        await virtualAuthenticator(page)
        await setUp(page, service)
        const nav = page.getByRole('navigation', {name: 'Sections'})

        // Apply says the waves before Publish, and sends the release to the first alone, a hold to the rest, which
        // their update timers decided.
        await nav.getByRole('link', {name: /^Apply/}).click()
        await expect(page.getByText('release in 4 waves')).toBeVisible()
        await expect(page.getByText('a1 · r1 · r2 · c1')).toBeVisible()
        await page.getByRole('button', {name: 'Publish'}).click()
        const publish = page.getByRole('alertdialog')
        await expect(publish.getByRole('heading', {name: 'Publish to 4 machines?'})).toBeVisible()
        await publish.getByRole('button', {name: 'Publish'}).click()
        const waves = page.locator('.k-issue', {hasText: 'to 0.29.0'})
        await expect(waves.getByText(/^wave 1 of 4 · sent/)).toBeVisible()
        await expect(waves.getByText('Then r1 · r2 · c1')).toBeVisible()

        // The Overview shows it in place of its lines' rows.
        await nav.getByRole('link', {name: 'Overview'}).click()
        const updates = page.getByRole('region', {name: 'Updates'})
        await expect(updates.getByText('Updating to 0.29.0')).toBeVisible()
        await expect(updates.getByText('Installing 0.29.0, then stay')).toHaveCount(0)

        // a1 runs it: a round to settle, then r1's wave, whose update fails at the next round.
        await nav.getByRole('link', {name: /^Apply/}).click()
        await expect(async () => {
            await page.getByRole('button', {name: 'Read facts now'}).click()
            await expect(waves.getByText('Update to 0.29.0 paused')).toBeVisible({timeout: 3_000})
        }).toPass({timeout: 90_000})
        await expect(waves.getByText("r1's update ended failed")).toBeVisible()
        await expect(page.getByText('Rolling out the wave')).toBeVisible()
        await expect(page.getByText(/^Rollout · wave 2 of 4/)).toBeVisible()
        // The Publish that started it reads as the first wave.
        await expect(page.getByText(/^Publish · revision \d+ · wave 1 of 4/)).toBeVisible()

        // Paused on the Overview too: Go on now sends r2's wave, Stop leaves c1 on what it had.
        await nav.getByRole('link', {name: 'Overview'}).click()
        await expect(updates.getByText(/^wave 2 of 4 · sent/)).toBeVisible()
        await updates.getByRole('button', {name: 'Go on now'}).click()
        const goOn = page.getByRole('alertdialog', {name: 'Send wave 3 of 4 now?'})
        await expect(goOn.getByText('r2 gets the release at once')).toBeVisible()
        await goOn.getByRole('button', {name: 'Go on now'}).click()
        await expect(updates.getByText('Updating to 0.29.0')).toBeVisible()
        await expect(updates.getByText(/^wave 3 of 4 · sent/)).toBeVisible()
        await updates.getByRole('button', {name: 'Stop'}).click()
        const stop = page.getByRole('alertdialog', {name: 'Stop the rollout?'})
        await expect(stop.getByText('holds, off its update timer')).toBeVisible()
        await stop.getByRole('button', {name: 'Stop'}).click()
        await expect(updates.getByText('Updating to 0.29.0')).toHaveCount(0)
        await expect(updates.getByText('Installing 0.29.0, then stay').first()).toBeVisible()
        await expect(page.getByText('Rollout of 0.29.0 stopped')).toBeVisible()
        expect(refused).toEqual([])
    } finally {
        await service.dispose()
    }
})
