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
        await page.getByLabel('Bot token', {exact: true}).fill(`123456:${'A'.repeat(35)}`)
        await page.getByLabel('Chat', {exact: true}).fill('-100123')
        await page.getByRole('button', {name: 'Save'}).click()
        await expect(page.getByText('Alerts on', {exact: true}).first()).toBeVisible()
        await page.reload()
        await expect(page.getByLabel('Bot token', {exact: true})).toBeHidden()
        await expect(page.getByText('Kept', {exact: true})).toBeVisible()
        await expect(page.getByLabel('Chat', {exact: true})).toHaveValue('-100123')
        await page.getByRole('button', {name: 'More for the bot token'}).click()
        await page.getByRole('menuitem', {name: 'Drop the token: no alerts'}).click()
        await expect(page.getByLabel('Bot token', {exact: true})).toHaveValue('')
        await expect(page.getByRole('button', {name: 'Send a test'})).toBeHidden()

        // A network setting: the bar counts the change, and Save sends it to the draft.
        await page.getByRole('link', {name: 'General', exact: true}).click()
        await page.getByLabel('Subscription URLs', {exact: true}).click()
        await page.getByLabel('Subscription refresh', {exact: true}).fill('12')
        const bar = page.getByRole('region', {name: '2 changes'})
        await expect(bar.getByText('goes out with Publish')).toBeVisible()
        await bar.getByRole('button', {name: 'Save to draft', exact: true}).click()
        await expect(page.getByText('Saved', {exact: true})).toBeVisible()
        await expect(bar).toBeHidden()
        await page.reload()
        await expect(page.getByLabel('Subscription refresh', {exact: true})).toHaveValue('12')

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
        await phone.getByRole('button', {name: 'Actions for phone'}).click()
        await page.getByRole('menuitem', {name: 'Links…'}).click()
        // A toast, which Radix also reads out in a hidden live region: two matches, one seen.
        await expect(page.getByText('phone@a is not live yet').first()).toBeVisible()

        // A second group, under Groups, and phone moved there from the selection's bar, which says what moving changes.
        await page.getByRole('tab', {name: /^Groups/}).click()
        await expect(page).toHaveURL(/tab=groups/)
        await page.getByRole('button', {name: 'Add group'}).click()
        await page.getByLabel('Group name').fill('b')
        await page.getByRole('button', {name: 'Add', exact: true}).click()
        await expect(page.getByRole('region', {name: 'b', exact: true})).toBeVisible()
        await page.goBack()
        await page.getByRole('checkbox', {name: 'Select phone'}).check()
        await page
            .getByRole('toolbar', {name: 'The devices selected'})
            .getByRole('button', {name: 'Move to group…'})
            .click()
        const move = page.getByRole('dialog', {name: 'Move phone'})
        await expect(move.getByText(/gets the new group’s links and a new subscription URL/)).toBeVisible()
        await move.getByRole('radio', {name: 'b', exact: true}).check()
        await move.getByRole('button', {name: 'Move', exact: true}).click()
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
        await page.getByRole('button', {name: 'Add', exact: true}).click()
        const phoneInA = page
            .getByRole('row', {name: /phone/})
            .filter({has: page.getByRole('cell', {name: 'a', exact: true})})
        await expect(phoneInA).toBeVisible()

        // Renamed in its row: the name is checked as it is typed, and Enter saves it.
        await phoneInA.getByRole('button', {name: 'Actions for phone'}).click()
        await page.getByRole('menuitem', {name: 'Rename'}).click()
        const newName = page.getByLabel('New name for phone')
        await newName.fill('relay-tab')
        await expect(page.getByText('relay- and canary- are kept for machines')).toBeVisible()
        await expect(page.getByRole('button', {name: 'Save the name'})).toBeDisabled()
        await newName.fill('tablet')
        await expect(page.getByText('Free in a · another group may use the same name')).toBeVisible()
        await newName.press('Enter')
        await expect(page.getByRole('row', {name: /tablet/}).getByRole('cell', {name: 'a', exact: true})).toBeVisible()
        await expect(page.getByRole('row', {name: /phone/})).toHaveCount(1)

        // No machines and no authority before phase 4: Apply shows the draft and why Publish waits.
        await page.getByRole('link', {name: 'Apply'}).click()
        await expect(page.getByText('The draft differs from live')).toBeVisible()
        const before = page.getByRole('region', {name: 'Before Publish'})
        await expect(before.getByText('Set them up first')).toBeVisible()
        await expect(page.getByRole('button', {name: 'Publish'})).toBeDisabled()
        expect(refused).toEqual([])
    } finally {
        await service.dispose()
    }
})

