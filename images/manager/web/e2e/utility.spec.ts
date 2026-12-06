import {expect, test} from '@playwright/test'

import {cspRefusals, Service, setUp, virtualAuthenticator} from './service'

// The seed's acme-dns, ns (seeded.py utility): its facts read, and the manager finding its API and zone answering.
test('acme-dns is a machine of its own: its tab, its page and what the manager finds of it', async ({page}) => {
    const service = new Service(true, 'utility')
    const refused = cspRefusals(page)
    try {
        await service.start()
        await virtualAuthenticator(page)
        await setUp(page, service)

        await page.goto(`${service.url}/machines?kind=utility`)
        const row = page.getByRole('row', {name: /^ns /})
        await expect(row.getByText('auth.example.org')).toBeVisible()
        await expect(page.getByRole('row', {name: /^a1 /})).toHaveCount(0)

        await row.getByRole('link', {name: 'ns'}).click()
        await expect(page.getByRole('heading', {name: /^ns/})).toContainText('Utility · acme-dns')
        const answers = page.getByRole('region', {name: 'acme-dns'})
        await expect(answers.getByText('https://auth.example.org')).toBeVisible()
        await expect(answers.getByText('answers')).toHaveCount(2)
        await expect(page.getByRole('region', {name: 'Zone'}).getByText('waits for its document')).toBeVisible()
        await expect(page.getByRole('tab', {name: 'History'})).toHaveCount(0)
        await expect(page.getByRole('tab', {name: 'Paths'})).toHaveCount(0)
        expect(refused).toEqual([])
    } finally {
        await service.dispose()
    }
})
