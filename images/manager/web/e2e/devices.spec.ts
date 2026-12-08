import {expect, test} from '@playwright/test'

import {cspRefusals, Service, setUp, virtualAuthenticator} from './service'

test('devices: links, rename, a group edited, a move, a revoke kept and a name taken, each in its dialog', async ({
    page,
}) => {
    const service = new Service(true)
    const refused = cspRefusals(page)
    try {
        await service.start()
        await virtualAuthenticator(page)
        await setUp(page, service)
        await page.getByRole('link', {name: 'Devices'}).click()

        // The table only reads: no boxes and no bar until Select, which shows both; Done, or Esc, leaves and clears.
        const select = page.getByRole('button', {name: 'Select', exact: true})
        const bar = page.getByRole('toolbar', {name: 'The devices selected'})
        await expect(select).toHaveAttribute('aria-pressed', 'false')
        await expect(page.getByRole('checkbox')).toHaveCount(0)
        await expect(bar).toBeHidden()
        await select.click()
        await expect(select).toHaveAttribute('aria-pressed', 'true')
        await expect(page.getByRole('checkbox', {name: 'Select every device shown'})).toBeVisible()
        await expect(bar.getByText('0 selected')).toBeVisible()
        await expect(bar.getByRole('button', {name: 'Revoke…'})).toBeDisabled()
        await page.getByRole('checkbox', {name: 'Select phone in a'}).check()
        await expect(bar.getByText('1 selected')).toBeVisible()
        await bar.getByRole('button', {name: 'Done'}).click()
        await expect(page.getByRole('checkbox')).toHaveCount(0)
        await expect(bar).toBeHidden()
        await expect(select).toBeFocused()
        await select.click()
        await expect(page.getByRole('checkbox', {name: 'Select phone in a'})).not.toBeChecked()
        await page.keyboard.press('Escape')
        await expect(select).toHaveAttribute('aria-pressed', 'false')
        await expect(page.getByRole('checkbox')).toHaveCount(0)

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

        // Links, a modal of its own: the QR code of the link picked, each named by the machine it enters, a copy button each.
        await phone.getByRole('button', {name: 'Actions for phone'}).click()
        await page.getByRole('menuitem', {name: 'Show links…'}).click()
        const links = page.getByRole('dialog', {name: 'Links for phone'})
        await expect(links.getByRole('img', {name: 'QR code of link 1'}).locator('svg')).toBeVisible()
        await expect(links.getByRole('radio', {name: 'a1', exact: true})).toBeChecked()
        await expect(links.getByText('direct', {exact: true})).toBeVisible()
        await expect(links.getByRole('button', {name: 'Copy the link direct to a1'})).toBeVisible()
        await page.keyboard.press('Escape')
        await expect(links).toBeHidden()

        // The row's menu: links, Edit, then what renews or revokes; rename, move and pools live in Edit.
        await phone.getByRole('button', {name: 'Actions for phone'}).click()
        await expect(page.getByRole('menuitem')).toHaveText(['Show links…', 'Edit…', 'Renew link…', 'Revoke…'])

        // Renamed from its Edit, a small dialog: the name is checked as it is typed; Edit comes back under the new
        // name, and the row says what it was.
        await page.getByRole('menuitem', {name: 'Edit…'}).click()
        await page.getByRole('dialog', {name: 'Edit phone'}).getByRole('button', {name: 'Rename…'}).click()
        const rename = page.getByRole('dialog', {name: 'Rename phone'})
        await rename.getByLabel('New name').fill('a1')
        await expect(rename.getByText('a1 is a machine’s name')).toBeVisible()
        await expect(rename.getByRole('button', {name: 'Rename'})).toBeDisabled()
        await rename.getByLabel('New name').fill('mobile')
        await rename.getByRole('button', {name: 'Rename'}).click()
        await expect(page.getByRole('dialog', {name: 'Edit mobile'})).toBeVisible()
        await page.keyboard.press('Escape')
        const mobile = page.getByRole('row', {name: /mobile/})
        await expect(mobile.getByText('was phone')).toBeVisible()
        await expect(mobile.getByText('Renamed')).toBeVisible()

        // Groups read only, a row each: its route on its line, its devices or that no server carries it at its end;
        // direct links only where they differ from the network's.
        await page.getByRole('tab', {name: /^Groups/}).click()
        await page.getByRole('button', {name: 'Add group'}).click()
        await page.getByRole('dialog').getByLabel('Name', {exact: true}).fill('b')
        await page.getByRole('button', {name: 'Add to draft'}).click()
        const groups = page.getByRole('region', {name: 'Groups'})
        const a = groups.getByRole('link', {name: /^a /})
        await expect(a).toContainText('r1, r2 → a1')
        await expect(a).toContainText('1 device')
        await expect(a.getByText(/direct links/)).toBeHidden()
        const b = groups.getByRole('link', {name: /^b /})
        await expect(b.getByText('Added')).toBeVisible()
        await expect(b.getByText('no server carries it yet')).toBeVisible()
        await expect(b.getByText('no server', {exact: true})).toBeVisible()

        // The row opens the group in a modal: Remove waits for its device to go, Edit… sets its direct links and comes
        // back to it saying they changed; closed, its row tags them.
        await a.click()
        const group = page.getByRole('dialog', {name: 'a', exact: true})
        await expect(group.getByText('As the network · on')).toBeVisible()
        await expect(group.getByRole('button', {name: 'Remove group…'})).toBeDisabled()
        await expect(group.getByText('Move or revoke its device first')).toBeVisible()
        await group.getByRole('button', {name: 'Edit…'}).click()
        const edit = page.getByRole('dialog', {name: 'Edit a'})
        await edit.getByRole('radio', {name: 'Off', exact: true}).check()
        await edit.getByRole('button', {name: 'Save to draft'}).click()
        await expect(edit).toBeHidden()
        await expect(group.getByText('Off', {exact: true})).toBeVisible()
        await expect(group.getByText('changed', {exact: true})).toBeVisible()
        await page.keyboard.press('Escape')
        await expect(group).toBeHidden()
        await expect(a.getByText('direct links off')).toBeVisible()

        // A draft group with no devices removes from its modal, asked once more; Cancel goes back to it.
        await page.getByRole('button', {name: 'Add group'}).click()
        await page.getByRole('dialog').getByLabel('Name', {exact: true}).fill('c')
        await page.getByRole('button', {name: 'Add to draft'}).click()
        const c = groups.getByRole('link', {name: /^c /})
        await c.click()
        const cModal = page.getByRole('dialog', {name: 'c', exact: true})
        await cModal.getByRole('button', {name: 'Remove group…'}).click()
        const confirm = page.getByRole('alertdialog', {name: 'Remove c?'})
        await confirm.getByRole('button', {name: 'Cancel'}).click()
        await cModal.getByRole('button', {name: 'Remove group…'}).click()
        await confirm.getByRole('button', {name: 'Remove group'}).click()
        await expect(page.getByText('c removed in the draft', {exact: true})).toBeVisible()
        await expect(c).toBeHidden()
        await expect(page.getByRole('dialog')).toBeHidden()

        // Its devices from its modal: Devices, shown for that group.
        await a.click()
        await group.getByRole('link', {name: '1 device'}).click()
        await expect(page).toHaveURL(/group=a/)
        await expect(page.getByRole('tab', {name: /^Devices/})).toHaveAttribute('aria-selected', 'true')
        await expect(mobile).toBeVisible()

        // Moved from its Edit: Move… opens the move, and Edit comes back after it. The row says where from.
        await page.getByRole('tab', {name: /^Devices/}).click()
        await mobile.getByRole('button', {name: 'Actions for mobile'}).click()
        await page.getByRole('menuitem', {name: 'Edit…'}).click()
        await page.getByRole('dialog', {name: 'Edit mobile'}).getByRole('button', {name: 'Move…'}).click()
        const move = page.getByRole('dialog', {name: 'Move mobile'})
        await expect(move.getByText('Its links change at Publish.')).toBeVisible()
        await move.getByRole('button', {name: 'Move to b'}).click()
        const edited = page.getByRole('dialog', {name: 'Edit mobile'})
        await expect(edited.getByText('Server group · no server yet')).toBeVisible()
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

        // A name taken where it would move: that group is offered off, saying which name it holds there.
        await page.getByRole('button', {name: 'Add device'}).click()
        const add = page.getByRole('dialog', {name: 'Add a device'})
        await add.getByLabel('Name', {exact: true}).fill('phone')
        await add.getByRole('radio', {name: 'b', exact: true}).check()
        await add.getByRole('button', {name: 'Add to draft'}).click()
        await expect(add).toBeHidden()
        await select.click()
        await page.getByRole('checkbox', {name: 'Select phone in a'}).check()
        await bar.getByRole('button', {name: 'Move to group…'}).click()
        const taken = page.getByRole('dialog', {name: 'Move phone'})
        await expect(taken.getByRole('radio', {name: 'b', exact: true})).toBeDisabled()
        await expect(taken.getByText('phone is taken here')).toBeVisible()
        await expect(taken.getByRole('button', {name: /^Move to/})).toBeDisabled()
        expect(refused).toEqual([])
    } finally {
        await service.dispose()
    }
})
