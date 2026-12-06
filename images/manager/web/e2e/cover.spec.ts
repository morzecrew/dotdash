import {expect, test} from '@playwright/test'

import {cspRefusals, Service, setUp, virtualAuthenticator} from './service'

// The seed's sites (seeded.py cover): a1 serves uptime-kuma, r1 vaultwarden, r2 the bundled page.
test('each site shows what it serves: on Machines and on its page', async ({page}) => {
    const service = new Service(true, 'cover')
    const refused = cspRefusals(page)
    try {
        await service.start()
        await virtualAuthenticator(page)
        await setUp(page, service)

        await page.goto(`${service.url}/machines`)
        await expect(page.getByRole('row', {name: /^a1 /})).toContainText('uptime-kuma')
        await expect(page.getByRole('row', {name: /^r1 /})).toContainText('vaultwarden')
        await expect(page.getByRole('row', {name: /^r2 /})).toContainText('bundled page')
        await page.goto(`${service.url}/machines?kind=canary`)
        await expect(page.getByRole('columnheader', {name: 'Cover'})).toHaveCount(0)

        await page.goto(`${service.url}/machines/r1`)
        const cover = page.getByRole('region', {name: 'Cover'})
        await expect(cover.getByText('vaultwarden', {exact: true})).toBeVisible()
        await expect(cover.getByText('http://vaultwarden:8080')).toBeVisible()
        await expect(cover.getByText('not followed')).toBeVisible()
        await page.goto(`${service.url}/machines/r2`)
        await expect(page.getByRole('region', {name: 'Cover'}).getByText('no cover app', {exact: true})).toBeVisible()
        expect(refused).toEqual([])
    } finally {
        await service.dispose()
    }
})
