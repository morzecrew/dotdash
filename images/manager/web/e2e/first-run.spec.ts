import {readdirSync} from 'node:fs'
import {join} from 'node:path'

import {expect, test} from '@playwright/test'

import {cspRefusals, PASSPHRASE, Service, setUp, virtualAuthenticator} from './service'

test('first run: the bucket, the authority, the kit and a takeover ticket; then a restore from its snapshot', async ({
    page,
    request,
}) => {
    const service = new Service()
    const restored = new Service()
    const refused = cspRefusals(page)
    try {
        await service.start()
        await virtualAuthenticator(page)
        await setUp(page, service)
        await expect(page.getByRole('heading', {name: 'Set up the network'})).toBeVisible()

        // The bucket: a directory, and a credential the manager keeps write-only, set in its own dialog with the target.
        await page.getByLabel('Target', {exact: true}).fill(`file://${service.data}/bucket`)
        const credential = page.locator('.k-secret', {hasText: 'The manager’s credential document'})
        await expect(credential.getByText('Not set', {exact: true})).toBeVisible()
        await credential.getByRole('button', {name: 'Set…'}).click()
        const setCredential = page.getByRole('dialog', {name: 'Set the manager’s credential document'})
        await setCredential.getByLabel('The manager’s credential document').fill('secret: smoke')
        await setCredential.getByRole('button', {name: 'Save', exact: true}).click()
        await expect(setCredential).toBeHidden()
        await expect(credential.getByRole('button', {name: 'Change…'})).toBeVisible()
        await expect(credential.getByText('Not set', {exact: true})).toHaveCount(0)
        await page.getByRole('button', {name: 'Test'}).click()
        await expect(page.getByText(`file://${service.data}/bucket answers to the manager's credential`)).toBeVisible()

        // The authority, made here: its public halves show, its secrets never do.
        await page.getByRole('button', {name: 'Make them here'}).click()
        await expect(page.getByTestId('authority-public')).toHaveText(/^RW/)
        const publicKey = await page.getByTestId('authority-public').textContent()

        await page.getByRole('button', {name: 'Generate an identity and a kit'}).click()
        const save = page.getByRole('dialog', {name: 'Save this identity now'})
        await save.getByLabel('I have saved the identity somewhere offline').check()
        await save.getByRole('button', {name: 'Done'}).click()
        await expect(save).toBeHidden()

        // Take over a server set up by hand: its ticket's one-liner, counting down, with the warning it carries.
        await page.getByRole('button', {name: 'Take over', exact: true}).click()
        const ask = page.getByRole('dialog', {name: 'Take over'})
        await ask.getByLabel('Name').fill('a1')
        await ask.getByRole('button', {name: 'Make the ticket'}).click()
        const ticket = page.getByRole('dialog', {name: 'Take over: a1'})
        const command = (await ticket.getByTestId('ticket-command').textContent()) ?? ''
        expect(command).toMatch(
            new RegExp(`^curl -fsS (${service.url}/api/t/[\\w-]{22})/script \\| ssh root@a1 sh \\| curl .* \\1$`),
        )
        await expect(ticket.getByText(/^Expires in (10:00|9:\d\d)$/)).toBeVisible()
        await expect(ticket.getByText('a1 has no credential of its own')).toBeVisible()
        await expect(ticket.getByText('Waiting for you to run it')).toBeVisible()
        // The one-liner's first half: curl fetches the script, once, with no session and no Origin.
        const script = await request.get(`${command.split(' ')[2]}`)
        expect(script.status()).toBe(200)
        expect((await request.get(`${command.split(' ')[2]}`)).status()).toBe(404)
        await page.keyboard.press('Escape')
        await expect(ticket).toBeHidden()

        // A mirror, which the snapshots go to as well.
        await page.goto(`${service.url}/settings/backups`)
        await page.getByRole('button', {name: 'Set up…'}).click()
        const mirror = page.getByRole('dialog', {name: 'Mirror'})
        await mirror.getByLabel('Target', {exact: true}).fill(`file://${service.data}/mirror`)
        await mirror.getByRole('button', {name: 'Save', exact: true}).click()
        await expect(page.getByText('Mirror saved').first()).toBeVisible()
        await expect(mirror).toBeHidden()
        await page.getByRole('button', {name: 'Test'}).click()
        await expect(page.getByText(`file://${service.data}/mirror answers to the manager's credential`)).toBeVisible()

        // A snapshot of all that, restored into a new manager on its setup screen.
        await page.getByRole('button', {name: 'Take a snapshot'}).click()
        await expect(page.getByText('Snapshot taken').first()).toBeVisible()
        await expect(
            page.getByRole('listitem', {name: 'Mirror'}).getByTitle(/^kept snapshot-\S+ in the mirror$/),
        ).toBeVisible()
        const backups = join(service.data, 'backups')
        const snapshot = join(backups, readdirSync(backups).sort().at(-1) ?? '')

        await restored.start()
        await page.goto(restored.url)
        await page.getByRole('group', {name: 'Set up the manager'}).getByRole('button', {name: 'Restore'}).click()
        await page.getByLabel('Setup code').fill(restored.code ?? '')
        await page.getByLabel('File').setInputFiles(snapshot)
        await page.getByLabel('Its passphrase, as it was when the snapshot was taken', {exact: true}).fill(PASSPHRASE)
        await page.locator('form').getByRole('button', {name: 'Restore', exact: true}).click()
        await expect(page).toHaveURL(/\/overview$/)
        await expect(page.getByTestId('authority-public')).toHaveText(publicKey ?? '')
        expect(refused).toEqual([])
    } finally {
        await service.dispose()
        await restored.dispose()
    }
})
