# DNS on devices

The Xray config from `client-config` answers DNS itself, with stand-in
addresses from 198.18.0.0/15. The server looks each name up through the
tunnel, so the local network sees no lookups. Links leave DNS to the app.

## Apps

As of November 2026:

- **v2rayNG:** import as a custom config, and keep the SOCKS port at 10808.
- **v2rayN:** for TUN with a custom config, set the profile's "Socks port" to
  10808. Keep v2rayN's DNS settings on the proxy.
- **Hiddify** drops a config's DNS and routing, so use the links. Its own DNS
  goes through the proxy by default.
- **Happ** on iOS runs the config. Turn on "Tunnel DNS" and "Include all
  networks".
- **Streisand and V2Box** on iOS: check them on a DNS leak test site.

## Troubleshooting

- **After Xray restarts, some sites fail.** The app still holds an old
  stand-in address. They work again once the app looks the name up again.
