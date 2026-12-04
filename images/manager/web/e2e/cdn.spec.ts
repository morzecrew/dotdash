import {expect, test} from '@playwright/test'

import {cspRefusals, Service, setUp, virtualAuthenticator} from './service'

const EDGE = 'q0.edge.example.net'
const GATEWAY = 'gw.example.org'

test('a CDN goes by the name its relay’s settings give it, its host in the tooltip and the detail', async ({page}) => {
    const service = new Service(true)
    const refused = cspRefusals(page)
    try {
        await service.start()
        await virtualAuthenticator(page)
        await setUp(page, service)
        // r1's CDNs, as its facts would name them, and their history as c1 read them: the seed's relays have none.
        await page.route('**/api/pools/hosts', (route) =>
            route.fulfill({
                json: [EDGE, GATEWAY].map((host) => ({host, kind: 'cdn', of: 'r1', groups: ['a'], held: []})),
            }),
        )
        const hour = 3600
        const end = Math.floor(Date.now() / 1000 / hour) * hour
        const up = Array.from({length: 48}, (_, i) => ({
            at: end - (47 - i) * hour,
            n: 1,
            mean: 1,
            p50: 1,
            p90: 1,
            max: 1,
        }))
        await page.route('**/api/history?*', (route) =>
            route.fulfill({
                json: {start: end - 47 * hour, end, step: hour, series: {[`cdn/${EDGE}`]: up, [`cdn/${GATEWAY}`]: up}},
            }),
        )
        await page.goto(`${service.url}/machines/r1`)

        // Named in r1's settings; the other keeps its domain, the field's placeholder.
        await page.getByRole('button', {name: 'Settings'}).click()
        const settings = page.getByRole('dialog', {name: 'Settings · r1'})
        await settings.getByRole('tab', {name: 'Links'}).click()
        await expect(settings.getByLabel(GATEWAY)).toHaveAttribute('placeholder', 'example.org')
        await settings.getByLabel(EDGE).fill('edge')
        await settings.getByRole('button', {name: 'Save'}).click()
        await expect(settings).toBeHidden()

        await page.getByRole('tab', {name: 'History'}).click()
        const card = page.getByRole('button', {name: /^CDN · edge/})
        await expect(card).toBeVisible()
        await expect(page.getByRole('button', {name: /^CDN · example\.org/})).toBeVisible()
        await card.hover()
        await expect(page.getByRole('tooltip')).toContainText(EDGE)
        await card.click()
        const detail = page.getByRole('dialog', {name: 'Through each path'})
        await expect(detail.getByRole('rowheader', {name: `CDN · edge ${EDGE}`})).toBeVisible()
        expect(refused).toEqual([])
    } finally {
        await service.dispose()
    }
})
