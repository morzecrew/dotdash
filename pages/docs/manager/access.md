# Access and backups

Who can open the manager, what to do when a factor or the passphrase is lost,
and the snapshots and recovery kit that bring the network back.

## Locking

Every start leaves the manager locked: an update, a reboot, a crash. Until the
passphrase unlocks it, it answers nothing but its status, setup, restore and
unlock, and **nothing renews**. Sessions don't survive a restart either. Lock,
in the UI's top bar, asks once, then ends the process, and Compose starts it
again, locked.

A machine whose document passes its expiry keeps running what it applied: it
refuses only a new document that has expired already. Documents are valid for
30 days and renewed every 3, so a machine has weeks left whenever the laptop
sleeps. Stop the manager when you don't need it, and keep full-disk encryption
and encrypted swap on its machine: unlocked, everything is in its memory.

## Lost access

- **A lost passkey**, with TOTP still there: sign in with a TOTP code and the
  passphrase, enrol a new passkey and revoke the old one, under Settings,
  Login. Recovery codes made there sign in with the passphrase too, each once.
- **Every factor lost**: "Lost access?" on the sign-in screen prints a
  one-time code to the service's log (`docker compose -p dotdash-manager logs
  manager`, or `sudo morzer logs manager`). That code, within 10 minutes,
  and the passphrase reset every login factor and session, and you enrol a
  new one.
- **The passphrase lost**: only the recovery kit, on the setup screen of a new
  manager. Without it, every machine needs a new authority, and devices lose
  their links.

## Sharing it, and taking someone off

The manager has one operator: whoever holds the passphrase and a login
factor. To run it with someone else, give them the passphrase and a TOTP
code once (a shared password-manager vault holds both), and have them enrol a
passkey of their own under Settings, Login, from their own browser. Each
passkey revokes on its own.

To take someone off, revoke their passkey, turn TOTP off and enrol it again,
make new recovery codes, then **Change…** the passphrase under Settings,
Backups and recovery. A
new passphrase comes with a new master key, so a snapshot from before, which
the old passphrase still opens, opens nothing sealed after it. The manager
then restarts locked, ending every session, theirs too. What they saw while
signed in stays seen: the bucket's credential is one to rotate, and the
authority's signing key, which every machine pins, one only a new authority
replaces.

## Backups and the recovery kit

- **Snapshots** of the sealed store are taken after every publish and daily,
  and kept in the data volume's `backups/` (the newest 30) and in the bucket
  under `backups/manager/` (the newest 30), when the manager's credential may
  write there. Each opens with the passphrase as it was when it was taken.
- **A mirror**, under Settings, Backups and recovery: a second bucket, at
  another provider or in another jurisdiction, so one bucket lost loses no
  backup. The snapshots go there too, and each machine's script adds it as a
  second backup target under the same `backups/<name>/`, its credential in a
  secret of its own (`backup_mirror`), so morzer pushes every backup to both.
  A mirror that refuses a snapshot is reported beside it, and one that doesn't
  answer a script is skipped with a word on your terminal. Documents stay on
  the first bucket alone: every `sync.target` names it, and the manager
  publishes there and reads rows and facts there alone, though morzer copies
  each machine's row and facts beside its backups on the mirror too. A
  machine joined before the mirror
  takes it with Take over again; Apply now doesn't run the script. Scripts
  add a mirror and never remove one: clearing or replacing it shows the
  `morzer backup target remove` to run on each machine, and the backups there
  stay.
- **The recovery kit** is the network encrypted to an age identity you keep
  offline: the only way back from a lost passphrase. Publish waits for one.
  Have an identity made, which shows once, or give the recipient of one you
  keep already, such as the machines' recovery key. Every snapshot carries a
  kit too, made to the same recipient, so no device added since the kit you
  saved is lost: `jq -r .kit <snapshot> | age -d -i <identity>`.
- **To restore**, set a new manager up with Restore: a snapshot and its
  passphrase, or the kit decrypted
  (`age -d -i <identity> dotdash-manager-recovery-kit.age`) and a new
  passphrase.
- **Each snapshot** says why it was taken: after a publish, after
  auto-apply, daily, or by hand. **Show all** lists the ones kept here by
  day and time, in UTC.
- **The passphrase** changes under Settings, Backups and recovery, beside
  the kit, as it seals every snapshot: the current one, then the new one
  twice. The manager then restarts locked; see
  [Sharing it](#sharing-it-and-taking-someone-off).
- **Verify**, on the Snapshots card, reads the newest snapshot back from the
  bucket and from the mirror and opens it as Restore would, with the master
  key the unlocked manager holds: a copy that went up is then known to
  restore, and whether it holds the network publishing now. The manager
  verifies daily too, after its daily snapshot. It never sees your recovery
  identity, so a kit is only known to be there: open one offline now and
  then (`jq -r .kit <snapshot> | age -d -i <identity> | jq .revision`).
