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
        await expect(save.getByTestId('identity')).toHaveText(/^AGE-SECRET-KEY-PQ-1/)
        await page.keyboard.press('Escape')
        await expect(save).toBeVisible()
        await expect(save.getByRole('button', {name: 'Done'})).toBeDisabled()
        await save.getByLabel('I have saved the identity somewhere offline').check()
        await save.getByRole('button', {name: 'Done'}).click()
        await expect(save).toBeHidden()
        await expect(page.getByText(/^age1/)).toBeVisible()

        // Telegram alerts: the token is write-only, set in its own dialog, never an open field on the page; dropping
        // it turns them off. No Test: it would reach Telegram.
        await page.getByRole('link', {name: 'Alerts', exact: true}).click()
        const token = page.locator('.k-secret', {hasText: 'Bot token'})
        await expect(token.getByText('Not set', {exact: true})).toBeVisible()
        await expect(page.getByLabel('Bot token', {exact: true})).toHaveCount(0)
        await token.getByRole('button', {name: 'Set…'}).click()
        const setToken = page.getByRole('dialog', {name: 'Set bot token'})
        await setToken.getByLabel('Bot token', {exact: true}).fill(`123456:${'A'.repeat(35)}`)
        await setToken.getByRole('button', {name: 'Save'}).click()
        await expect(setToken).toBeHidden()
        // Kept, the row offers only Change… and its menu: no status word beside it.
        await expect(token.getByRole('button', {name: 'Change…'})).toBeVisible()
        await expect(token.getByText('Not set', {exact: true})).toHaveCount(0)
        await expect(token.getByText('Set', {exact: true})).toHaveCount(0)
        await page.getByLabel('Chat', {exact: true}).fill('-100123')
        await page.getByRole('button', {name: 'Save'}).click()
        await expect(page.getByText('Alerts on', {exact: true}).first()).toBeVisible()
        await page.reload()
        await expect(token.getByRole('button', {name: 'Change…'})).toBeVisible()
        await expect(page.getByLabel('Chat', {exact: true})).toHaveValue('-100123')
        await page.getByRole('button', {name: 'More for bot token'}).click()
        await page.getByRole('menuitem', {name: 'Drop the token: no alerts'}).click()
        await expect(token.getByText('Not set', {exact: true})).toBeVisible()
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
        await expect(page.getByRole('region', {name: 'Groups'}).getByRole('link', {name: /^b /})).toBeVisible()
        await page.goBack()
        await page.getByRole('button', {name: 'Select', exact: true}).click()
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

        // Renamed in its dialog, from its Edit: the name is checked as it is typed, and Enter saves it.
        await phoneInA.getByRole('button', {name: 'Actions for phone'}).click()
        await page.getByRole('menuitem', {name: 'Edit…'}).click()
        await page.getByRole('dialog', {name: 'Edit phone'}).getByRole('button', {name: 'Rename…'}).click()
        const rename = page.getByRole('dialog', {name: 'Rename phone'})
        const newName = rename.getByLabel('New name')
        await newName.fill('relay-tab')
        await expect(rename.getByText('relay- and canary- are kept for machines')).toBeVisible()
        await expect(rename.getByRole('button', {name: 'Rename'})).toBeDisabled()
        await newName.fill('tablet')
        await expect(page.getByText('Free in a · another group may use the same name')).toBeVisible()
        await newName.press('Enter')
        await expect(page.getByRole('dialog', {name: 'Edit tablet'})).toBeVisible()
        await page.keyboard.press('Escape')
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

