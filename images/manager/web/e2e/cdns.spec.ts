import {expect, test, type Page} from '@playwright/test'

import {cspRefusals, Service, setUp, virtualAuthenticator} from './service'

// The seed with CDNs (seeded.py cdns): edge-a in front of r1, gw at r2's door that c1 finds stalled, an unnamed one
// in front of a1, and a host r1 reports that no CDN holds.
const SPARE = 'q9.cdn.example.net'
const HOSTS = ['q0.edge.example.net', 'q1.edge.example.net']

/** Two days of hourly readings of edge-a's hosts, as c1 read them: q1 through 3 hours in 4. */
async function history(page: Page) {
    const hour = 3600
    const end = Math.floor(Date.now() / 1000 / hour) * hour
    const points = (up: (i: number) => number) =>
        Array.from({length: 48}, (_, i) => {
            const mean = up(i)
            return {at: end - (47 - i) * hour, n: 1, mean, p50: mean, p90: mean, max: mean}
        })
    await page.route('**/api/cdns/*/history?*', (route) =>
        route.fulfill({
            json: {
                start: end - 47 * hour,
                end,
                step: hour,
                series: {[`cdn/${HOSTS[0]}`]: points(() => 1), [`cdn/${HOSTS[1]}`]: points((i) => (i % 4 ? 1 : 0))},
            },
        }),
    )
}

