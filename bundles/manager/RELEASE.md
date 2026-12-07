# dotdash-manager 0.32.1

**Fixed:** Apply no longer fails with an error 500 once a followed cover app has joined while the cover apps' line leaves its release to its update timer. Its document is empty then, and Apply shows it like any other. If you set **Cover apps** to stay or a version to get past it, set it back after updating.

Nothing needs doing before updating from 0.32.0. Going back from it is a restore, not `morzer rollback`, as for 0.32.0.

## What 0.32.0 brought

**Nothing needs doing before updating from 0.28 or later, but going back is a restore, not `morzer rollback`:** 0.32 keeps no field 0.31 refuses, yet a manager updating from 0.30 or before would go back past ones those refuse, so `morzer rollback` stays refused and the pre-update backup takes it back. It needs morzer 0.20.0 or later on its own machine, as 0.31 did; its image carries morzer 0.23.0.

- **Cover apps on Machines:** each followed app is a slim row under its host, and the **Cover apps** tab lists them; a host serving the bundled page says **no cover app** by its name. The **Cover** card only reads, with one button: **Change…** keeps, swaps or uninstalls the app in one modal.
- **A cover app's page** matches a machine's: **Overview** says what visitors see and names its host, beside **Document & sync**. **Change cover** and **Uninstall** sit under **Actions**.
- **Traffic** on the Overview: what devices moved through the servers over 24 hours or 7 days, as bars, against the span before.
- **Add machine** picks the kind on a bar at its top and checks the name as it is typed; a name still live is refused.
- **Exits** take their flag from CleanIP or ipapi.is; Topology gives a server's line into its exit its delay alone.
- **Fixed:** a Publish that starts a rollout reads as its first wave in the deployment log; a change line names a field once.

```sh
sudo morzer update --stage
sudo morzer update --to 0.32.1
```

Every change is in the [changelog](https://morzecrew.github.io/dotdash/latest/reference/changelog/).
