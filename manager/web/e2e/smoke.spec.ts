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

        await page.getByRole('button', {name: 'Lock'}).click()
        await expect(page.getByRole('heading', {name: 'Locked'})).toBeVisible()
        // No supervisor here: the test starts it again, as Compose or morzer would.
        await service.exited()
        await service.start()

        await expect(page).toHaveURL(/\/unlock$/, {timeout: 15_000})
        await page.getByLabel('Passphrase', {exact: true}).fill(PASSPHRASE)
        await page.getByRole('button', {name: 'Unlock'}).click()
        await expect(page).toHaveURL(/\/sign-in$/)
        await page.getByRole('button', {name: 'Sign in with a passkey'}).click()
        await expect(page).toHaveURL(/\/start$/)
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

        await page.getByRole('link', {name: 'Network', exact: true}).click()
        await page.getByLabel('Subscription URLs').click()
        await page.getByRole('button', {name: 'Save'}).click()
        await expect(page.getByText('Saved', {exact: true})).toBeVisible()

        // A group and a device, to the draft; their links wait for Publish.
        await page.getByRole('link', {name: 'Devices'}).click()
        await page.getByRole('button', {name: 'Add group'}).first().click()
        await page.getByLabel('Group name').fill('a')
        await page.getByRole('button', {name: 'Add', exact: true}).click()
        await page.getByRole('button', {name: 'Add device'}).click()
        await page.getByLabel('Name', {exact: true}).fill('phone')
        await page.getByRole('button', {name: 'Add', exact: true}).click()
        const phone = page.getByRole('row', {name: /phone/})
        await expect(phone.getByText('Added')).toBeVisible()
        await phone.getByRole('button', {name: 'Links'}).click()
        // A toast, which Radix also reads out in a hidden live region: two matches, one seen.
        await expect(page.getByText('phone is not live yet').first()).toBeVisible()

        // No machines and no authority before phase 4: Apply shows the draft and why Publish waits.
        await page.getByRole('link', {name: 'Apply'}).click()
        await expect(page.getByText('The draft differs from live')).toBeVisible()
        await expect(page.getByText('no bucket and authority yet')).toBeVisible()
        await expect(page.getByRole('button', {name: 'Publish'})).toBeDisabled()
        expect(refused).toEqual([])
    } finally {
        await service.dispose()
    }
})
