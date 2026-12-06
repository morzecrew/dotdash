# Machines over time

Renaming a machine, bringing back a rebuilt or lost one, and taking one off
the manager.

## Renaming a machine

1. Open the machine's **Settings** (S on its page).
2. Type the new **Name**: lowercase letters, digits and dashes, up to 24 for a
   relay and 32 for the others.
3. Save. The rename happens at once, outside the draft. The dialog's other
   changes go to the draft.

**Discard** doesn't undo a rename. **Undo** in its toast does.

- Nothing changes on the machine. It keeps its folder, `backups/<old name>/`.
- Watching canaries and relays going via it follow the new name. A canary
  keeps its ids, a client machine its password.
- It keeps its record and its history. A burnt relay stays burnt.
- Documents that name it go out with the next auto-apply, or with Publish.
  A canary's readings of it pause for a round or two.

### A relay's name in links

Devices see a relay's own name, the `r1` in `r1 · reality`. A rename leaves it
as it was. Tick **Also in its devices' links** to change it there too at
Publish. Devices through the relay may lose it for a minute while the relay
and its servers apply the new id. This needs the relay at 0.28.0 or later.

### Groups

A group can't be renamed. Its keys and every device's links come from its
name.

## A rebuilt machine

A reinstalled machine, or one restored with `installation import`, can't
decrypt its old documents. Make an **Install** ticket for it under the same
name. On a machine installed already, the script only points it at the
manager. The next Publish sends its document.

- **A server** gets its group's keys and devices back. Devices keep their
  links.
- **A relay installed afresh** gets new keys and a new nonce, so devices get
  new links at their next refresh. One
  [moved from its backup](../relay/operations.md#move-a-relay) keeps its keys
  and line.

## A lost server

A server's group keys and `relay_seed` live in the manager. Devices keep their
links and relays their ids.

1. Bring up a new machine.
2. Point the server's domain at it.
3. Install it by a ticket under the server's name, with its domain and
   upstreams.

Relays reconnect once the DNS points at the new address.

## Leaving the manager

1. Run the machine's **Release from the manager** ticket. Its sync goes off,
   and it keeps what its last document set. `morzer config set` works on
   those values again.
2. Remove it on Machines.
3. Check `relay_flags` and `hello_split` on the servers. What the manager set
   there stays until you edit it.

Its backup targets stay until `morzer backup target remove`. The recovery kit
holds every key and id.

## Troubleshooting

- **Apply says to update a relay before renaming it in links**: update it to
  0.28.0 or later, or set `name` on it by hand.
