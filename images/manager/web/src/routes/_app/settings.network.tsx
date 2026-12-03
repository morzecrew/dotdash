import {createFileRoute, redirect} from '@tanstack/react-router'

/** Where the network's settings were before they split into sections. */
export const Route = createFileRoute('/_app/settings/network')({
    beforeLoad: () => {
        throw redirect({to: '/settings/general'})
    },
})
