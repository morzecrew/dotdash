# Beside your own web server

A machine whose own Caddy holds 80 and 443 can also run a dotdash server or
relay. The web server passes dotdash's names through untouched, by SNI, and
serves its other sites as before.

## dotdash

Publish dotdash on loopback, on spare ports:

```sh
sudo morzer config set listen=127.0.0.1 https_port=9443 http_port=9080 entry_port=443
```

`entry_port=443` keeps device, relay and canary links on 443. A relay needs
only `listen`, `https_port` and `http_port`.

## The web server

Caddy needs the [layer4](https://github.com/mholt/caddy-l4) module. The
`caddy-l4` image of [platform-images](https://github.com/morzecrew/platform-images)
has it. Run that image on the host network in place of the package, or copy
its binary out, as its README shows.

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

Give a server and a relay on one machine each their own `@matcher` and
`route`, to their own `https_port`.

## What changes

- Restarting the web server drops dotdash's connections.
- dotdash sees every connection come from the web server. It keeps no
  addresses either way.
- A relay's `site` must not be one of the web server's names.
- The mKCP, DNS tunnel and XHTTP with REALITY ports bypass the web server.

## Troubleshooting

- **An apply refuses to start and names a port.** Something else holds that
  port. Free it or pick another.
- **CDN traffic reaches your other sites.** Have the CDN send the server's
  domain as SNI.
