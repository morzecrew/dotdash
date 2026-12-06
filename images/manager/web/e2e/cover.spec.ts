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
        await cover.getByRole('button', {name: 'Swap vaultwarden…'}).click()
        const swap = page.getByRole('dialog', {name: 'Swap vaultwarden on r1'})
        await expect(swap.getByRole('radio')).toHaveCount(4)
        await expect(swap.getByRole('radio', {name: /^beszel/})).toBeChecked()
        await swap.getByRole('button', {name: 'Cancel'}).click()
        await cover.getByRole('button', {name: 'Uninstall vaultwarden…'}).click()
        const sure = page.getByRole('alertdialog', {name: 'Uninstall vaultwarden from r1?'})
        await expect(sure).toContainText('r1’s site then serves the bundled page.')
        await sure.getByRole('button', {name: 'Make the ticket'}).click()
        const gone = page.getByRole('dialog', {name: 'Uninstall: vaultwarden on r1'})
        await expect(gone).toContainText('ssh root@r1 sh')
        await expect(gone).toContainText('its backups on the bucket stay')
        await gone.getByRole('button', {name: 'Close'}).first().click()
        await cover.getByRole('link', {name: /vaultwarden/}).click()
        await expect(page.getByRole('heading', {name: /vaultwarden on r1/})).toBeVisible()
        await expect(page.getByRole('tab', {name: 'Document'})).toBeVisible()
        await page.goBack()
        await page.goto(`${service.url}/machines/r2`)
        const r2 = page.getByRole('region', {name: 'Cover'})
        await expect(r2.getByText('no cover app', {exact: true})).toBeVisible()
        await r2.getByRole('button', {name: 'Add a cover app…'}).click()
        const add = page.getByRole('dialog', {name: 'Add a cover app to r2'})
        // The one fewest sites serve, picked first: a1 serves uptime-kuma, r1 vaultwarden.
        await expect(add.getByRole('radio', {name: /^beszel/})).toBeChecked()
        await expect(add.getByText('a public status page · 1 site serves it')).toBeVisible()
        await add.getByRole('radio', {name: /^gotify/}).check()
        await add.getByRole('button', {name: 'Install gotify…'}).click()
        const ticket = page.getByRole('dialog', {name: 'Install: gotify on r2'})
        await expect(ticket).toContainText('ssh root@r2 sh')
        await expect(add).toHaveCount(0)
        expect(refused).toEqual([])
    } finally {
        await service.dispose()
    }
})
