import {expect, test, type Page} from '@playwright/test'

import {cspRefusals, Service, setUp, virtualAuthenticator} from './service'

// The seeded network (seeded.py): group a, server a1, relays r1 and r2, canary c1.
async function seeded(page: Page, run: (service: Service) => Promise<void>) {
    const service = new Service(true)
    const refused = cspRefusals(page)
    try {
        await service.start()
        await virtualAuthenticator(page)
        await setUp(page, service)
        await run(service)
        expect(refused).toEqual([])
    } finally {
        await service.dispose()
    }
}

/** A machine's settings into the draft, as its Settings dialog sends them. */
async function settle(page: Page, service: Service, name: string, settings: Record<string, unknown>) {
    const r = await page.request.patch(`${service.url}/api/machines/${name}`, {
        data: {settings},
        headers: {Origin: service.url},
    })
    expect(r.ok()).toBe(true)
}

async function addLike(page: Page, service: Service, name: string, kind: string) {
    await page.goto(`${service.url}/machines/${name}`)
    await page.getByRole('button', {name: 'Actions'}).click()
    await page.getByRole('menuitem', {name: new RegExp(`^Add a ${kind} like ${name}…`)}).click()
    return page.getByRole('dialog', {name: `Add a ${kind} like ${name}`})
}

test('Add a server like it opens Add machine with its kind, group and release, under the next free name', async ({
    page,
}) => {
    await seeded(page, async (service) => {
        await settle(page, service, 'a1', {
            kind: 'server',
            group: 'a',
            release: '0.27.0',
            provider: 'host-a',
            address_since: '2026-11-01',
        })
        const dialog = await addLike(page, service, 'a1', 'server')
        await expect(dialog).toContainText('From a1: its group and release. Fill in its provider and address date')
        await expect(dialog.getByLabel('Name', {exact: true})).toHaveValue('a2')
        await expect(dialog.getByRole('group', {name: 'Kind'}).getByRole('button', {name: 'Server'})).toHaveAttribute(
            'aria-pressed',
            'true',
        )
        await expect(dialog.getByLabel('Server group')).toHaveValue('a')
        await expect(dialog.getByLabel('Release', {exact: true})).toHaveValue('0.27.0')
        // The operator's record per machine, never copied.
        await expect(dialog.getByRole('textbox', {name: 'Provider'})).toHaveValue('')
        await expect(dialog.getByLabel('Address since')).toHaveValue('')
        await dialog.getByRole('button', {name: 'Add machine'}).click()
        await expect(page.getByText('a2 added to the draft', {exact: true})).toBeVisible()
        await expect(page).toHaveURL(/\/machines\/a2$/)
        const a2 = await (await page.request.get(`${service.url}/api/machines/a2`)).json()
        expect(a2.settings).toEqual({
            kind: 'server',
            group: 'a',
            release: '0.27.0',
            provider: null,
            address_since: null,
        })
    })
})

test('Add a relay like it copies its groups, links, spare, standby and release, never its paths off', async ({
    page,
}) => {
    await seeded(page, async (service) => {
        await settle(page, service, 'r1', {
            kind: 'relay',
            groups: ['a'],
            tunnel_group: ['a'],
            server_link: 'reality',
            spare: true,
            standby: true,
            release: 'hold',
            provider: 'host-r',
            off: ['xhttp'],
            split: true,
        })
        const dialog = await addLike(page, service, 'r1', 'relay')
        await expect(dialog).toContainText(
            'From r1: its groups, tunnel groups, server link, spare and standby, and release. Fill in',
        )
        // r2 is taken.
        await expect(dialog.getByLabel('Name', {exact: true})).toHaveValue('r3')
        await expect(dialog.getByRole('group', {name: 'Kind'}).getByRole('button', {name: 'Relay'})).toHaveAttribute(
            'aria-pressed',
            'true',
        )
        // A name another machine has is said as it is typed, and Add waits for a free one.
        const name = dialog.getByLabel('Name', {exact: true})
        await name.fill('r2')
        await expect(dialog.getByText('r2 is another machine’s name')).toBeVisible()
        await expect(dialog.getByRole('button', {name: 'Add machine'})).toBeDisabled()
        await name.fill('r3')
        for (const ticks of ['Groups it carries', 'Tunnel groups', 'Standby'])
            await expect(dialog.getByRole('group', {name: ticks}).getByRole('checkbox', {name: 'a'})).toBeChecked()
        await expect(dialog.getByRole('switch', {name: 'Spare'})).toBeChecked()
        await expect(dialog.getByLabel('How it reaches the servers')).toHaveValue('reality')
        await expect(dialog.getByLabel('Release', {exact: true})).toHaveValue('hold')
        await expect(dialog.getByRole('switch', {name: 'Hello split'})).not.toBeChecked()
        // Every path ticked: none left out of devices' links.
        for (const path of ['reality', 'xhttp', 'mkcp', 'hy2'])
            await expect(
                dialog.getByRole('group', {name: 'Paths devices get'}).getByRole('checkbox', {name: path}),
            ).toBeChecked()
        await expect(dialog.getByRole('textbox', {name: 'Provider'})).toHaveValue('')
        await dialog.getByRole('button', {name: 'Add machine'}).click()
        await expect(page.getByText('r3 added to the draft', {exact: true})).toBeVisible()
        await expect(page).toHaveURL(/\/machines\/r3$/)
        const r3 = await (await page.request.get(`${service.url}/api/machines/r3`)).json()
        expect(r3.settings).toMatchObject({
            groups: ['a'],
            tunnel_group: ['a'],
            server_link: 'reality',
            spare: true,
            standby: true,
            release: 'hold',
            provider: null,
            off: [],
            split: false,
        })
    })
})

test('Add machine’s Take over instead opens Take over with the name and kind typed, both still editable', async ({
    page,
}) => {
    await seeded(page, async (service) => {
        await page.goto(`${service.url}/machines`)
        await page.getByRole('button', {name: 'Add machine'}).click()
        const add = page.getByRole('dialog', {name: 'Add machine'})
        await expect(add.getByText('To the draft, to install with its ticket.', {exact: true})).toBeVisible()
        await add.getByRole('group', {name: 'Kind'}).getByRole('button', {name: 'Acme'}).click()
        await add.getByLabel('Name', {exact: true}).fill('ns')
        await add.getByRole('button', {name: 'Take over instead…'}).click()
        await expect(add).toBeHidden()
        const ask = page.getByRole('dialog', {name: 'Take over'})
        await expect(ask.getByLabel('Name')).toHaveValue('ns')
        await expect(ask.getByLabel('Kind')).toHaveValue('utility')
        await expect(ask.getByText(/^acme-dns keeps its register token\./)).toBeVisible()
        await ask.getByLabel('Kind').selectOption('relay')
        await ask.getByLabel('Name').fill('r9')
        await expect(ask.getByText(/^acme-dns keeps/)).toHaveCount(0)
        // Nothing went to the draft.
        await page.keyboard.press('Escape')
        await expect(ask).toBeHidden()
        await expect(page.getByRole('link', {name: 'ns', exact: true})).toHaveCount(0)
    })
})
