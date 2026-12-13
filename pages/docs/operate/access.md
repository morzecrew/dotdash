# Access and backups

Locking, lost access, sharing, snapshots and the recovery kit.

## Locking

Every start leaves the manager locked. Locked, it renews nothing and answers
only status, setup, restore and unlock. **Lock the manager**, in the top bar,
restarts it locked.

A machine whose document expires keeps running what it applied.

Stop the manager when you don't need it. Keep full-disk encryption and
encrypted swap on its machine.

## Lost access

- **Lost passkey**: sign in with TOTP or a recovery code, plus the passphrase.
  Enrol a new passkey and revoke the old one under Settings, **Login**.
- **Every factor lost**: press **Lost access?** on the sign-in screen. Within
  10 minutes, enter the code it prints to the log, with the passphrase. Every
  login factor and session is reset.

    ```sh
    docker compose -p dotdash-manager logs manager   # on a laptop
    sudo morzer logs manager                         # on a server or VM
    ```

- **Lost passphrase**: [restore](#restoring) the recovery kit on a new
  manager. Without the kit, every machine needs a new authority, and devices
  lose their links.

## Sharing it, and taking someone off

To share the manager, give the other person the passphrase and a TOTP code
once. They then enrol a passkey of their own under Settings, **Login**.

To take someone off:

1. Revoke their passkey.
2. **Turn off** TOTP, then **Set up TOTP** again.
3. Make new recovery codes.
4. **Change…** the passphrase under Settings, **Backups and recovery**. The
   manager restarts locked, ending every session.
5. Rotate the bucket's credential.

Only a new authority replaces the authority's signing key.

## Backups and the recovery kit

### Snapshots

The manager snapshots its sealed store after every publish and daily. It keeps
the newest 30 in the data volume's `backups/`, and 30 in the bucket under
`backups/manager/`. Each opens with the passphrase it was taken under.

**Verify**, on the **Snapshots** card, test-opens the newest snapshot in the
bucket and the mirror. The manager also verifies daily.

### The recovery kit

The recovery kit is the network encrypted to an age identity you keep
offline. Publish waits for one. Have an identity made, or give your own
recipient, such as the machines' recovery key.

Every snapshot carries a kit to the same recipient. An identity the manager
makes is [hybrid](../reference/cryptography.md#hybrid-age-keys) and needs age
1.3 or later. Open or check one:

```sh
jq -r .kit <snapshot> | age -d -i <identity>
jq -r .kit <snapshot> | age -d -i <identity> | jq .revision
```

### The mirror

A mirror, under Settings, **Backups and recovery**, is a second bucket at
another provider. Scope its credential as in
[Bucket credentials](../get-started/first-run.md#bucket-credentials).

- Snapshots go there too. Documents stay on the first bucket.
- Each machine's script adds it as a second backup target, with its credential
  in the secret `backup_mirror`.
- Machines joined before the mirror take it with **Take over again**.
- Scripts never remove a mirror. Clearing it shows the
  `morzer backup target remove` to run on each machine.

### Restoring

Start a new manager on an empty data directory and choose **Restore**. Give
either a snapshot and the passphrase it was taken under, or
the decrypted recovery kit and a new passphrase:

```sh
age -d -i <identity> dotdash-manager-recovery-kit.age > network.json
```

The network comes back on the same authority, with no takeover needed.

### Changing the passphrase

**Change…** it under Settings, **Backups and recovery**. The manager restarts
locked. Older snapshots still open with the old passphrase.

## Troubleshooting

- **No snapshots in the bucket**: let the manager's credential write
  `backups/manager/`.
- **A script says the mirror didn't answer**: take the machine over again
  later.
