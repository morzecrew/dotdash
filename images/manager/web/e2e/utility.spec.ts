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

// ns set up by hand, taken over from Machines: its kind's line, a ticket whose script reads its register_token, and
// the dialog done once the output it posts is in; r3, added and not installed, offers Take over beside Install.
test('acme-dns set up by hand is taken over: its ticket reads it and joins it as it is', async ({page, request}) => {
    const service = new Service(true, 'utility')
    const refused = cspRefusals(page)
    try {
        await service.start()
        await virtualAuthenticator(page)
        await setUp(page, service)

        await page.goto(`${service.url}/machines`)
        await page.getByRole('button', {name: 'Take over', exact: true}).click()
        const ask = page.getByRole('dialog', {name: 'Take over'})
        await ask.getByLabel('Name').fill('ns')
        await ask.getByLabel('Kind').selectOption('utility')
        await expect(ask.getByText(/^acme-dns keeps its register token\./)).toBeVisible()
        await ask.getByRole('button', {name: 'Make the ticket'}).click()
        const ticket = page.getByRole('dialog', {name: 'Take over: ns'})
        const command = (await ticket.getByTestId('ticket-command').textContent()) ?? ''
        const script = command.split(' ')[2] ?? ''
        const read = await (await request.get(script)).text()
        expect(read).toContain('# dotdash-manager takeover ns')
        expect(read).toContain('/run/dotdash-acme-dns/secrets/$n')
        // ns is joined, its facts in, already: the dialog waits for this run's output all the same.
        await expect(ticket.getByText('Waiting for its output')).toBeVisible()
        await expect(ticket.getByRole('link', {name: 'See its diff in Apply'})).toHaveCount(0)
        const token = btoa('h'.repeat(40))
        const posted = await request.post(script.replace(/\/script$/, ''), {
            data: `dotdash-read utility\nsecret register_token ${token}\ndotdash-read-end\ndotdash-joined ns inst_NS RWn\n`,
        })
        expect(await posted.text()).toMatch(/^ns: taken over as inst_NS, a utility kept as it is\n/)
        await expect(ticket.getByText('Joined, its facts in')).toBeVisible()
        await expect(ticket.getByRole('link', {name: 'See its diff in Apply'})).toBeVisible()
        await ticket.getByRole('button', {name: 'Close'}).first().click()

        // One added to the draft and not installed: Take over, in place of Install, from its page.
        await page.goto(`${service.url}/machines/r3`)
        await page.getByRole('button', {name: 'Actions'}).click()
        await expect(page.getByRole('menuitem', {name: /^Install…/})).toBeVisible()
        await page.getByRole('menuitem', {name: /^Take over…/}).click()
        const confirm = page.getByRole('alertdialog', {name: 'Take over r3?'})
        await expect(confirm.getByText(/in place of Install: the script reads it as it is/)).toBeVisible()
        await confirm.getByRole('button', {name: 'Make the ticket'}).click()
        await expect(page.getByRole('dialog', {name: 'Take over: r3'})).toBeVisible()
        expect(refused).toEqual([])
    } finally {
        await service.dispose()
    }
})

// A server installed from the manager: its upstreams row by row, read back as lines, its certificate over acme-dns
// with its parent's registration (example.net's, verified) and the profiles its lines need, all in its script.
test('a server is installed with its upstreams as rows, and its certificate over acme-dns', async ({page, request}) => {
    const service = new Service(true, 'utility')
    const refused = cspRefusals(page)
    try {
        await service.start()
        await virtualAuthenticator(page)
        await setUp(page, service)
        const added = await page.request.post(`${service.url}/api/machines`, {
            data: {name: 'a2', settings: {kind: 'server', group: 'a'}},
            headers: {Origin: service.url},
        })
        expect(added.ok()).toBe(true)

        await page.goto(`${service.url}/machines/a2`)
        await page.getByRole('button', {name: 'Install…'}).click()
        const install = page.getByRole('dialog', {name: 'Install a2'})
        await install.getByLabel('Domain').fill('a2.example.net')
        await install.getByLabel('Certificate').selectOption('acme-dns')

        await install.getByRole('button', {name: 'Add upstream'}).click()
        await install.getByLabel('Name').fill('isp-a')
        await install.getByLabel('Address').fill('203.0.113.7:1080')
        await install.getByLabel('User').fill('alice')
        await install.getByLabel('Password').fill('p:a@ss')
        await install.getByLabel('Warm').fill('4')
        await install.getByRole('button', {name: 'Done'}).click()
        await expect(install.getByText('warm 4')).toBeVisible()
        await install.getByRole('button', {name: 'Add upstream'}).click()
        await install.getByLabel('Way out').selectOption('openvpn')
        await install.getByLabel('Name').fill('vpn')
        await install.getByLabel('Config').fill('H4sIAAAA')
        await install.getByLabel('For IPv6 destinations').check()
        await install.getByRole('button', {name: 'Done'}).click()
        await expect(install.getByText('IPv6', {exact: true})).toBeVisible()

        await install.getByRole('button', {name: 'Lines'}).click()
        const lines = install.getByRole('textbox', {name: 'Upstreams'})
        await expect(lines).toHaveValue(
            'name=isp-a warm=4 | socks5://alice:p:a@ss@203.0.113.7:1080\nname=vpn group=ipv6 | openvpn://H4sIAAAA',
        )
        await lines.fill((await lines.inputValue()) + '\nsocks5:/bob:x@198.51.100.9:1080')
        await install.getByRole('button', {name: 'Rows'}).click()
        await expect(install.getByText(/^Line 3 doesn’t read: it is no way out/)).toBeVisible()
        await lines.fill((await lines.inputValue()).replace('socks5:/bob', 'socks5://bob'))
        await install.getByRole('button', {name: 'Rows'}).click()
        await expect(install.getByRole('button', {name: 'Edit Upstream 3'})).toBeVisible()
        await install.getByRole('button', {name: 'Remove Upstream 3'}).click()

        await install.getByRole('button', {name: 'Make the ticket'}).click()
        const command = (await page.getByTestId('ticket-command').textContent()) ?? ''
        const script = await (await request.get(command.split(' ')[2] ?? '')).text()
        expect(script).toContain(
            '--domain a2.example.net \\\n  --profile warm,openvpn \\\n  --set cert_issuer=acme-dns',
        )
        expect(script).toContain('secret set acme_dns <<')
        expect(script).toContain('name=isp-a warm=4 | socks5://alice:p:a@ss@203.0.113.7:1080\nname=vpn group=ipv6')
        expect(refused).toEqual([])
    } finally {
        await service.dispose()
    }
})
