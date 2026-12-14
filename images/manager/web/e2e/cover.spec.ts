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
        await page.goto(`${service.url}/machines?kind=utility`)
        await expect(page.getByRole('row', {name: /^vaultwarden Cover app r1/})).toBeVisible()
        await expect(page.getByRole('group', {name: 'Kind'}).getByRole('button', {name: /^Cover apps/})).toHaveCount(0)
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
        await expect(change.getByRole('radio')).toHaveCount(9)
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
        await expect(add.getByRole('radio')).toHaveCount(8)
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

// Removed from the draft, as its Uninstall ticket's result does: live till Publish, it says so, and nothing acts on it.
test('a cover app the draft removes says so until Publish, and Discard brings it back', async ({page}) => {
    const service = new Service(true, 'cover')
    const refused = cspRefusals(page)
    try {
        await service.start()
        await virtualAuthenticator(page)
        await setUp(page, service)

        await page.goto(`${service.url}/machines/r1`)
        await page
            .getByRole('region', {name: 'Cover'})
            .getByRole('link', {name: /vaultwarden/})
            .click()
        await expect(page.getByRole('heading', {name: /vaultwarden on r1/})).toBeVisible()
        const app = page.url()
        await page.getByRole('button', {name: 'Actions'}).click()
        await page.getByRole('menuitem', {name: /^Remove/}).click()
        await page.getByRole('alertdialog').getByRole('button', {name: 'Remove from the draft'}).click()

        const row = page.getByRole('row', {name: /^vaultwarden /})
        await expect(row).toContainText('Removed in the draft')
        await expect(row).toContainText('Publish takes it off')
        await expect(row).not.toContainText('0.4.0')
        await page.goto(app)
        await expect(page.getByRole('heading', {name: /Removed in the draft/})).toBeVisible()
        await expect(page.getByRole('button', {name: 'Actions'})).toBeDisabled()
        await page.getByRole('button', {name: 'Actions'}).locator('..').hover()
        await expect(page.getByRole('tooltip')).toContainText('Discard brings it back')
        await page.goto(`${service.url}/machines/r1`)
        await expect(page.getByRole('region', {name: 'Cover'}).getByRole('button')).toHaveCount(0)

        await page.goto(`${service.url}/apply`)
        await page.getByRole('button', {name: 'Discard draft'}).click()
        await page.getByRole('alertdialog').getByRole('button', {name: 'Discard draft'}).click()
        await expect(page.locator('.mz-toast').getByText('Draft discarded')).toBeVisible()
        await page.goto(`${service.url}/machines`)
        await expect(row).toBeVisible()
        await expect(row).not.toContainText('Removed in the draft')
        expect(refused).toEqual([])
    } finally {
        await service.dispose()
    }
})

// The seed's dotdash-utils channels offer 0.5.0; r1's vaultwarden runs 0.4.0 under a morzer that takes a release.
test('a newer cover-app release shows on Updates and the Overview, and Update now sends it through the document', async ({
    page,
}) => {
    const service = new Service(true, 'cover')
    const refused = cspRefusals(page)
    try {
        await service.start()
        await virtualAuthenticator(page)
        await setUp(page, service)

        // Settings › Updates: Next says the cover apps install it tonight; Lines, dotdash-utils' release apart.
        await page.goto(`${service.url}/settings/updates`)
        await expect(page.getByRole('region', {name: 'Next'})).toContainText('vaultwarden on r1 installs 0.5.0')
        const lines = page.getByRole('region', {name: 'Lines'})
        await expect(lines.getByText('dotdash-utils 0.5.0')).toBeVisible()
        await expect(lines.getByRole('button', {name: /^Cover apps/})).toContainText('Nightly · 1 on 0.4.0')

        // Update now, on Next's first line: Release lists dotdash-utils' apart; one of theirs leaves dotdash's kinds out.
        await page.getByRole('button', {name: 'Update now…'}).click()
        const dialog = page.getByRole('dialog', {name: 'Update now'})
        await expect(dialog.getByLabel('Release', {exact: true})).toHaveValue('true:0.5.0')
        await dialog.getByLabel('Release', {exact: true}).selectOption('true:0.5.0')
        await expect(dialog.getByRole('radio')).toHaveCount(1)
        await expect(dialog.getByRole('radio', {name: /^Cover apps/})).toBeChecked()
        await expect(dialog.getByText('vaultwarden on r1 · on 0.4.0')).toBeVisible()
        await dialog.getByRole('button', {name: 'Continue'}).click()
        const confirm = page.getByRole('dialog', {name: 'Update 1 cover app to 0.5.0?'})
        await expect(confirm.getByText('vaultwarden on r1', {exact: true})).toBeVisible()
        await expect(confirm.getByText('0.4.0 to 0.5.0', {exact: true})).toBeVisible()
        await expect(confirm.getByRole('button', {name: 'Make ticket'})).toHaveCount(0)
        await expect(confirm.getByText('Can be rolled back.')).toBeVisible()
        await confirm.getByRole('button', {name: 'Add to draft', exact: true}).click()
        await expect(confirm).toBeHidden()
        await expect(page.locator('.mz-toast').getByText('Cover apps update to 0.5.0 after Publish')).toBeVisible()
        // A one-off: the line still reads Nightly, Next says it installs, then the line goes back.
        await expect(page.getByText('Installing 0.5.0, then back to Nightly at the next Publish')).toBeVisible()
        await expect(lines.getByRole('button', {name: /^Cover apps/})).toContainText('Nightly')

        // Publish sends vaultwarden's document naming it.
        await page.goto(`${service.url}/apply`)
        await expect(page.getByText('vaultwarden on r1').first()).toBeVisible()
        await page.getByRole('button', {name: 'Publish'}).click()
        await page.getByRole('alertdialog').getByRole('button', {name: 'Publish'}).click()
        await expect(page.getByRole('alertdialog')).toBeHidden()

        // The Overview's Updates: the same first rows as Next, until it runs there; Update now on their line.
        await page.goto(service.url)
        const updates = page.getByRole('region', {name: 'Updates'})
        await expect(updates.locator('.k-row', {hasText: 'Cover apps'})).toContainText('Installing 0.5.0')
        await updates.getByRole('button', {name: 'Update now…'}).click()
        await expect(dialog.getByLabel('Release', {exact: true})).toHaveValue('true:0.5.0')
        await expect(dialog.getByRole('radio', {name: /^Cover apps/})).toBeChecked()
        expect(refused).toEqual([])
    } finally {
        await service.dispose()
    }
})
