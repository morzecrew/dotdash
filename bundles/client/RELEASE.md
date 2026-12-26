# dotdash-client 0.43.1

**On a Mac, the client is back at once after a sleep.** Waking from a sleep of 30 seconds or more restarts Xray, which went on using dead connections for up to a minute. Apps' open connections through dotdash, SSH included, are cut at the wake. With `killswitch=off`, traffic can leave directly for a moment then.

Also on a Mac, a TCP connection to a server that stops answering is given up after about 15 seconds, as on Linux.

Nothing changes on Linux and Windows. Xray restarts once.

Nothing needs doing before updating from 0.43.0, and `morzer rollback` back to it works.

## What 0.43.0 brought

**The clock no longer drifts under `tun`.** Many upstream providers block time requests, and a server refuses REALITY links from a clock more than two minutes off. Under `tun`, on Linux, a Mac and Windows, requests to [well-known time servers](https://morzecrew.github.io/dotdash/latest/guides/client/tun/#the-clock) now go directly, and nothing else can leave that way. If you added a direct rule for port 123 yourself, take it out after updating: your rules come first, and it lets more out.

**On Linux, rules can name a program**, as on a Mac and Windows, under `tun` with the new `apps` profile: `sudo morzer config set installation.profile=tun,apps`. With it, Xray can read and control every process on the machine, so it is off until you turn it on. See [Rules for a program](https://morzecrew.github.io/dotdash/latest/guides/client/rules/#on-linux-the-apps-profile).

Xray moves to 26.12.22 and restarts once.

Like 0.42, it needs morzer 0.28.0 or later. Nothing needs doing before updating from 0.42, and `morzer rollback` back to it works; from `tun,apps`, take the rules that name a program out and set `installation.profile=tun` first, since 0.42 has no `apps`.

```sh
sudo morzer update --stage
sudo morzer update --to 0.43.1
```

On Windows, run the same without `sudo`, in PowerShell opened as administrator.

Every change is in the [changelog](https://morzecrew.github.io/dotdash/latest/reference/changelog/).