test('settings: the slow lines move the latency tile, Update now asks first, the passphrase is under Backups', async ({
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
        await expect(page.getByText(/within (its|their) sync interval/).first()).toBeVisible()

        // 120 ms everywhere, c1's reading of r1 too: under the default 300 ms line the latency tile is quiet.
        await page.route('**/api/history/fleet*', (route) => route.fulfill({json: fleetAt(120)}))
        const at120 = (m: {name: string; readings?: Record<string, object>}) =>
            m.name === 'c1'
                ? {
                      ...m,
                      readings: {'r1@a': {...m.readings?.['r1@a'], paths: {reality: true}, latency_ms: {reality: 120}}},
                  }
                : m
        await page.route(/\/api\/machines(\/c1)?$/, async (route) => {
            if (route.request().method() !== 'GET') return route.fallback()
            const got = await route.fetch()
            const json = (await got.json()) as Parameters<typeof at120>[0] | Parameters<typeof at120>[0][]
            await route.fulfill({response: got, json: Array.isArray(json) ? json.map(at120) : at120(json)})
        })
        await page.getByRole('link', {name: 'Overview'}).click()
        const latency = page.locator('.k-kpi', {hasText: 'Median latency'})
        await expect(latency).toContainText('120')
        await expect(latency).not.toHaveClass(/k-kpi--warn/)

        // The default slow line: saved at once, outside the save bar, and kept; the CDN line beside it, at 80 %.
        await page.goto(`${service.url}/settings/general`)
        const slow = page.getByLabel('Slow path above, by default', {exact: true})
        await expect(page.getByLabel('Default CDN line', {exact: true})).toHaveValue('80')
        await slow.fill('100')
        await slow.press('Enter')
        await expect(page.getByText('Slow path above 100 ms by default').first()).toBeVisible()
        await expect(page.getByRole('region', {name: /changes?$/})).toBeHidden()
        await page.reload()
        await expect(slow).toHaveValue('100')
        // The tile counts the paths over their own line: c1's 120 ms to r1 is over the new default.
        await page.getByRole('link', {name: 'Overview'}).click()
        await expect(latency).toHaveClass(/k-kpi--warn/)
        await expect(latency).toContainText('1 path over its slow line')

        // c1's own line for r1, in its Edit: saved at once, not to the draft, and the tile is quiet again.
        await page.goto(`${service.url}/machines/c1`)
        await page.locator('.k-page-header__actions').getByRole('button', {name: 'Edit', exact: true}).click()
        const settings = page.getByRole('dialog', {name: 'Edit c1'})
        await expect(settings.getByLabel('Slow line for r1')).toHaveAttribute('placeholder', '100')
        await settings.getByLabel('Slow line for r1').fill('200')
        await settings.getByRole('button', {name: 'Save'}).click()
        await expect(page.getByText('Saved', {exact: true}).first()).toBeVisible()
        await page.getByRole('link', {name: 'Overview'}).click()
        await expect(latency).not.toHaveClass(/k-kpi--warn/)

        // Relays through the manager: their line's dialog says what the manager does, to the draft.
        await page.goto(`${service.url}/settings/updates`)
        const lines = page.getByRole('region', {name: 'Lines'})
        await lines.getByRole('button', {name: /^Relays/}).click()
        const relays = page.getByRole('dialog', {name: 'Relays'})
        await relays.getByRole('radio', {name: /^Through the manager/}).check()
        await expect(
            relays.getByText(/^Auto-apply is off, so the manager puts each new release in your draft/),
        ).toBeVisible()
        await relays.getByRole('button', {name: 'Save'}).click()
        await expect(relays).toBeHidden()
        await page.reload()
        await expect(lines.getByRole('button', {name: /^Relays/})).toContainText('Through the manager')

        // Update now, from Next's menu while no line is behind: the release and the kind, then a confirm that says
        // the servers go back to Nightly once each runs it, the channel's newest.
        await page.getByRole('region', {name: 'Next'}).getByRole('button', {name: 'More'}).click()
        await page.getByRole('menuitem', {name: 'Update now…'}).click()
        await page.getByRole('dialog', {name: 'Update now'}).getByRole('button', {name: 'Continue'}).click()
        const confirm = page.getByRole('dialog', {name: 'Update 1 server to 0.27.0?'})
        await expect(confirm.getByText('Can be rolled back.')).toBeVisible()
        await expect(confirm.getByText('Then back to Nightly.')).toBeVisible()
        // Added to the draft, it stays on Settings › Updates: the toast says so.
        await confirm.getByRole('button', {name: 'Add to draft', exact: true}).click()
        await expect(confirm).toBeHidden()
        const added = page.locator('.mz-toast', {hasText: 'Saved to the draft'})
        await expect(added.getByText('Servers update to 0.27.0 after Publish')).toBeVisible()
        await expect(page).toHaveURL(/\/settings\/updates$/)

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
            const a1 = await got.json()
            // a1 carries the CDN host whose readings its History shows.
            const server = {
                ...a1.server,
                cdns: [{id: 'cdn_0000000c', name: null, kind: 'site', hosts: ['cdn.example.net']}],
            }
            await route.fulfill({response: got, json: {...a1, server, ...row}})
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
                        // Through 85 % of the time: over the CDN line's 80 %, so not failing.
                        'cdn/cdn.example.net': points.map((p) => ({...p, mean: 0.85})),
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
        // Its row names no morzer that takes a release from the manager: a command, and why.
        await expect(update.getByText('Through a command.')).toBeVisible()
        await expect(update.getByText(/takes no release from the manager/)).toBeVisible()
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
        const cdn = page.locator('.k-metric', {hasText: 'up or down, no latency'})
        await expect(cdn).toContainText('85')
        await expect(cdn.locator('.k-status--bad')).toHaveCount(0)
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
        // The statistic keeps its place, disabled, so the controls beside it don't move.
        await expect(
            page.getByRole('dialog', {name: 'Through each path'}).getByRole('button', {name: 'Median'}),
        ).toBeDisabled()
        await page.keyboard.press('Escape')
        await expect(detail).toBeHidden()

        // On a morzer that takes a release from the manager, the same update goes through its document instead.
        row = {...row, morzer: '0.21.0', update: null}
        await page.reload()
        await page.getByRole('button', {name: 'Actions'}).click()
        await page.getByRole('menuitem', {name: /^Update to 0\.27\.0/}).click()
        await expect(update.getByText('Through its document.')).toBeVisible()
        await expect(update.getByText('a1’s release goes to the draft')).toBeVisible()
        // Added to the draft, it stays on the machine's page: the toast says so.
        await update.getByRole('button', {name: 'Add to draft', exact: true}).click()
        await expect(update).toBeHidden()
        const added = page.locator('.mz-toast', {hasText: 'Saved to the draft'})
        await expect(added.getByText('a1 updates to 0.27.0 after Publish')).toBeVisible()
        await expect(page).toHaveURL(/\/machines\/a1$/)
        expect(refused).toEqual([])
    } finally {
        await service.dispose()
    }
})

