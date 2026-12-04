import {expect, test} from '@playwright/test'

import {cspRefusals, Service, setUp, virtualAuthenticator} from './service'

test('add a device, publish the draft, and show its links', async ({page}) => {
    const service = new Service(true)
    const refused = cspRefusals(page)
    try {
        await service.start()
        await virtualAuthenticator(page)
        await setUp(page, service)
        // Topology: selecting a relay opens its inspector over its chain; Escape closes it.
        await page.getByRole('link', {name: 'Topology'}).click()
        await page.getByRole('button', {name: 'Relay r2'}).click()
        const inspector = page.getByRole('complementary', {name: 'r2'})
        await expect(inspector.getByText('Groups it carries')).toBeVisible()
        await page.keyboard.press('Escape')
        await expect(inspector).toBeHidden()
        await page.getByRole('link', {name: 'Machines', exact: true}).click()
        for (const name of ['a1', 'r1', 'r2', 'c1'])
            await expect(page.getByRole('link', {name, exact: true})).toBeVisible()
        // A filter per kind, and one by name.
        await page
            .getByRole('group', {name: 'Kind'})
            .getByRole('button', {name: /Relays/})
            .click()
        await expect(page.getByRole('link', {name: 'r1', exact: true})).toBeVisible()
        await expect(page.getByRole('link', {name: 'a1', exact: true})).toBeHidden()
        await page.getByRole('searchbox', {name: 'Filter by name'}).fill('r2')
        await expect(page.getByRole('link', {name: 'r1', exact: true})).toBeHidden()
        await page.getByRole('link', {name: 'r2', exact: true}).click()
        // Read by default, in tabs; each ticket and the settings behind their own dialogs.
        await expect(page.getByRole('tab', {name: 'Overview'})).toHaveAttribute('aria-selected', 'true')
        await expect(page.getByRole('region', {name: 'Groups it carries'})).toBeVisible()
        await page.getByRole('button', {name: 'Actions'}).click()
        await page.getByRole('menuitem', {name: /^Take over again…/}).click()
        await expect(page.getByRole('alertdialog', {name: 'Take over r2 again?'})).toBeVisible()
        await page.keyboard.press('Escape')
        await page.getByRole('button', {name: 'Actions'}).click()
        await page.getByRole('menuitem', {name: 'Edit settings…'}).click()
        const settings = page.getByRole('dialog', {name: 'Settings · r2'})
        await expect(settings.getByText('Groups it carries')).toBeVisible()
        await settings.getByRole('tab', {name: 'Links'}).click()
        await expect(settings.getByLabel('How it reaches the servers')).toBeVisible()
        await page.keyboard.press('Escape')
        // A rename takes effect at once, outside the draft: its toast's Undo names it back.
        await page.getByRole('button', {name: 'Actions'}).click()
        await page.getByRole('menuitem', {name: 'Rename…'}).click()
        const rename = page.getByRole('dialog', {name: 'Rename r2'})
        await expect(rename.getByText('Discard doesn’t undo it')).toBeVisible()
        await rename.getByLabel('Name', {exact: true}).fill('edge')
        await rename.getByRole('button', {name: 'Rename'}).click()
        await expect(page).toHaveURL(/\/machines\/edge$/)
        await page.getByRole('button', {name: 'Undo'}).click()
        await expect(page).toHaveURL(/\/machines\/r2$/)
        await expect(page.getByText('Renamed to r2').first()).toBeVisible()
        // A canary: what it reaches, by target and path, a reading per target, on its Overview alone (no Paths
        // tab), and what it watches ticked.
        await page.getByRole('navigation', {name: 'Sections'}).getByRole('link', {name: 'Machines'}).click()
        await page.getByRole('searchbox', {name: 'Filter by name'}).fill('c1')
        await page.getByRole('link', {name: 'c1', exact: true}).click()
        await expect(
            page.getByRole('region', {name: 'What it reaches'}).getByRole('rowheader', {name: 'r1 · a'}),
        ).toBeVisible()
        await expect(page.getByRole('tab', {name: /^Paths/})).toHaveCount(0)
        await page.getByRole('tab', {name: 'History'}).click()
        await expect(page.getByRole('region', {name: 'Targets'})).toBeVisible()
        await page.getByRole('button', {name: 'Actions'}).click()
        await page.getByRole('menuitem', {name: 'Edit settings…'}).click()
        const watches = page.getByRole('dialog', {name: 'Settings · c1'})
        await expect(watches.getByRole('checkbox', {name: 'r1'})).toBeChecked()
        await expect(watches.getByRole('checkbox', {name: 'a1'})).not.toBeChecked()
        await page.keyboard.press('Escape')

        await page.getByRole('link', {name: 'Devices'}).click()
        await expect(page.getByRole('row', {name: /phone/}).getByText('Live')).toBeVisible()
        await page.getByRole('button', {name: 'Add device'}).click()
        await page.getByLabel('Name', {exact: true}).fill('tablet')
        await page.getByRole('button', {name: 'Add to draft'}).click()
        await expect(page.getByRole('row', {name: /tablet/}).getByText('Added')).toBeVisible()

        await page.getByRole('link', {name: 'Apply'}).click()
        await expect(page.getByText('First document')).toHaveCount(4)
        await page.getByRole('button', {name: 'Expand all'}).click()
        await expect(page.getByRole('region', {name: 'a1'}).getByText('tablet')).toBeVisible()
        await page.getByRole('button', {name: 'Publish'}).click()
        await page.getByRole('alertdialog').getByRole('button', {name: 'Publish'}).click()
        // Each machine picks it up within its sync interval: waiting until its row says it applied it. The rollout
        // comes from the deployment log, so it is there again after a reload.
        const rollout = page.getByRole('region', {name: /^Rolling out revision/})
        await expect(rollout.getByText('0 of 4 applied')).toBeVisible()
        await expect(rollout.getByText(/^waiting · /).first()).toBeVisible()
        await page.reload()
        await expect(rollout.getByText('0 of 4 applied')).toBeVisible()
        await expect(page.getByRole('button', {name: 'Nothing to publish'})).toBeDisabled()

        await page.getByRole('link', {name: 'Devices'}).click()
        const tablet = page.getByRole('row', {name: /tablet/})
        await expect(tablet.getByText('Live')).toBeVisible()
        await tablet.getByRole('button', {name: 'Actions for tablet'}).click()
        await page.getByRole('menuitem', {name: 'Links…'}).click()
        const links = page.getByRole('dialog', {name: 'Links for tablet'})
        await expect(links.getByRole('img', {name: 'QR code of link 1'}).locator('svg')).toBeVisible()
        await expect(links.getByText('a1.example.net')).toBeVisible()
        await page.keyboard.press('Escape')

        // A pool of tablet and r1, by the host r1's facts name: picked from what the manager knows.
        await page.getByRole('tab', {name: /^Pools/}).click()
        await page.getByRole('button', {name: 'New pool'}).click()
        const editor = page.getByRole('dialog', {name: 'New pool'})
        await editor.getByLabel('Name', {exact: true}).fill('family')
        await editor.getByRole('checkbox', {name: 'tablet'}).check()
        await editor.getByRole('checkbox', {name: '203.0.113.1'}).check()
        await editor.getByRole('button', {name: 'Save'}).click()
        await expect(page.getByRole('region', {name: 'family'}).getByText('203.0.113.1')).toBeVisible()
        await page.getByRole('tab', {name: /^Devices/}).click()
        await expect(tablet.getByText('family')).toBeVisible()

        // A live device renamed keeps its id: one row, renamed, saying what it was.
        await tablet.getByRole('button', {name: 'Actions for tablet'}).click()
        await page.getByRole('menuitem', {name: 'Rename'}).click()
        await page.getByRole('dialog', {name: 'Rename tablet'}).getByLabel('New name').fill('pad')
        await page.getByRole('dialog', {name: 'Rename tablet'}).getByLabel('New name').press('Enter')
        const pad = page.getByRole('row', {name: /pad/})
        await expect(pad).toHaveCount(1)
        await expect(pad.getByText('Renamed')).toBeVisible()
        await expect(pad.getByText('was tablet')).toBeVisible()
        await expect(page.getByText('Revoked')).toHaveCount(0)
        expect(refused).toEqual([])
    } finally {
        await service.dispose()
    }
})
