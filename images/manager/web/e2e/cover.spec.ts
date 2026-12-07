import {expect, test} from '@playwright/test'

import {cspRefusals, Service, setUp, virtualAuthenticator} from './service'

// The seed's sites (seeded.py cover): a1 serves uptime-kuma, installed by hand; r1 vaultwarden, which the manager
// follows; r2 the bundled page.
test('each site shows what it serves: its apps under it on Machines, its card, one modal, the app’s page', async ({
    page,
}) => {
    const service = new Service(true, 'cover')
    const refused = cspRefusals(page)
    try {
        await service.start()
        await virtualAuthenticator(page)
        await setUp(page, service)

        // Machines: each followed app a slim row under its host; what a site lacks beside its name.
        await page.goto(`${service.url}/machines`)
        await expect(page.getByRole('row', {name: /^a1 /})).toContainText('uptime-kuma, not followed')
        await expect(page.getByRole('row', {name: /^vaultwarden Cover app/})).toBeVisible()
        await expect(page.getByRole('row', {name: /^r2 /})).toContainText('no cover app')
        await expect(page.getByRole('columnheader', {name: 'Cover'})).toHaveCount(0)
        await page.goto(`${service.url}/machines?kind=app`)
        await expect(page.getByRole('row', {name: /^vaultwarden r1/})).toBeVisible()
        await page.goto(`${service.url}/machines?kind=canary`)
        await expect(page.getByRole('row', {name: /Cover app/})).toHaveCount(0)

        await page.goto(`${service.url}/machines/a1`)
        const a1 = page.getByRole('region', {name: 'Cover'})
        await expect(a1.getByText('not followed')).toBeVisible()
        await expect(a1.getByRole('button', {name: 'Take over uptime-kuma…'})).toBeVisible()

        // The card reads, one button changes: no address, no Swap and Uninstall side by side.
        await page.goto(`${service.url}/machines/r1`)
        const cover = page.getByRole('region', {name: 'Cover'})
        await expect(cover.getByText('a password manager’s login page')).toBeVisible()
        await expect(cover.getByText('http://vaultwarden:8080')).toHaveCount(0)
        await expect(cover.getByRole('button')).toHaveText(['Change…'])
        await cover.getByRole('button', {name: 'Change…'}).click()
        const change = page.getByRole('dialog', {name: 'Cover of r1'})
        await expect(change.getByRole('radio')).toHaveCount(6)
        await expect(change.getByRole('radio', {name: /^beszel/})).toBeChecked()
        await expect(change.getByRole('button', {name: 'Swap to beszel…'})).toBeVisible()
        await change.getByRole('radio', {name: /^vaultwarden/}).check()
        await expect(change.getByRole('button', {name: 'Nothing to change'})).toBeDisabled()
        await change.getByRole('radio', {name: /^The bundled page/}).check()
        await change.getByRole('button', {name: 'Uninstall vaultwarden…'}).click()
        const gone = page.getByRole('dialog', {name: 'Uninstall: vaultwarden on r1'})
        await expect(gone).toContainText('ssh root@r1 sh')
        await gone.getByRole('button', {name: 'Close'}).first().click()
        await expect(change).toHaveCount(0)

        // The app's page: the same tiles and tabs as a machine's, no Edit, the cover under Actions.
        await cover.getByRole('link', {name: /vaultwarden/}).click()
        await expect(page.getByRole('heading', {name: /vaultwarden on r1/})).toBeVisible()
        await expect(page.getByRole('tab', {name: 'Overview'})).toBeVisible()
        await expect(page.getByRole('tab', {name: 'Document & sync'})).toBeVisible()
        const visitors = page.getByRole('region', {name: 'What visitors see'})
        await expect(visitors).toContainText('a password manager’s login page')
        await expect(visitors).toContainText('http://vaultwarden:8080')
        await expect(page.getByRole('region', {name: 'Host'}).getByRole('link', {name: /^r1/})).toBeVisible()
        await expect(page.getByRole('button', {name: 'Edit'})).toHaveCount(0)
        await page.getByRole('button', {name: 'Actions'}).click()
        await expect(page.getByRole('menuitem', {name: /^Change cover…/})).toBeVisible()
        await expect(page.getByRole('menuitem', {name: /^Uninstall vaultwarden…/})).toBeVisible()
        await page.keyboard.press('Escape')

        await page.goto(`${service.url}/machines/r2`)
        const r2 = page.getByRole('region', {name: 'Cover'})
        await expect(r2.getByText('no cover app', {exact: true})).toBeVisible()
        await r2.getByRole('button', {name: 'Add a cover app…'}).click()
        const add = page.getByRole('dialog', {name: 'Cover of r2'})
        // The one fewest sites serve, picked first: a1 serves uptime-kuma, r1 vaultwarden.
        await expect(add.getByRole('radio')).toHaveCount(5)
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