test('checks: a fail stays, a warning is set aside for a while, and diagnostics shows its pseudonyms', async ({
    page,
}) => {
    const service = new Service(true)
    const refused = cspRefusals(page)
    try {
        await service.start()
        await virtualAuthenticator(page)
        // The seeded network fails no check: one is made to fail, and another unknown, on its way to the page (the list
        // and the dismissals alike). From the start: the shell's nav count asks for the checks before the page does,
        // and that answer is kept.
        await page.route(/\/api\/checks(\/[^/]+\/dismiss)?$/, async (route) => {
            const response = await route.fetch()
            const checks = (await response.json()) as {key: string; state: string}[]
            const state: Record<string, string> = {rows: 'fail', alerts: 'unknown'}
            await route.fulfill({response, json: checks.map((c) => (state[c.key] ? {...c, state: state[c.key]} : c))})
        })
        await setUp(page, service)
        await page.getByRole('link', {name: /^Checks/}).click()
        const attention = page.getByRole('tabpanel', {name: 'Needs attention'})
        const fail = attention.getByRole('listitem').filter({hasText: "Every machine's row verifies"})
        await expect(fail.getByRole('img', {name: 'Failing'})).toBeVisible()
        await expect(fail.getByText('Stays until it passes')).toBeVisible()
        await expect(fail.getByRole('button', {name: /^Dismiss/})).toHaveCount(0)

        // A warning (and an unknown) is dismissed until it changes, until the next release, or for a week.
        const unknown = attention.getByRole('listitem').filter({hasText: 'Someone is told'})
        await expect(unknown.getByRole('img', {name: 'Unknown'})).toBeVisible()
        await expect(unknown.getByRole('button', {name: 'Dismiss Someone is told'})).toBeVisible()
        await attention.getByRole('button', {name: 'Dismiss Sign-in has a way back'}).click()
        const menu = page.getByRole('menu', {name: 'Dismiss Sign-in has a way back'})
        await expect(menu.getByRole('menuitem')).toHaveText([
            /^Until it changes/,
            /^Until the next release/,
            /^For a week/,
        ])
        await menu.getByRole('menuitem', {name: /^For a week/}).click()
        await expect(page.getByText('Dismissed for a week', {exact: true})).toBeVisible()
        await expect(attention.getByText('Sign-in has a way back')).toBeHidden()
        await page.getByRole('tab', {name: /Dismissed/}).click()
        const dismissed = page.getByRole('tabpanel', {name: 'Dismissed'})
        await expect(dismissed.getByText(/^For a week, back on /)).toBeVisible()
        await dismissed.getByRole('button', {name: 'Restore Sign-in has a way back'}).click()
        await expect(dismissed.getByText('Nothing is set aside.')).toBeVisible()
        await page.getByRole('tab', {name: /Needs attention/}).click()
        await expect(attention.getByText('Sign-in has a way back')).toBeVisible()

        // Diagnostics: which pseudonym stands for which machine, before the report is saved.
        await page.getByRole('button', {name: 'Diagnostics'}).click()
        const names = page
            .getByRole('dialog', {name: 'Diagnostics'})
            .getByRole('region', {name: 'Names go by pseudonym'})
        for (const [real, pseudonym] of [
            ['a1', 'server-1'],
            ['r2', 'relay-2'],
            ['c1', 'canary-1'],
            ['a', 'group-1'],
        ])
            await expect(names.getByRole('row', {name: `${real} ${pseudonym}`, exact: true})).toBeVisible()
        await expect(page.getByRole('dialog', {name: 'Diagnostics'}).locator('pre')).toContainText('relay-2')
        expect(refused).toEqual([])
    } finally {
        await service.dispose()
    }
})
