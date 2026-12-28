import { createEvent } from './api.ts'
import { EventForm } from './EventForm.tsx'
import { useSession } from './session.tsx'
import { rememberEvent } from './storage.ts'
import { navigate, Page } from './ui.tsx'

export function CreatePage() {
  const { servers } = useSession()
  return (
    <Page title="Eevent">
      <EventForm
        heading="Find a time everyone is free"
        lede="Offer some days and share the link. People answer in their own time zone, and you see which times work."
        servers={servers}
        action="Create event"
        onSubmit={async (setup, serverId) => {
          const { id, key } = await createEvent({ ...setup, serverId })
          rememberEvent({ id, key, title: setup.title })
          navigate(`/e/${id}/organizer#${key}`)
        }}
      />
    </Page>
  )
}
