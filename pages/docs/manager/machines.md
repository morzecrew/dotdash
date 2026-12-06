# Machines over time

Renaming a machine, bringing back a rebuilt or lost one, and taking one off
the manager.

## Renaming a machine

**Name**, at the top of a machine's **Settings** (S on its page), renames it
in the manager at once, and nothing changes on the machine itself. The field
says as you type whether the name is free and well formed: lowercase letters,
digits and dashes, up to 24 for a relay and 32 for the others. Save renames
it first, then puts the dialog's other changes in the draft, as its foot
says, and opens the machine's new page. The rename isn't part of the draft,
so Discard doesn't undo it: the **Undo** in its toast renames it back as it
was, the name its devices see too.

- It stays in the folder on the target it joined under, `backups/<old name>/`,
  which its settings, its backup targets and its own credential name. Its
  page shows the folder once it differs from its name, and a Take over again
  keeps it there.
- The canaries watching it and the relays going via it follow it; a canary
  keeps its ids on the servers, and a client machine its password. It keeps
  its record too: a burnt relay stays burnt.
- The documents that name it, a watching canary's line and a canary's name on
  the servers, go out with the next round's auto-apply, or with Publish while
  auto-apply is off. A canary's readings of it pause until it takes its new
  line, a round or two, which counts neither way.
- Its history goes on: what was kept under its former names reads as its
  own, as a target and, for a canary, as the one reading. Its charts mark
  each rename, from this release on: one made before shows no mark, as the
  manager kept no time for it.

No device sees a server's, canary's or client machine's name. They do see a
relay's: its own name, given at install, is the `r1` in `r1 · reality`, and
a rename in the manager alone leaves it as it was (its page says what devices
see). **Also in its devices' links** sends the new name there too, with
Publish: every device through it shows the new name at its next subscription
refresh. The servers derive the relay's id from that name, so the relay and
its servers change it in the same Publish; its devices may go without it for
a minute or so while each applies its document. This needs the relay at
0.28.0 or later, which lets its document set its name: an older one keeps
its own name in its links, and Apply says to update it, or to set `name` on
it by hand.

A group can't be renamed: its keys and every device's links are made from its
name, so a renamed group is a new one.

## A rebuilt machine

A machine installed afresh has a new installation id, signing key and age
identity; one brought back from its backup (`installation import`) keeps its
id but has a new key and identity. Either way the manager's documents don't
decrypt there. Make an install ticket for it under the same name: on a machine
installed already, its script only points it at the manager, and the next
Publish sends it its document.

- **A server** comes back with its group's keys and devices from its first
  document, so devices keep their links and subscription URLs.
- **A relay installed afresh** comes back with new keys and a new nonce, so its
  line and its id on every group change, and devices' subscriptions pick up
  its new links. One [moved from its backup](../relay/operations.md#move-a-relay)
  keeps its keys, nonce and line.

## A lost server

A server lost with no backup comes back with its group's keys and
`relay_seed`, so devices keep their links and relays their ids: bring up a new
machine, point the server's domain at it, and install it by a ticket under the
server's name, with its domain and upstreams. Relays reconnect once its DNS
points at the new address.

## Leaving the manager

A machine's release ticket turns its sync off: it keeps what its last document
set, and `morzer config set` works on those values again. Its backup targets
stay, the mirror's too, until `morzer backup target remove`. Then remove it on
Machines. Read `relay_flags` and `hello_split` on the servers afterwards: what
the manager set there stays until you edit it. The recovery kit holds every
key and id.
