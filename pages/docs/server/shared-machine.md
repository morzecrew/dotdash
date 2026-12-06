# Beside your own web server

A machine whose own Caddy already holds 80 and 443 for other sites can run a
dotdash server or relay too. The web server keeps both ports, reads the
server name in each TLS ClientHello, and passes dotdash's names through
untouched, as REALITY needs. Every other connection goes to its sites as
before.

## dotdash

Publish dotdash on loopback, on spare ports:

```sh
sudo morzer config set listen=127.0.0.1 https_port=9443 http_port=9080 entry_port=443
```

`entry_port=443` keeps the links of devices, relays and the canary on 443,
where they reach the web server. On a relay, set only `listen`,
`https_port` and `http_port`: devices always dial a relay on 443.

## The web server

Caddy needs the [layer4](https://github.com/mholt/caddy-l4) module, which
upstream's builds leave out. The `caddy-l4` image of
[platform-images](https://github.com/morzecrew/platform-images) has it: run
that image on the host network in place of the package, or copy its binary
out, as its README shows.

```caddyfile
{
	servers :443 {
		listener_wrappers {
			layer4 {
				@dotdash tls sni s.example.net r1.example.net
				route @dotdash {
					proxy 127.0.0.1:9443
				}
			}
			tls
		}
	}
}

# Only under cert_issuer=acme: its HTTP-01 check. acme-dns needs neither.
http://s.example.net {
	reverse_proxy 127.0.0.1:9080
}
```

A server and a relay on one machine each get their own `@matcher` and
`route`, to their own `https_port`.

## What changes

- The web server's restarts drop dotdash's connections too.
- dotdash sees every connection come from the web server, never from the
  device's address. It keeps none either way.
- A CDN in front of the server must send its domain as the server name.
  Under a name of the CDN's own, the connection goes to the web server's
  sites.
- A relay's `site` must not be one of the web server's names: the relay
  sends probes to its site, and the web server would hand them back to the
  relay.
- The mKCP, DNS tunnel and XHTTP with REALITY ports are the machine's own
  and don't pass through the web server.
- `listen` takes one address. Empty, the default, is every address, IPv4
  and IPv6; `0.0.0.0` is every IPv4 address and no IPv6 one.

## Troubleshooting

Before an apply starts dotdash, morzer checks every port it is about to
publish, on that port's address and protocol, a profile's UDP ports
included. With one taken, it refuses to start and names what holds it.
