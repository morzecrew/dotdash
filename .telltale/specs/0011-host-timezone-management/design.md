# Spec 0011 — Host timezone management

- **Status:** ❌ Rejected — 2026-12-13, from an external proposal
- **Scope:** Proposed that the native client set the host's timezone to a
  user-chosen zone while it runs (modes off, check, suggest, fixed), with a
  durable ownership record so that stop, uninstall, a crash, a reboot or the
  user's own change restore or relinquish it correctly, on Linux and macOS.
  Rejected: it puts a host-settings writer with its own state machine into a
  network client, for a change the user makes once with one command. No
  contract changes.
- **Related:** spec 0010, [leaks.md](../../../pages/docs/operate/leaks.md),
  [client manifest](../../../bundles/client/manifest.yaml)

---

## 1. Summary

Nothing ships. Spec 0010's `location` task reports how the host's timezone
compares with the exit's and prints the command that would set it
(`timedatectl set-timezone` on Linux, `systemsetup -settimezone` on macOS);
the user runs it, or not.

## 2. Current state

- The client changes no host setting but its network: the TUN, routes and
  the kill switch, each undone by its own lifecycle (`killswitch-off`,
  uninstall).
- The browser's timezone follows the host's. leaks.md recommends
  extensions that match a browser's timezone and geolocation to the exit
  without touching the host.

## 3. Why rejected

- **The change is one command, once.** A user who wants the host's clock to
  match the exit's region picks a zone and sets it; exits rarely move
  between regions, and a fixed, user-chosen zone is exactly what the
  proposal's own `fixed` mode would apply.
- **Owning it is the expensive half.** Restoring only what dotdash wrote,
  yielding to a manual change, reconciling after a crash or an interrupted
  update, and preserving macOS's automatic timezone mode is a persistent
  state machine on the host, run as root, with failure modes that outlive
  the client.
- **It widens what the client does as root** beyond the network, for a
  signal browsers can be matched on without it (leaks.md's extensions).

## 4. What would reopen it

- A platform offers a scoped, self-reverting timezone override (per
  session or per process group) that needs no ownership record.
- Users report the manual command as the obstacle, with the exits they use
  moving between regions often enough that setting it once is not enough.

## 5. Decisions

The decision rows are in [decisions.yaml](decisions.yaml).
