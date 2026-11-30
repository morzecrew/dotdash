import {expect, test, type Page} from '@playwright/test'

import {Service} from './service'

const PASSPHRASE = 'orbit candle maple tunnel'

/** Chromium's virtual authenticator, over CDP: a platform passkey with user verification, always present. */
async function virtualAuthenticator(page: Page) {
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('WebAuthn.enable')
    await cdp.send('WebAuthn.addVirtualAuthenticator', {
        options: {
            protocol: 'ctap2',
            transport: 'internal',
            hasResidentKey: true,
            hasUserVerification: true,
            isUserVerified: true,
            automaticPresenceSimulation: true,
        },
    })
}

test('set up, enrol a passkey, lock, unlock and sign in with it', async ({page}) => {
    const service = new Service()
    // The UI under the service's own CSP: anything it refuses shows here.
    const refused: string[] = []
    page.on('console', (message) => {
        if (message.text().includes('Content Security Policy')) refused.push(message.text())
    })
    try {
        await service.start()
        await virtualAuthenticator(page)

        await page.goto(service.url)
        await expect(page).toHaveURL(/\/setup$/)
        await page.getByLabel('Setup code').fill(service.code ?? '')
        await page.getByLabel('Passphrase', {exact: true}).fill(PASSPHRASE)
        await page.getByLabel('Passphrase again').fill(PASSPHRASE)
        await expect(page.getByText('Strong')).toBeVisible()
        await page.getByRole('button', {name: 'Seal and continue'}).click()

        await expect(page.getByText('Enrol a login factor')).toBeVisible()
        await page.getByLabel('Name').fill('Smoke key')
        await page.getByRole('button', {name: 'Create passkey'}).click()

        await expect(page).toHaveURL(/\/machines$/)
        await expect(page.getByRole('heading', {name: 'Machines'})).toBeVisible()
        await expect(page.getByText('No machines yet')).toBeVisible()
        await page.getByRole('link', {name: 'Settings'}).click()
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

        await expect(page).toHaveURL(/\/machines$/)
        await expect(page.getByText('No machines yet')).toBeVisible()
        await page.getByRole('link', {name: 'Topology'}).click()
        await expect(page.getByText('Nothing to draw yet')).toBeVisible()
        await page.reload()
        await expect(page.getByText('Nothing to draw yet')).toBeVisible()
        expect(refused).toEqual([])
    } finally {
        await service.dispose()
    }
})