async function seeded(page: Page, run: (service: Service) => Promise<void>) {
    const service = new Service(true, 'cdns')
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

test('the CDNs page lists each CDN, failing first, and makes a reported host one through its checklist', async ({
    page,
}) => {
    await seeded(page, async (service) => {
        await page.goto(`${service.url}/cdns`)
        await expect(page.getByRole('heading', {name: 'CDNs'})).toBeVisible()
        await expect(page.getByText('1 failing')).toBeVisible()
        const rows = page.locator('tbody tr')
        await expect(rows).toHaveCount(3)
        await expect(rows.first()).toContainText('gw')
        await expect(rows.first()).toContainText('download stalled at c1')
        await expect(rows.filter({hasText: 'edge-a'})).toContainText('1 of 1 canary')

        // The Machines page's toolbar: a filter by name or any host, and Needs you, both in the URL.
        const filter = page.getByRole('searchbox', {name: 'Filter by name or host'})
        await filter.fill('gw7.gateway')
        await expect(rows).toHaveCount(1)
        await expect(rows.first()).toContainText('gw')
        await expect(page).toHaveURL(/q=gw7\.gateway/)
        await filter.fill('nothing-here')
        await expect(page.getByText('No CDN matches these filters.')).toBeVisible()
        await page.getByRole('button', {name: 'Clear filters'}).click()
        await expect(rows).toHaveCount(3)
        // gw, stalled at c1, and the one in front of a1, which no canary watches; edge-a gets through.
        await page.getByRole('button', {name: /Needs you/}).click()
        await expect(page).toHaveURL(/attention=true/)
        await expect(rows).toHaveCount(2)
        await expect(rows.filter({hasText: 'edge-a'})).toHaveCount(0)
        await page.getByRole('button', {name: 'Any state'}).click()
        await expect(rows).toHaveCount(3)

        const spare = page.getByRole('region', {name: 'Not in a CDN yet'})
        await expect(spare).toContainText(SPARE)
        await spare.getByRole('button', {name: 'Make it a CDN'}).click()
        const add = page.getByRole('dialog', {name: 'Add a CDN'})
        await expect(add.getByRole('radio', {name: 'HTTPS · site'})).toBeChecked()
        await expect(add.getByLabel('Host 1')).toHaveValue(SPARE)
        await add.getByLabel('Name', {exact: true}).fill('edge-c')
        await add.getByRole('button', {name: 'Add and show setup'}).click()

        // Step two: its checklist, r1's SNI names already carrying the host.
        const list = page.getByRole('dialog', {name: /edge-c/})
        await expect(list.getByText('At the CDN')).toBeVisible()
        await expect(list.getByText('r1’s SNI names carry every host')).toBeVisible()
        await list.getByRole('button', {name: 'Open its page'}).click()
        await expect(page.getByRole('heading', {name: /edge-c/})).toBeVisible()
        await expect(page.getByRole('region', {name: 'Setup'})).toBeVisible()
        await page.goto(`${service.url}/cdns`)
        await expect(page.getByRole('region', {name: 'Not in a CDN yet'})).toHaveCount(0)
    })
})

test('a CDN’s page reads its hosts and canaries, and pauses and resumes it through a confirm', async ({page}) => {
    await seeded(page, async (service) => {
        await page.goto(`${service.url}/machines/r1`)
        const card = page.getByRole('region', {name: 'CDNs'})
        await expect(card).toContainText(SPARE)
        await card.getByRole('link', {name: /edge-a/}).click()
        await expect(page).toHaveURL(/\/cdns\/cdn_0000e00a$/)

        await expect(page.getByRole('heading', {name: /edge-a/})).toBeVisible()
        await expect(page.getByRole('tab', {name: 'Overview'})).toHaveAttribute('aria-selected', 'true')
        const hosts = page.getByRole('region', {name: 'Hosts'})
        await expect(hosts).toContainText('q0.edge.example.net')
        await expect(hosts).toContainText('q1.edge.example.net')
        await expect(page.getByRole('region', {name: 'As canaries read it'})).toContainText('c1')

        await page.getByRole('button', {name: 'Actions'}).click()
        await page.getByRole('menuitem', {name: /Take off devices’ links/}).click()
        const pause = page.getByRole('alertdialog', {name: 'Take edge-a off devices’ links?'})
        await pause.getByRole('button', {name: 'Take off links'}).click()
        await expect(page.getByText('edge-a goes off devices’ links at Publish', {exact: true})).toBeVisible()
        await expect(page.getByText('Paused', {exact: true})).toBeVisible()

        await page.getByRole('button', {name: 'Actions'}).click()
        await page.getByRole('menuitem', {name: /Give devices its links again/}).click()
        await page
            .getByRole('alertdialog', {name: 'Give devices edge-a’s links again?'})
            .getByRole('button', {name: 'Give links again'})
            .click()
        await expect(page.getByText('edge-a goes back on devices’ links at Publish', {exact: true})).toBeVisible()
        await expect(page.getByText('Paused', {exact: true})).toHaveCount(0)
    })
})

test('a CDN’s History tab has a card per host, and a card opens the chart viewer with every host', async ({page}) => {
    await seeded(page, async (service) => {
        await history(page)
        await page.goto(`${service.url}/cdns/cdn_0000e00a`)
        await page.getByRole('tab', {name: 'History'}).click()
        const section = page.getByRole('region', {name: 'Hosts'})
        await expect(section).toContainText('through, as every canary reads them')
        await expect(section.getByRole('button', {name: new RegExp(`^${HOSTS[0]}`)})).toContainText('100')
        const card = section.getByRole('button', {name: new RegExp(`^${HOSTS[1]}`)})
        await expect(card).toContainText('75')
        await card.click()

        const detail = page.getByRole('dialog', {name: 'Through each host'})
        await expect(detail).toContainText(`edge-a · opened from ${HOSTS[1]}`)
        await expect(detail.getByRole('button', {name: '30 d'})).toBeVisible()
        await expect(detail.getByRole('rowheader', {name: HOSTS[0], exact: true})).toBeVisible()
        await expect(detail.getByRole('rowheader', {name: HOSTS[1], exact: true})).toBeVisible()
        await detail.getByRole('button', {name: 'Close'}).last().click()
        await expect(detail).toHaveCount(0)
    })
})

test('Topology shows each CDN beside its machine, finds one by a host, and its inspector opens its page', async ({
    page,
}) => {
    await seeded(page, async (service) => {
        await page.goto(`${service.url}/topology`)
        await expect(page.getByRole('button', {name: /^Relay r1/})).toBeVisible()
        await expect(page.getByRole('button', {name: /^CDN /})).toHaveCount(0)
        await page.getByRole('button', {name: 'Show'}).click()
        await page.getByRole('menuitemcheckbox', {name: 'CDNs'}).click()
        await page.keyboard.press('Escape')
        await expect(page.getByRole('button', {name: /^CDN edge-a/})).toBeVisible()
        await expect(page.getByRole('button', {name: /^CDN gw/})).toBeVisible()
        await expect(page.getByRole('button', {name: /^CDN example\.net/})).toBeVisible()

        // Found by a host, not only its name: Enter selects the first match.
        await page.getByRole('searchbox', {name: 'Find a machine or CDN'}).fill('gw7.gateway')
        await page.keyboard.press('Enter')
        const gw = page.getByRole('complementary', {name: 'gw'})
        await expect(gw.getByRole('region', {name: 'In front of'})).toContainText('HTTP · door')
        await page.keyboard.press('Escape')

        await page.getByRole('button', {name: /^CDN edge-a/}).click()
        const edge = page.getByRole('complementary', {name: 'edge-a'})
        await expect(edge.getByText('Canaries')).toBeVisible()
        await expect(edge.getByRole('region', {name: 'Hosts'})).toContainText('q1.edge.example.net')
        await expect(edge.getByRole('region', {name: 'In front of'})).toContainText('r1')
        await edge.getByRole('link', {name: 'Open CDN'}).click()
        await expect(page).toHaveURL(/\/cdns\/cdn_0000e00a$/)
    })
})

test('a door CDN’s page reads its door, and its edge addresses saved in Settings show what Publish sets', async ({
    page,
}) => {
    await seeded(page, async (service) => {
        // gw at r2's door: r2 runs 0.28, so Publish sets its edge addresses there.
        await page.goto(`${service.url}/cdns/cdn_0000e00c`)
        const hosts = page.getByRole('region', {name: 'Hosts'})
        await expect(hosts.getByText('Door port')).toBeVisible()
        await expect(hosts).toContainText('8880')
        await expect(hosts).toContainText('any address')

        await page.getByRole('button', {name: 'Settings'}).click()
        const settings = page.getByRole('dialog', {name: 'Settings · gw'})
        await expect(settings.getByText('Publish sets them on r2; its Caddy restarts for a moment.')).toBeVisible()
        // Its gateway path is write-only: a row with Set…, unfolding the field in place and folding it away again.
        await settings.getByRole('button', {name: 'Path and XHTTP extra'}).click()
        const path = settings.locator('.k-secret', {hasText: 'Gateway path'})
        await expect(path.getByText('Not set', {exact: true})).toBeVisible()
        await expect(settings.getByLabel('Gateway path', {exact: true})).toHaveCount(0)
        await path.getByRole('button', {name: 'Set…'}).click()
        await settings.getByLabel('Gateway path', {exact: true}).fill('e/k3y/s')
        await path.getByRole('button', {name: 'Leave it out'}).click()
        await expect(settings.getByLabel('Gateway path', {exact: true})).toHaveCount(0)
        const edges = settings.getByLabel('Edge addresses')
        await edges.fill('198.51.100.0/24\nedge.example.net')
        await expect(settings.getByText('edge.example.net is not an IP address or range.')).toBeVisible()
        await expect(settings.getByRole('button', {name: 'Save'})).toBeDisabled()
        await edges.fill('198.51.100.0/24\n203.0.113.7')
        await settings.getByRole('button', {name: 'Save'}).click()
        await expect(settings).toHaveCount(0)

        // r2 still answers any address until Publish: the tooltip says what Publish sets.
        await hosts.getByText('any address').hover()
        await expect(page.getByRole('tooltip')).toContainText('Publish sets 198.51.100.0/24, 203.0.113.7 on r2')
        await page.getByRole('button', {name: 'Settings'}).click()
        await expect(page.getByRole('dialog', {name: 'Settings · gw'}).getByLabel('Edge addresses')).toHaveValue(
            '198.51.100.0/24\n203.0.113.7',
        )
    })
})
