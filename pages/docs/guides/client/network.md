# Share the proxy port

The proxy port, 7890, serves SOCKS5 and HTTP on `127.0.0.1`. Published on
the LAN, it asks for the user `dotdash` and the generated `proxy_password`.

These steps are for Linux. The commands that differ on the others are in
[On a Mac](mac.md#the-proxy-port) and
[On Windows](windows.md#share-it-with-the-lan).

1. **Find this machine's LAN address.** `192.168.1.10` below stands for it:

    ```sh
    hostname -I     # this machine's addresses, such as 192.168.1.10
    ```

2. **Publish the port** on that address:

    ```sh
    sudo morzer config set listen=192.168.1.10
    ```

    `listen=0.0.0.0` publishes it on every network the machine is on. If the
    machine has a firewall, allow 7890/tcp from the LAN.

3. **Print the settings** devices need:

    ```sh
    sudo morzer task run proxy-config --output
    ```

    ```text
    For devices on the network (as secret as a password):
    socks5h://dotdash:<password>@192.168.1.10:7890
    http://dotdash:<password>@192.168.1.10:7890

    Or, for an app that asks for them apart: server 192.168.1.10, port 7890,
    username dotdash, password <password>.
    ```

    With `listen=0.0.0.0`, add the address:
    `proxy-config --output -- 192.168.1.10`.

To set a new password, which every device then needs:

```sh
sudo morzer secret rotate proxy_password
sudo morzer task run proxy-config --output
```

To stop sharing: `sudo morzer config unset listen`. Beyond `127.0.0.1` the
password can't be turned off.
