import {expect, test, type Page} from '@playwright/test'

import {cspRefusals, Service, setUp, virtualAuthenticator} from './service'

// The seed with a latency (seeded.py latency): c1 reads xhttp through r1 in 168 ms, 412 on a new connection, reality
// blocked, 50 to r1; a1's line 96, everyone on 0.29.
async function seeded(page: Page, run: (service: Service) => Promise<void>) {
    const service = new Service(true, 'latency')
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

test('a latency in a canary’s matrix opens where its time goes, split by the legs it crossed', async ({page}) => {
    await seeded(page, async (service) => {
        await page.goto(`${service.url}/machines/c1`)
        const reaches = page.getByRole('region', {name: 'What it reaches'})
        await reaches.getByRole('button', {name: 'r1 · a, xhttp, 168 ms: where the time goes'}).click()

        const dialog = page.getByRole('dialog', {name: 'Where the time goes'})
        await expect(dialog.getByText('c1 → r1 → a1')).toBeVisible()
        // 168 less the way to r1 (50) and the line (96): a leg of about 22; 412 less two round trips: setup about 76.
        await expect(dialog.getByRole('img', {name: /^Round trip 168 ms/})).toHaveAccessibleName(
            'Round trip 168 ms: to the entry 50, relay leg about 22, upstream line 96',
        )
        await expect(dialog.getByRole('img', {name: /^New connection 412 ms/})).toBeVisible()
        await expect(dialog.getByText('The upstream line is most of it: 96 of 168 ms.')).toBeVisible()

        // A blocked path: its cause in place of the bars.
        await dialog.getByRole('button', {name: /reality/}).click()
        await expect(dialog.getByText('reality is blocked on this path')).toBeVisible()
        await dialog.getByRole('button', {name: /xhttp/}).click()
        await expect(dialog.getByRole('img', {name: /^Round trip 168 ms/})).toBeVisible()

        await dialog.getByRole('button', {name: 'Close', exact: true}).last().click()
        await expect(dialog).toBeHidden()
    })
})

test('a canary’s row in Topology breaks down its slowest path', async ({page}) => {
    await seeded(page, async (service) => {
        await page.goto(`${service.url}/topology`)
        await page.getByRole('button', {name: 'Show'}).click()
        await page.getByRole('menuitemcheckbox', {name: 'Canaries'}).click()
        await page.keyboard.press('Escape')
        await page.getByRole('button', {name: /^Canary c1/}).click()
        const inspector = page.getByRole('complementary', {name: 'c1'})
        await inspector.getByRole('button', {name: 'Break down r1 · a: where the time goes'}).click()

        const dialog = page.getByRole('dialog', {name: 'Where the time goes'})
        await expect(dialog.getByRole('button', {name: /xhttp/})).toHaveAttribute('aria-pressed', 'true')
        await expect(dialog.getByText('Relay leg', {exact: true})).toBeVisible()
        await dialog.getByRole('link', {name: 'Open c1'}).click()
        await expect(page).toHaveURL(/\/machines\/c1$/)
    })
})

test('Topology lists who watches a machine with their readings, and an upstream its exit', async ({page}) => {
    await seeded(page, async (service) => {
        await page.goto(`${service.url}/topology`)
        await page.getByRole('button', {name: 'Show'}).click()
        await page.getByRole('menuitemcheckbox', {name: 'Canaries'}).click()
        await page.getByRole('menuitemcheckbox', {name: 'Upstreams'}).click()
        await page.keyboard.press('Escape')
        await page.getByRole('button', {name: /^Relay r1/}).click()
        const watched = page.getByRole('complementary', {name: 'r1'}).getByRole('region', {name: 'Watched by'})
        await expect(watched).toContainText('c1 · a')
        await expect(watched).toContainText('xhttp 168 ms')

        await page.getByRole('button', {name: /^Upstream upstream-0/}).click()
        const exit = page.getByRole('complementary', {name: 'upstream-0'}).getByRole('region', {name: 'Exit'})
        await expect(exit).toContainText('203.0.113.7')
        await expect(exit.getByRole('link', {name: 'CleanIP'})).toHaveAttribute(
            'href',
            'https://cleanip.io/203.0.113.7',
        )
    })
})

test('CleanIP’s word on a server’s exit, with the key kept under Advanced', async ({page}) => {
    await seeded(page, async (service) => {
        await page.goto(`${service.url}/machines/a1`)
        const exit = page.getByRole('region', {name: 'Exit'})
        await expect(exit.getByText('71 · B · Datacenter IP · Broadcast IP')).toBeVisible()
        await expect(exit.getByRole('link', {name: 'CleanIP'})).toHaveAttribute(
            'href',
            'https://cleanip.io/203.0.113.7',
        )

        await page.goto(`${service.url}/settings/advanced`)
        await expect(page.getByText(/^Read .* · 1 exit · 17 new addresses left$/)).toBeVisible()
        await expect(page.getByText('cip_e2e')).toHaveCount(0)
    })
})
