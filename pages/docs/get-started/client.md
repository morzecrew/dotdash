# Install a client

The `dotdash-client` bundle (`ghcr.io/morzecrew/dotdash/client`) runs Xray
from one device's subscription URL. It sends traffic through dotdash over the
fastest of that device's links. It runs on a Linux machine, such as a home
server, a Raspberry Pi or an office VM, in Docker, or natively
[on a Mac](../guides/client/mac.md), where it sends the whole Mac through
dotdash, and [on Windows](../guides/client/windows.md), as a proxy port.

![Apps set to a proxy, the machine's own connections, and LAN devices that use it as their gateway all reach Xray, which sends the direct rules around dotdash and everything else through it](../assets/diagrams/client.light.svg#only-light)
![Apps set to a proxy, the machine's own connections, and LAN devices that use it as their gateway all reach Xray, which sends the direct rules around dotdash and everything else through it](../assets/diagrams/client.dark.svg#only-dark)

| | What goes through dotdash | Set up |
| --- | --- | --- |
| **Proxy port** | apps set to use a SOCKS5 or HTTP proxy, on this machine or, [shared](../guides/client/network.md), on the LAN | the default |
| **Whole machine** | every connection on this machine, its containers' too | the [`tun` profile](../guides/client/tun.md) |
| **LAN gateway** | every device whose gateway is this machine | [`tun` with `gateway=true`](../guides/client/tun.md#a-gateway-for-the-lan) |

[Rules](../guides/client/rules.md) send chosen destinations around dotdash or
refuse them. With dotdash out of reach, nothing else leaves. The
[`openflux` profile](../guides/client/openflux.md) adds a fallback over
OpenFlux.

## Install

Set the client up on a Linux machine and check that it gets out. The machine
needs Docker, sops, age and morzer
([`bootstrap.sh`](index.md#what-every-machine-needs)).

1. **On the server**, with [subscriptions](../guides/devices.md#subscriptions)
   on, add a `<uuid> home` line to `vless_clients`. Print its URL:

    ```sh
    sudo EDITOR=nano morzer secret edit vless_clients
    sudo morzer task run client-config --output -- home
    ```

2. **On the client machine:**

    ```sh
    morzer secret recipients generate-recovery-key ~/client-recovery.key   # keep it off the machine
    sudo morzer init --release oci://ghcr.io/morzecrew/dotdash/client:stable \
      --recovery-recipient age1…
    sudo morzer secret set subscription_url    # the URLs from step 1, one a line
    sudo morzer apply
    ```

3. **Check** the port. `204` means it gets out through dotdash:

    ```sh
    curl --proxy socks5h://127.0.0.1:7890 https://www.gstatic.com/generate_204 -w '%{http_code}\n'
    ```

The port listens on `127.0.0.1` only.

## The subscription

- The client fetches it through dotdash every `subscription_interval`
  seconds (an hour), and directly when that gets nothing or an error
  answer. A subscription refused for what it holds isn't fetched again
  directly.
- It fetches early, once, when a link has been down 3 minutes and went down
  since the last fetch, so links a server changed come back within minutes.
  A link that stays down costs that one fetch. To fetch at once, run
  `sudo morzer restart xray`.
- Under [`tun`](../guides/client/tun.md), Xray fetches it directly while no
  link answers.
- It takes the outbounds of `client-config --full` and restarts Xray when
  they change.
- It keeps the last good outbounds, and retries every 30 seconds after a
  start without a fetch.
- Relays in the subscription are outbounds like the others.
- With `subscription_pin`, it takes only a subscription its servers
  [signed](../guides/devices.md#signed-subscriptions) for it, and keeps
  only a signed copy.

## Which link

Each link is probed through `probe_url` about once a minute, and each new
connection takes the link that answered fastest last time. Open connections
stay on their link until they close, so a change of link breaks nothing that
runs.

To see each link's last probe:

```sh
sudo morzer task run links --output
```

```text
LINK                   STATE  PROBE
dotdash-relay-1-hy2    up     142 ms  fastest
dotdash-relay-1        up     155 ms
dotdash-relay-1-xhttp  down   -
```

`PROBE` is one request through the link, its connection included, so more
than a round trip. To send everything through one link, name it:

```sh
sudo morzer config set link=dotdash-relay-1-hy2
```

The pin is strict: while that link is down, or once the subscription drops
it, nothing gets through dotdash. `sudo morzer config unset link` hands back
to the fastest.

Next: [share the port with the LAN](../guides/client/network.md), or send the
[whole machine](../guides/client/tun.md) through dotdash.
