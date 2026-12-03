import {createFileRoute, redirect} from '@tanstack/react-router'

/** The Overview is where the manager opens: the setup checklist sits on it until the first Publish. */
export const Route = createFileRoute('/_app/')({
    beforeLoad: () => {
        throw redirect({to: '/overview'})
    },
})