/** The fleet's last day, every reading at `ms`: what the Overview's latency tile reads. */
function fleetAt(ms: number) {
    const end = Math.floor(Date.now() / 1000)
    const points = Array.from({length: 12}, (_, i) => ({
        at: end - (12 - i) * 3600,
        n: 40,
        mean: ms,
        p50: ms,
        p90: ms,
        max: ms,
    }))
    const period = {readings: 480, success: 1, latency_ms: ms}
    return {
        span: 86400,
        step: 3600,
        start: end - 86400,
        end,
        success: points.map((p) => ({...p, mean: 1, p50: 1})),
        latency: points,
        now: period,
        before: period,
    }
}

test('settings: the slow line moves the latency tile, Update now asks first, the passphrase is under Backups', async ({
    page,
}) => {
    const service = new Service(true)
    const refused = cspRefusals(page)
    try {
        await service.start()
        await virtualAuthenticator(page)
        await setUp(page, service)
        await page.getByRole('link', {name: 'Open Apply'}).click()
        await page.getByRole('button', {name: 'Publish'}).click()
        await page.getByRole('alertdialog').getByRole('button', {name: 'Publish'}).click()
        await expect(page.getByText(/picked up/).first()).toBeVisible()

        // 120 ms everywhere: under the default 300 ms line the latency tile is quiet.
        await page.route('**/api/history/fleet*', (route) => route.fulfill({json: fleetAt(120)}))
        await page.getByRole('link', {name: 'Overview'}).click()
        const latency = page.locator('.k-kpi', {hasText: 'Median latency'})
        await expect(latency).toContainText('120')
        await expect(latency).not.toHaveClass(/k-kpi--warn/)

        // Slow path above: saved at once, outside the save bar, and kept.
        await page.goto(`${service.url}/settings/general`)
        const slow = page.getByLabel('Slow path above', {exact: true})
        await slow.fill('100')
        await slow.press('Enter')
        await expect(page.getByText('Slow path above 100 ms').first()).toBeVisible()
        await expect(page.getByRole('region', {name: /changes?$/})).toBeHidden()
        await page.reload()
        await expect(slow).toHaveValue('100')
        // The tile follows the new line: 120 ms now reads slow.
        await page.getByRole('link', {name: 'Overview'}).click()
        await expect(latency).toHaveClass(/k-kpi--warn/)

        // Update now: the release and the kind, then a confirm that says when each installs and that the kind stays.
        await page.goto(`${service.url}/settings/updates`)
        await page.getByRole('button', {name: 'Update now…'}).click()
        await page.getByRole('dialog', {name: 'Update now'}).getByRole('button', {name: 'Continue'}).click()
        const confirm = page.getByRole('dialog', {name: 'Update 1 server to 0.27.0?'})
        await expect(confirm.getByText('Can be rolled back.')).toBeVisible()
        await expect(confirm.getByText('Then they stay on 0.27.0.')).toBeVisible()
        await confirm.getByRole('button', {name: 'Add to draft and open Apply'}).click()
        await expect(page).toHaveURL(/\/apply$/)
        await expect(page.getByText('Servers update to 0.27.0 after Publish').first()).toBeVisible()

        // The passphrase sits under Backups and recovery; Login points there.
        await page.goto(`${service.url}/settings/login`)
        await page
            .getByText('The passphrase, which also seals the store, is under')
            .getByRole('link', {name: 'Backups and recovery'})
            .click()
        await expect(page).toHaveURL(/\/settings\/backups$/)
        await page.locator('.k-row', {hasText: 'Passphrase'}).getByRole('button', {name: 'Change…'}).click()
        const change = page.getByRole('dialog', {name: 'Change the passphrase'})
        await expect(change.getByLabel('Current passphrase', {exact: true})).toBeVisible()
        await page.keyboard.press('Escape')
        await expect(change).toBeHidden()
        expect(refused).toEqual([])
    } finally {
        await service.dispose()
    }
})

