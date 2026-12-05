import {expect, test} from '@playwright/test'

import {cspRefusals, Service, setUp, virtualAuthenticator} from './service'

const EDGE = 'q0.edge.example.net'
const GATEWAY = 'gw.example.org'

test('a CDN goes by the name the operator gives it, its host in the tooltip and the detail', async ({page}) => {
    const service = new Service(true)
    const refused = cspRefusals(page)
    try {
        await service.start()
        await virtualAuthenticator(page)
        await setUp(page, service)
        // A CDN of r1, named, through the API (its pages come later); the other host no CDN holds keeps its domain.
        const made = await page.evaluate(
            async ({url, host}) =>
                (
                    await fetch(`${url}/api/cdns`, {
                        method: 'POST',
                        headers: {'content-type': 'application/json'},
                        body: JSON.stringify({name: 'edge', kind: 'site', of: 'r1', hosts: [{host}]}),
                    })
                ).status,
            {url: service.url, host: EDGE},
        )
        expect(made).toBe(201)
        // Their history as c1 read them: the seed's relays have none.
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
        // r1 reports the other host, which no CDN holds: a host it no longer carries would have no card.
        await page.route('**/api/machines/r1', async (route) => {
            const got = await route.fetch()
            const r1 = await got.json()
            const cdns = [...(r1.relay.cdns ?? []), {kind: 'site', hosts: [GATEWAY]}]
            await route.fulfill({response: got, json: {...r1, relay: {...r1.relay, cdns}}})
        })
        await page.goto(`${service.url}/machines/r1`)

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
