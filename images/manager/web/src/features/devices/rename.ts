import {en} from '@/shared/i18n/en'

import type {Device} from './api'

const t = en.devices.renaming

/** A device's name, as the roster takes it. */
const NAME = /^[a-z0-9][a-z0-9-]{0,31}$/

/**
 * Whether a device may take a name, and the line under the field that says why: the roster's rules, checked before
 * the server does. A name is free in its group alone: another group may have a device of the same name.
 */
export function checkName(name: string, device: Pick<Device, 'name' | 'group'>, devices: Device[], machines: string[]) {
    if (name === device.name) return {ok: false, hint: t.same}
    if (!NAME.test(name)) return {ok: false, hint: t.pattern}
    if (name.startsWith('relay-') || name.startsWith('canary-')) return {ok: false, hint: t.prefix}
    if (machines.includes(name)) return {ok: false, hint: t.machine(name)}
    if (devices.some((d) => d.group === device.group && d.name === name && d.state !== 'revoked'))
        return {ok: false, hint: t.taken(name, device.group)}
    return {ok: true, hint: t.free(device.group)}
}
