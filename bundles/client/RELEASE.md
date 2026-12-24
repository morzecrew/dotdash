# dotdash-client 0.42.0

**The client runs on Windows** 10 1809 or later and 11 (amd64), as a Windows service with no Docker: as a proxy port with the same rules as on Linux, or under the `tun` profile, where every IPv4 connection and DNS lookup of the PC, WSL2 and NAT virtual machines goes through dotdash. Under `tun` a kill switch lets nothing leave around it, but to the LAN, while Xray is down, updating or not yet started. Installing it is in the [Windows guide](https://morzecrew.github.io/dotdash/latest/guides/client/windows/). Before removing it, run `killswitch-off`: the block outlives the client.

**Rules can name a program**, on a Mac, and on Windows under `tun`: `PROCESS-NAME,curl`, or `PROCESS-PATH` with a program or a folder, in `block_rules`, `proxy_rules` or `direct_rules`. See [Rules for a program](https://morzecrew.github.io/dotdash/latest/guides/client/rules/#rules-for-a-program). Linux refuses such a line for now.

It needs morzer 0.28.0 or later on every platform, so update morzer first. `morzer rollback` back to 0.41 works; with a rule that names a program, take the rule out first, since 0.41 refuses it.

```sh
sudo morzer self-update
sudo morzer update --stage
sudo morzer update --to 0.42.0
```

On Windows, run the same without `sudo`, in PowerShell opened as administrator.

Every change is in the [changelog](https://morzecrew.github.io/dotdash/latest/reference/changelog/).
