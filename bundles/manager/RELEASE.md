# dotdash-manager 0.33.1

**Fixed:** a machine reads **Updating** only until it runs the new release with every service up, no longer for up to five minutes more; Apply's rollout says **updating to** it meanwhile, not applied. During a rollout in waves, each line in **Next** names its own wave.

Nothing needs doing before updating from 0.33.0. Going back from it is a restore, not `morzer rollback`, as for 0.33.0.

## What 0.33.0 brought

**Nothing needs doing before updating from 0.28 or later, but going back is a restore, not `morzer rollback`:** 0.33 keeps a field 0.32 refuses (a line's one-off update from **Update now**), so the pre-update backup takes it back. It needs morzer 0.20.0 or later on its own machine, as 0.32 did; its image carries morzer 0.23.0.

- **Updates** in Settings opens on **Next**: what each line installs tonight and at what hour, what waits for you with **Make ticket**, then the quiet lines. **Lines** groups the kinds by the release they follow. The Overview's **Updates** shows Next's first rows, or **Up to date** or **Held**.
- **Update now** to the channel's newest on a Nightly line is a one-off: once every machine runs it, the line goes back to its update timer.
- **Cover apps' updates:** a newer dotdash-utils release for the cover apps you follow shows on the Overview and in Settings, and **Update now** sends it. An app that can't take it offers its update ticket.
- **Taking over acme-dns** set up by hand keeps its register token and brings in the registrations its servers and relays hold. **Add machine** has **Take over instead** for a machine set up by hand.
- **Devices** only reads until **Select** shows the boxes and bulk actions. **Groups** lists the groups as rows, each opening in a dialog.
- **Topology** puts canaries in a first column and every CDN in the next. The Overview's trends take their span from one **Range** control. acme-dns reads as **Acme**.

```sh
sudo morzer update --stage
sudo morzer update --to 0.33.1
```

Every change is in the [changelog](https://morzecrew.github.io/dotdash/latest/reference/changelog/).
