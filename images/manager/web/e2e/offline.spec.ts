import {expect, test} from '@playwright/test'

import {Service, setUp, virtualAuthenticator} from './service'

test('the browser saying it is offline pauses nothing: the service is the page’s own origin', async ({page}) => {
    const service = new Service(true)
    try {
        await service.start()
        await virtualAuthenticator(page)
        await setUp(page, service)
        await page.getByRole('link', {name: 'Devices'}).click()

        // As after a sleep, a VPN's reconnect or a network change: the service, on localhost or through a tunnel,
        // still answers. Paused until an `online` event, a rename would spin, and the list never refetch, until a reload.
        await page.evaluate(() => window.dispatchEvent(new Event('offline')))
        const phone = page.getByRole('row', {name: /phone/})
        await phone.getByRole('button', {name: 'Actions for phone'}).click()
        await page.getByRole('menuitem', {name: 'Edit…'}).click()
        await page.getByRole('dialog', {name: 'Edit phone'}).getByRole('button', {name: 'Rename…'}).click()
        const rename = page.getByRole('dialog', {name: 'Rename phone'})
        await rename.getByLabel('New name').fill('mobile')
        await rename.getByRole('button', {name: 'Rename'}).click()
        await expect(rename).toBeHidden()
        await expect(page.getByRole('dialog', {name: 'Edit mobile'})).toBeVisible()
        await page.keyboard.press('Escape')
        await expect(page.getByRole('row', {name: /mobile/}).getByText('was phone')).toBeVisible()
    } finally {
        await service.dispose()
    }
})
