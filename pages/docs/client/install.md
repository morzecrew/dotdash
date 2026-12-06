# Install

Set the client up on a Linux machine and check that it gets out. For a Mac,
see [On a Mac](mac.md). The machine needs Docker, sops, age and morzer
([`bootstrap.sh`](../index.md#what-every-machine-needs)).

1. **On the server**, with [subscriptions](../server/devices.md#subscriptions)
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

The port listens on `127.0.0.1` only. Next:
[share it with the LAN](network.md), or send the [whole machine](tun.md)
through dotdash.
