# dotdash-manager 0.24.0

The dotdash manager on a server or VM of yours, as a morzer bundle, on the image `ghcr.io/morzecrew/dotdash/images/manager` of the same release ([Manager](https://morzecrew.github.io/dotdash/latest/manager/)). Its data volume goes into morzer's backups. This is its first release as a bundle; Docker Compose still runs the same image on a laptop.

The image carries morzer 0.20.0, which reads the fleet rows of machines on morzer 0.19 and 0.20. Update the manager before the machines it manages: canaries of 0.24.0 need its `targets`, and a machine on morzer 0.20.0 publishes rows an older manager can't read.

```sh
sudo morzer init --release oci://ghcr.io/morzecrew/dotdash/manager:stable \
  --recovery-recipient age1…
sudo morzer apply
sudo morzer logs manager      # its one-time setup code
```

It answers on the machine's own `localhost:8470` alone. From your own machine, forward yours to it over SSH, and browse to <http://localhost:8470> there:

```sh
ssh -N -L 8470:127.0.0.1:8470 <the VM>
```
