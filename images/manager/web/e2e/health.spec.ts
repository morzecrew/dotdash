import {expect, test, type Page} from '@playwright/test'

import {cspRefusals, Service, setUp, virtualAuthenticator} from './service'

// The seed mid-update (seeded.py updating): a1's row written 4 minutes into an update counts no services, so r1's
// leg to a is down meanwhile; r2's facts read last as a row that doesn't verify.
async function seeded(page: Page, run: (service: Service) => Promise<void>) {
    const service = new Service(true, 'updating')
    const refused = cspRefusals(page)
    try {
        await service.start()
        await virtualAuthenticator(page)
        await setUp(page, service)
        await run(service)
        expect(refused).toEqual([])
    } finally {
        await service.dispose()
    }
}

test('a server mid-update reads as updating, never down, and its relays’ legs wait for it', async ({page}) => {
    await seeded(page, async (service) => {
        await page.goto(`${service.url}/machines`)
        await expect(page.getByRole('row', {name: /^a1 /}).getByText('Updating')).toBeVisible()
        await page.getByRole('button', {name: /^Needs you/}).click()
        await expect(page.getByRole('row', {name: /^r2 /})).toBeVisible()
        await expect(page.getByRole('row', {name: /^a1 /})).toHaveCount(0)
        await page.getByRole('button', {name: /^Any state/}).click()

        await page.goto(`${service.url}/machines/a1`)
        await expect(page.getByText('Updating', {exact: true})).toBeVisible()
        await page.getByText('row written while updating').hover()
        await expect(page.getByRole('tooltip')).toContainText('its next row settles it')
        const relays = page.getByRole('region', {name: 'Relays carrying a'})
        await expect(relays.getByText('waits for a1')).toBeVisible()
        await expect(relays.getByText('down')).toHaveCount(0)

        await page.goto(`${service.url}/machines/r1`)
        await expect(page.getByRole('region', {name: 'Groups it carries'}).getByText('waits for a1')).toBeVisible()
    })
})

test('a row that doesn’t verify is said once, on the Health tile, without its installation id', async ({page}) => {
    await seeded(page, async (service) => {
        await page.goto(`${service.url}/machines/r2`)
        await expect(page.getByText('Facts unreadable')).toBeVisible()
        await expect(page.getByText(/its row does not verify against the roster's key/)).toHaveCount(1)
        await expect(page.getByText(/inst_/)).toHaveCount(0)
    })
})
