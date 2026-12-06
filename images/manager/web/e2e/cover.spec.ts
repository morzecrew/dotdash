import {expect, test} from '@playwright/test'

import {cspRefusals, Service, setUp, virtualAuthenticator} from './service'

// The seed's sites (seeded.py cover): a1 serves uptime-kuma, installed by hand; r1 vaultwarden, which the manager
// follows; r2 the bundled page.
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

        await expect(page.getByRole('row', {name: /vaultwarden on r1/})).toHaveCount(0)

        await page.goto(`${service.url}/machines/a1`)
        const a1 = page.getByRole('region', {name: 'Cover'})
        await expect(a1.getByText('not followed')).toBeVisible()
        await expect(a1.getByRole('button', {name: 'Take over uptime-kuma…'})).toBeVisible()

        await page.goto(`${service.url}/machines/r1`)
        const cover = page.getByRole('region', {name: 'Cover'})
        await expect(cover.getByText('http://vaultwarden:8080')).toBeVisible()
        await expect(cover.getByText('not followed')).toHaveCount(0)
        await expect(cover.getByRole('button', {name: /^Take over/})).toHaveCount(0)
        await cover.getByRole('link', {name: /vaultwarden/}).click()
        await expect(page.getByRole('heading', {name: /vaultwarden on r1/})).toBeVisible()
        await expect(page.getByRole('tab', {name: 'Document'})).toBeVisible()
        await page.goBack()
        await page.goto(`${service.url}/machines/r2`)
        await expect(page.getByRole('region', {name: 'Cover'}).getByText('no cover app', {exact: true})).toBeVisible()
        expect(refused).toEqual([])
    } finally {
        await service.dispose()
    }
})
