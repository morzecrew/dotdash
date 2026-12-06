# DNS on devices

The Xray config from `client-config` answers port-53 DNS with fake DNS. Links
leave DNS to the app.

Each name gets a stand-in IPv4 address from 198.18.0.0/15 at once. A
connection to it goes through the tunnel with the name, and the server looks
the name up, as dotdash-client's TUN does. Nothing is asked of the local
network, and a first visit costs no lookup through the tunnel.

## Apps

As of November 2026:

- **v2rayNG:** import as a custom config, and keep the SOCKS port at 10808.
- **v2rayN:** TUN with a custom config needs the profile's "Socks port" at
  10808. DNS then follows v2rayN's settings, so keep them on the proxy.
- **Hiddify** drops a config's DNS and routing: use the links. Its own DNS
  goes through the proxy by default.
- **iOS:** Happ runs the config; set "Tunnel DNS" and "Include all networks".
  Check Streisand and V2Box on a DNS leak test site.

## After Xray restarts

A connection to an old stand-in address fails until the app asks for the
name again. Xray gives each answer a one-second lifetime, but some apps keep
an address longer, and a restarted Xray has forgotten which name each
address stood for.
