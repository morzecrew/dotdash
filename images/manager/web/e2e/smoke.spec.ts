import {expect, test} from '@playwright/test'

import {cspRefusals, PASSPHRASE, Service, setUp, virtualAuthenticator} from './service'

test('set up, enrol a passkey, lock, unlock, sign in, then edit the draft', async ({page}) => {
    const service = new Service()
    const refused = cspRefusals(page)
    try {
        await service.start()
        await virtualAuthenticator(page)
        await setUp(page, service)
        await page.getByRole('link', {name: 'Machines', exact: true}).click()
        await expect(page.getByRole('heading', {name: 'Machines'})).toBeVisible()
        await expect(page.getByText('No machines yet')).toBeVisible()
        await page.getByRole('link', {name: 'Settings'}).click()
        await page.getByRole('link', {name: 'Login'}).click()
        await expect(page.getByText('Smoke key')).toBeVisible()

        await page.getByRole('button', {name: 'Lock the manager'}).click()
        await page.getByRole('alertdialog').getByRole('button', {name: 'Lock'}).click()
        await expect(page.getByRole('heading', {name: 'Locked'})).toBeVisible()
        // No supervisor here: the test starts it again, as Compose or morzer would.
        await service.exited()
        await service.start()

        await expect(page).toHaveURL(/\/unlock$/, {timeout: 15_000})
        await page.getByLabel('Passphrase', {exact: true}).fill(PASSPHRASE)
        await page.getByRole('button', {name: 'Unlock'}).click()
        await expect(page).toHaveURL(/\/sign-in$/)
        await page.getByRole('button', {name: 'Sign in with a passkey'}).click()
        await expect(page).toHaveURL(/\/overview$/)
        await page.getByRole('link', {name: 'Topology'}).click()
        await expect(page.getByText('Nothing to draw yet')).toBeVisible()
        await page.reload()
        await expect(page.getByText('Nothing to draw yet')).toBeVisible()

        // The recovery kit, to a new identity shown once: the dialog stays until it is saved.
        await page.goto(`${service.url}/settings/backups`)
        await expect(page.getByText('Publish waits for a recovery kit')).toBeVisible()
        await page.getByRole('button', {name: 'Generate an identity and a kit'}).click()
        const save = page.getByRole('dialog', {name: 'Save this identity now'})
        await expect(save.getByTestId('identity')).toHaveText(/^AGE-SECRET-KEY-1/)
        await page.keyboard.press('Escape')
        await expect(save).toBeVisible()
        await expect(save.getByRole('button', {name: 'Done'})).toBeDisabled()
        await save.getByLabel('I have saved the identity somewhere offline').check()
        await save.getByRole('button', {name: 'Done'}).click()
        await expect(save).toBeHidden()
        await expect(page.getByText(/^age1/)).toBeVisible()

        // Telegram alerts: the token is write-only, and dropping it turns them off. No Test: it would reach Telegram.
        await page.getByRole('link', {name: 'Alerts', exact: true}).click()
        await page.getByLabel('Bot token').fill(`123456:${'A'.repeat(35)}`)
        await page.getByLabel('Chat', {exact: true}).fill('-100123')
        await page.getByRole('button', {name: 'Save'}).click()
        await expect(page.getByText('Alerts on', {exact: true}).first()).toBeVisible()
        await page.reload()
        await expect(page.getByLabel('Bot token')).toHaveValue('')
        await expect(page.getByText('Kept. Paste a new one to replace it.')).toBeVisible()
        await expect(page.getByLabel('Chat', {exact: true})).toHaveValue('-100123')
        await page.getByRole('button', {name: 'Drop the token: no alerts'}).click()
        await expect(page.getByRole('button', {name: 'Test'})).toBeDisabled()

        // A network setting: the bar counts the change, and Save sends it to the draft.
        await page.getByRole('link', {name: 'General', exact: true}).click()
        await page.getByLabel('Subscription URLs', {exact: true}).click()
        await page.getByLabel('Subscription refresh', {exact: true}).fill('12')
        const bar = page.getByRole('region', {name: '2 changes'})
        await expect(bar.getByText('goes to the draft, out with the next Publish')).toBeVisible()
        await bar.getByRole('button', {name: 'Save', exact: true}).click()
        await expect(page.getByText('Saved', {exact: true})).toBeVisible()
        await expect(bar).toBeHidden()
        await page.reload()
        await expect(page.getByLabel('Subscription refresh', {exact: true})).toHaveValue('12')

        // A group and a device, to the draft; their links wait for Publish.
        await page.getByRole('link', {name: 'Devices'}).click()
        await page.getByRole('button', {name: 'Add group'}).first().click()
        await page.getByRole('dialog').getByLabel('Name', {exact: true}).fill('a')
        await page.getByRole('button', {name: 'Add to draft'}).click()
        await page.getByRole('button', {name: 'Add device'}).click()
        await page.getByLabel('Name', {exact: true}).fill('phone')
        await page.getByRole('button', {name: 'Add to draft'}).click()
        const phone = page.getByRole('row', {name: /phone/})
        await expect(phone.getByText('Added')).toBeVisible()
        await phone.getByRole('button', {name: 'Actions for phone'}).click()
        await page.getByRole('menuitem', {name: 'Links…'}).click()
        await expect(
            page.getByRole('dialog', {name: 'Links for phone'}).getByText('phone@a is not live yet'),
        ).toBeVisible()
        await page.keyboard.press('Escape')

        // A second group, under Groups, and phone moved there from the selection's bar, which says what moving changes.
        await page.getByRole('tab', {name: /^Groups/}).click()
        await expect(page).toHaveURL(/tab=groups/)
        await page.getByRole('button', {name: 'Add group'}).click()
        await page.getByRole('dialog').getByLabel('Name', {exact: true}).fill('b')
        await page.getByRole('button', {name: 'Add to draft'}).click()
        await expect(page.getByRole('region', {name: 'b', exact: true})).toBeVisible()
        await page.goBack()
        await page.getByRole('checkbox', {name: 'Select phone'}).check()
        await page
            .getByRole('toolbar', {name: 'The devices selected'})
            .getByRole('button', {name: 'Move to group…'})
            .click()
        const move = page.getByRole('dialog', {name: 'Move phone'})
        await expect(move.getByText(/gets b’s links and a new subscription URL/)).toBeVisible()
        await move.getByRole('radio', {name: 'b', exact: true}).check()
        await move.getByRole('button', {name: 'Move to b'}).click()
        await expect(phone.getByRole('cell', {name: 'b', exact: true})).toBeVisible()
        await expect(page.getByRole('toolbar')).toBeHidden()

        // A pool, its members picked, never typed.
        await page.getByRole('tab', {name: /^Pools/}).click()
        await page.getByRole('button', {name: 'New pool'}).click()
        const editor = page.getByRole('dialog', {name: 'New pool'})
        await editor.getByLabel('Name', {exact: true}).fill('family')
        await editor.getByRole('checkbox', {name: 'phone'}).check()
        await editor.getByRole('button', {name: 'Save'}).click()
        await expect(editor).toBeHidden()
        await expect(page.getByRole('region', {name: 'family'}).getByText('1 device')).toBeVisible()
        await page.getByRole('tab', {name: /^Devices/}).click()
        await expect(phone.getByText('family')).toBeVisible()

        // Another phone, in a: a device's name is free in its group alone.
        await page.getByRole('button', {name: 'Add device'}).click()
        await page.getByLabel('Name', {exact: true}).fill('phone')
        await page.getByRole('button', {name: 'Add to draft'}).click()
        const phoneInA = page
            .getByRole('row', {name: /phone/})
            .filter({has: page.getByRole('cell', {name: 'a', exact: true})})
        await expect(phoneInA).toBeVisible()

        // Renamed in its dialog: the name is checked as it is typed, and Enter saves it.
        await phoneInA.getByRole('button', {name: 'Actions for phone'}).click()
        await page.getByRole('menuitem', {name: 'Rename'}).click()
        const rename = page.getByRole('dialog', {name: 'Rename phone'})
        const newName = rename.getByLabel('New name')
        await newName.fill('relay-tab')
        await expect(rename.getByText('relay- and canary- are kept for machines')).toBeVisible()
        await expect(rename.getByRole('button', {name: 'Rename'})).toBeDisabled()
        await newName.fill('tablet')
        await expect(page.getByText('Free in a · another group may use the same name')).toBeVisible()
        await newName.press('Enter')
        await expect(page.getByRole('row', {name: /tablet/}).getByRole('cell', {name: 'a', exact: true})).toBeVisible()
        await expect(page.getByRole('row', {name: /phone/})).toHaveCount(1)

        // No machines and no authority before phase 4: Apply shows the draft and why Publish waits.
        await page.getByRole('link', {name: 'Apply'}).click()
        await expect(page.getByText('The draft differs from live')).toBeVisible()
        const before = page.getByRole('region', {name: 'Before Publish'})
        await expect(before.getByText('No bucket and authority yet')).toBeVisible()
        await expect(page.getByRole('button', {name: 'Publish'})).toBeDisabled()
        expect(refused).toEqual([])
    } finally {
        await service.dispose()
    }
})
