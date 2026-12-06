# Moving to a new server

Restore the server on a new machine from its backup. Devices keep their
links.

Prepare beforehand: keep the recovery key off the machine, add a
[backup target](operations.md), and set the `A` record's TTL to 300 s or
less.

1. On the new server, after `bootstrap.sh`, import the installation and
   update it to the release:

    ```sh
    sudo morzer --product dotdash installation import --from-backup \
      --target s3://bucket/dotdash --credentials-file ./bucket.yaml \
      --identity ~/dotdash-recovery.key
    sudo morzer update oci://ghcr.io/morzecrew/dotdash/server:stable
    ```

2. Optional: restore the backup to keep Caddy's certificate. `import`
   prints both ids:

    ```sh
    sudo morzer backup fetch <backup id>
    sudo morzer restore --force --confirm <installation id> --identity ~/dotdash-recovery.key
    ```

3. Point `example.com` (and `ns.example.com`) at the new IP.

4. Shut the old machine down. Two live servers with one installation id
   confuse each other's backups.
