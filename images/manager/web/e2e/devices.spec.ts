import {expect, test} from '@playwright/test'

import {cspRefusals, Service, setUp, virtualAuthenticator} from './service'

test('devices: links, rename, a group edited, a move, and a revoke kept, each in its dialog', async ({page}) => {
    const service = new Service(true)
    const refused = cspRefusals(page)
    try {
        await service.start()
        await virtualAuthenticator(page)
        await setUp(page, service)
        await page.getByRole('link', {name: 'Devices'}).click()

        // Asked to confirm it is you first: one dialog at a time, Links hidden behind the step-up until it closes.
        const phone = page.getByRole('row', {name: /phone/})
        await page.route('**/api/devices/*/links', (route) =>
            route.fulfill({status: 403, headers: {'X-Error-Code': 'manager.step_up'}, json: {detail: 'step up'}}),
        )
        await phone.getByRole('button', {name: 'Actions for phone'}).click()
        await page.getByRole('menuitem', {name: 'Show links…'}).click()
        const stepUp = page.getByRole('dialog', {name: 'Confirm it is you'})
        await expect(stepUp).toBeVisible()
        // By its class, not its role: the step-up already hides it from assistive tech.
        await expect(page.locator('.k-dialog').filter({hasText: 'Links for phone'})).toBeHidden()
        await stepUp.getByRole('button', {name: 'Cancel'}).click()
        await expect(
            page.getByRole('dialog', {name: 'Links for phone'}).getByRole('button', {name: 'Show links'}),
        ).toBeVisible()
        await page.unroute('**/api/devices/*/links')
        await page.keyboard.press('Escape')

        // Links, a modal of its own: the QR code of the host picked, a copy button per host.
        await phone.getByRole('button', {name: 'Actions for phone'}).click()
        await page.getByRole('menuitem', {name: 'Show links…'}).click()
        const links = page.getByRole('dialog', {name: 'Links for phone'})
        await expect(links.getByRole('img', {name: 'QR code of link 1'}).locator('svg')).toBeVisible()
        await expect(links.getByRole('radio', {name: 'a1.example.net'})).toBeChecked()
        await expect(links.getByRole('button', {name: 'Copy the link direct to the server'})).toBeVisible()
        await page.keyboard.press('Escape')
        await expect(links).toBeHidden()

        // Rename, a small dialog: the name is checked as it is typed; renamed, the row says what it was.
        await phone.getByRole('button', {name: 'Actions for phone'}).click()
        await page.getByRole('menuitem', {name: 'Rename…'}).click()
        const rename = page.getByRole('dialog', {name: 'Rename phone'})
        await rename.getByLabel('New name').fill('a1')
        await expect(rename.getByText('a1 is a machine’s name')).toBeVisible()
        await expect(rename.getByRole('button', {name: 'Rename'})).toBeDisabled()
        await rename.getByLabel('New name').fill('mobile')
        await rename.getByRole('button', {name: 'Rename'}).click()
        const mobile = page.getByRole('row', {name: /mobile/})
        await expect(mobile.getByText('was phone')).toBeVisible()
        await expect(mobile.getByText('Renamed')).toBeVisible()

        // Groups read only: a's direct links set from its card's Edit… dialog, the card says it changed.
        await page.getByRole('tab', {name: /^Groups/}).click()
        await page.getByRole('button', {name: 'Add group'}).click()
        await page.getByRole('dialog').getByLabel('Name', {exact: true}).fill('b')
        await page.getByRole('button', {name: 'Add to draft'}).click()
        const a = page.getByRole('region', {name: 'a', exact: true})
        await expect(a.getByText('As the network · on')).toBeVisible()
        await a.getByRole('button', {name: 'More for a'}).click()
        await page.getByRole('menuitem', {name: 'Edit…'}).click()
        const edit = page.getByRole('dialog', {name: 'Edit a'})
        await edit.getByRole('radio', {name: 'Off', exact: true}).check()
        await edit.getByRole('button', {name: 'Save to draft'}).click()
        await expect(edit).toBeHidden()
        await expect(a.getByText('Off', {exact: true})).toBeVisible()
        await expect(a.getByText('changed', {exact: true})).toBeVisible()

        // Moved from its Settings: Move… opens the move, and Settings comes back after it. The row says where from.
        await page.getByRole('tab', {name: /^Devices/}).click()
        await mobile.getByRole('button', {name: 'Actions for mobile'}).click()
        await page.getByRole('menuitem', {name: 'Settings…'}).click()
        await page.getByRole('dialog', {name: 'Settings · mobile'}).getByRole('button', {name: 'Move…'}).click()
        const move = page.getByRole('dialog', {name: 'Move mobile'})
        await expect(move.getByText('Its links change at Publish.')).toBeVisible()
        await move.getByRole('button', {name: 'Move to b'}).click()
        const settings = page.getByRole('dialog', {name: 'Settings · mobile'})
        await expect(settings.getByText('Server group · no server yet')).toBeVisible()
        await page.keyboard.press('Escape')
        await expect(mobile.getByText('Moving from a')).toBeVisible()
        await expect(mobile.getByText('New links at Publish')).toBeVisible()

        // Groups as a dropdown, every one chosen at first: b unticked hides its row, in the URL; a, the last, stays.
        await page.getByRole('button', {name: 'Server group: All groups'}).click()
        await page.getByRole('menuitemcheckbox', {name: /^b/}).click()
        await expect(page.getByRole('menuitemcheckbox', {name: /^a/})).toBeDisabled()
        await page.keyboard.press('Escape')
        await expect(page.getByRole('menu')).toBeHidden()
        await expect(page).toHaveURL(/group=a/)
        await expect(mobile).toBeHidden()
        await page.getByRole('button', {name: 'Server group: a'}).click()
        await page.getByRole('menuitemcheckbox', {name: /^All groups/}).click()
        await page.keyboard.press('Escape')
        await expect(mobile).toBeVisible()

        // Revoked, it leaves at Publish: Keep takes the revoke back, the device as live has it.
        await mobile.getByRole('button', {name: 'Actions for mobile'}).click()
        await page.getByRole('menuitem', {name: 'Revoke…'}).click()
        await page.getByRole('alertdialog').getByRole('button', {name: 'Revoke'}).click()
        await expect(page.getByText('Leaving at Publish · 1')).toBeVisible()
        await page.getByRole('button', {name: 'Keep phone'}).click()
        await expect(page.getByText('Leaving at Publish')).toBeHidden()
        await expect(page.getByRole('row', {name: /phone/}).getByText('Live')).toBeVisible()

        // Kept elsewhere meanwhile: Keep says why it did nothing, and the list shows the device as it is now.
        await page.getByRole('row', {name: /phone/}).getByRole('button', {name: 'Actions for phone'}).click()
        await page.getByRole('menuitem', {name: 'Revoke…'}).click()
        await page.getByRole('alertdialog').getByRole('button', {name: 'Revoke'}).click()
        await expect(page.getByText('Leaving at Publish · 1')).toBeVisible()
        expect(
            await page.evaluate(async () => (await fetch('/api/devices/phone%40a/keep', {method: 'POST'})).status),
        ).toBe(200)
        await page.getByRole('button', {name: 'Keep phone'}).click()
        await expect(page.getByText('It isn’t being revoked any more').first()).toBeVisible()
        await expect(page.getByText('Leaving at Publish')).toBeHidden()
        expect(refused).toEqual([])
    } finally {
        await service.dispose()
    }
})