test('a machine page: the Release tile through an update, and a history card’s detail', async ({page}) => {
    const service = new Service(true)
    const refused = cspRefusals(page)
    // What the fleet row and an update ticket would say, over the seeded a1: no machine here runs morzer.
    let row: Record<string, unknown> = {joined: true, release: '0.26.0', staged: '0.27.0', staged_rollback_safe: true}
    try {
        await service.start()
        await virtualAuthenticator(page)
        await setUp(page, service)
        await page.route('**/api/machines/a1', async (route) => {
            const got = await route.fetch()
            await route.fulfill({response: got, json: {...(await got.json()), ...row}})
        })
        await page.route('**/api/tickets/t1', (route) =>
            route.fulfill({json: {state: 'failed', said: 'a1’s update stopped before its last line'}}),
        )
        const hour = 3600
        const end = Math.floor(Date.now() / 1000 / hour) * hour
        const points = Array.from({length: 48}, (_, i) => ({
            at: end - (47 - i) * hour,
            n: 1,
            mean: 30 + (i % 5),
            p50: 30 + (i % 5),
            p90: 34 + (i % 5),
            max: 40,
        }))
        await page.route('**/api/history?*', (route) =>
            route.fulfill({
                json: {
                    start: end - 47 * hour,
                    end,
                    step: hour,
                    series: {
                        'path/reality/ms': points,
                        'path/reality': points.map((p) => ({...p, mean: 1, p50: 1, p90: 1, max: 1})),
                    },
                },
            }),
        )
        await page.goto(`${service.url}/machines/a1`)

        // Staged past its release: the tile offers the update, and its dialog says what happens.
        await page.getByRole('button', {name: 'Update to 0.27.0'}).click()
        const update = page.getByRole('dialog', {name: 'Update a1 to 0.27.0'})
        await expect(update.getByText('0.27.0 is marked safe to roll back.')).toBeVisible()
        await expect(update.getByRole('link', {name: 'Release notes'})).toHaveAttribute(
            'href',
            /\/releases\/tag\/v0\.27\.0$/,
        )
        await update.getByRole('button', {name: 'Cancel'}).click()
        // Its ticket waiting, running, failed with what it said, then done.
        for (const [state, text] of [
            ['pending', 'update to 0.27.0 waits for its command'],
            ['running', 'updating to 0.27.0'],
            ['failed', 'update to 0.27.0 failed'],
            ['done', 'updated to 0.27.0 · its row follows at the next round'],
        ] as const) {
            row = {...row, update: {state, version: '0.27.0', ref: 't1'}}
            await page.reload()
            await expect(page.getByText(text)).toBeVisible()
            await expect(page.getByRole('button', {name: 'Update to 0.27.0'})).toBeHidden()
        }
        row = {...row, update: {state: 'failed', version: '0.27.0', ref: 't1'}}
        await page.reload()
        await page.getByText('update to 0.27.0 failed').hover()
        await expect(page.getByRole('tooltip')).toContainText('a1’s update stopped before its last line')

        // A history card opens the family's chart: its figures, and a readout by keyboard.
        await page.getByRole('tab', {name: 'History'}).click()
        await page.getByRole('button', {name: /^reality/}).click()
        const detail = page.getByRole('dialog', {name: 'Latency through each path'})
        await expect(detail.getByRole('rowheader', {name: 'reality'})).toBeVisible()
        await detail.getByRole('group', {name: /Arrow keys step between readings/}).focus()
        await page.keyboard.press('End')
        await expect(detail.getByText('1 reading in this hour')).toBeVisible()
        // The share through in place of latency: no latency figures in its table.
        await expect(detail.getByRole('columnheader', {name: 'Median'})).toBeVisible()
        await detail.getByRole('button', {name: 'Through'}).click()
        await expect(detail.getByRole('columnheader', {name: 'Median'})).toBeHidden()
        await page.keyboard.press('Escape')
        await expect(detail).toBeHidden()
        expect(refused).toEqual([])
    } finally {
        await service.dispose()
    }
})
