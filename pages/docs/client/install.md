# Install

Set the client up on a Linux machine from a device of its own on the server,
and check that it gets out.

The machine needs Docker, sops, age and morzer
([`bootstrap.sh`](../index.md#what-every-machine-needs)); a Mac,
[what it needs](mac.md#what-the-mac-needs).

1. **On the server**, with [subscriptions](../server/devices.md#subscriptions)
   on, add a device for this machine, a `<uuid> home` line in
   `vless_clients`, and print its URL:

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

3. **Check** that the port gets out through dotdash; `204` means it does:

    ```sh
    curl --proxy socks5h://127.0.0.1:7890 https://www.gstatic.com/generate_204 -w '%{http_code}\n'
    ```

The port is on `127.0.0.1`, for this machine alone. Next:
[share it with the LAN](network.md), or send the
[whole machine](tun.md) through dotdash.
