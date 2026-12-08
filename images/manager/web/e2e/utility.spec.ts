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
        await expect(row.getByText('Acme', {exact: true})).toBeVisible()
        await expect(page.getByRole('columnheader', {name: /Through/})).toHaveCount(0)
        await expect(page.getByRole('row', {name: /^a1 /})).toHaveCount(0)

        await row.getByRole('link', {name: 'ns'}).click()
        await expect(page.getByRole('heading', {name: /^ns/})).toContainText('Acme')
        const answers = page.getByRole('region', {name: 'acme-dns'})
        await expect(answers.getByText('https://auth.example.org')).toBeVisible()
        await expect(answers.getByText('answers')).toHaveCount(2)
        await expect(page.getByRole('region', {name: 'Zone'}).getByText('held')).toBeVisible()
        await expect(page.getByRole('tab', {name: 'History'})).toHaveCount(0)
        await expect(page.getByRole('tab', {name: 'Paths'})).toHaveCount(0)
        expect(refused).toEqual([])
    } finally {
        await service.dispose()
    }
})

// a1's parent has its registration and its CNAME; r1's none, which Register makes and whose CNAME it then shows.
test('each parent shows its machines and registration, and Register makes one and shows its CNAME', async ({page}) => {
    const service = new Service(true, 'utility')
    const refused = cspRefusals(page)
    try {
        await service.start()
        await virtualAuthenticator(page)
        await setUp(page, service)

        await page.goto(`${service.url}/machines/ns`)
        const parents = page.getByRole('region', {name: 'Parents'})
        await expect(parents.getByText('example.net', {exact: true})).toBeVisible()
        await expect(parents.getByText(/its machines get it, since/)).toBeVisible()
        await expect(parents.getByText('r1', {exact: true})).toBeVisible()
        await expect(parents.getByText('no registration')).toBeVisible()

        // A paste that is no registration says why.
        await parents.getByRole('button', {name: 'Paste…'}).click()
        const pasted = page.getByRole('dialog')
        await pasted.getByLabel('Registration').fill('_acme-challenge.edge.example.org. CNAME x.auth.example.org.')
        await pasted.getByRole('button', {name: 'Save'}).click()
        await expect(pasted.getByText(/paste the JSON line/)).toBeVisible()
        await pasted.getByRole('button', {name: 'Cancel'}).click()

        await parents.getByRole('button', {name: 'Register', exact: true}).click()
        const cname = page.getByRole('dialog', {name: 'edge.example.org’s CNAME'})
        await expect(cname.getByText('_acme-challenge.edge.example.org')).toBeVisible()
        await expect(cname.getByText('d41c9e07-2b5a-4f3e-8c17-6a9b0e2d5f84.auth.example.org')).toBeVisible()
        await cname.getByRole('button', {name: 'Close'}).first().click()
        await expect(parents.getByText('its CNAME to add')).toBeVisible()

        // Installing r3, its domain looked up once left: what it resolves to, and its parent's CNAME.
        await page.goto(`${service.url}/machines/r3`)
        await page.getByRole('button', {name: 'Install…'}).click()
        const install = page.getByRole('dialog', {name: 'Install r3'})
        await install.getByLabel('Domain').fill('r3.example.net')
        await install.getByLabel('Domain').blur()
        await expect(install.getByText('r3.example.net resolves to 192.0.2.10.')).toBeVisible()
        await expect(
            install.getByText('_acme-challenge.example.net points at its acme-dns registration.'),
        ).toBeVisible()
        await install.getByLabel('Domain').fill('r3.new.example.org')
        await install.getByLabel('Domain').blur()
        await expect(install.getByText(/r3\.new\.example\.org doesn’t resolve yet: no such name/)).toBeVisible()
        expect(refused).toEqual([])
    } finally {
        await service.dispose()
    }
})
