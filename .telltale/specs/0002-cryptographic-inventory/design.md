# Spec 0002 — Cryptographic inventory

- **Status:** 🚧 In progress. P1 (the reference page) shipped 2026-12-13 in #617 and P3 (follow-ups) in #633 with bundle-ci #56; P2 (the rig check) remains, and row 4's release key waits for the owner's keys.
- **Scope:** A reference page stating, for every leg dotdash carries traffic
  or control data over and every store it keeps, the protection in use and
  whether it is post-quantum, hybrid or classical; a rig test that turns the
  inferred key-exchange groups into checked ones; and the post-quantum gaps,
  each as a decision for a later change. Touches `pages/docs/reference/`,
  a server smoke stage, and, for the follow-ups, the manager's authority key
  and recovery kit. No contract changes in P1–P2. Not in scope: replacing
  primitives the upstream projects choose (Xray, Caddy, OpenVPN, age).
- **Related:** [server template](../../../bundles/server/templates/xray.json.tmpl),
  [relay template](../../../bundles/relay/templates/xray.json.tmpl),
  [entrypoint main.go](https://github.com/morzecrew/platform-images/blob/main/images/xray/entrypoint/main.go),
  [hysteria2.go](https://github.com/morzecrew/platform-images/blob/main/images/xray/entrypoint/hysteria2.go),
  [core/keys.py](../../../images/manager/src/dotdash_manager/core/keys.py), [adapters/age.py](../../../images/manager/src/dotdash_manager/adapters/age.py),
  spec 0004

---

## 1. Summary

Operators get one page that answers "what protects this leg, and would a
recorded capture survive a future quantum computer?", checked by the rig
where it can be. Four gaps get decisions: the manager's authority signs with
Ed25519 only, releases carry minisign only, the recovery kit refuses hybrid
age keys, and REALITY's authentication is classical.

## 2. Motivation

The answers exist only in code spread over three repositories, and some are
inferences: REALITY's key exchange is hybrid only because its target, the
local Caddy, prefers `X25519MLKEM768` by default. A user asking whether
traffic recorded today is safe later cannot find out without reading
templates.

## 3. Current state

**Traffic**

- **Every VLESS inbound** (REALITY + Vision on TCP 443, XHTTP, XHTTP +
  REALITY, mKCP, XDNS) carries VLESS Encryption: the server's
  `mlkem768x25519plus.native.600s.<seed>`, the client's
  `mlkem768x25519plus.native.0rtt.<key>`, from `vless_seed` (a 64-byte
  ML-KEM-768 seed). Hybrid. With `0rtt`, forward secrecy is per ticket, up
  to 600 s, not per connection.
- **REALITY:** authentication by X25519 (`reality_key`), classical; the
  key exchange is the target's choice, Caddy's default (hybrid, inferred).
  No `mldsa65Seed` is set. Links set
  `fp=chrome&support-x25519mlkem768=true`.
- **XHTTP over TLS:** Caddy ends TLS with the site's ACME certificate; no
  curves set, so its default applies (hybrid, inferred).
- **mKCP:** AES-128-GCM under `kcp_seed`, plus VLESS Encryption. **XDNS:**
  VLESS Encryption only.
- **Hysteria2:** no VLESS layer. QUIC TLS 1.3, Go's default key exchange
  (hybrid, inferred); certificate ACME or `$selfSigned` (ECDSA P-256 from
  HKDF-SHA256 over a seed, pinned by SHA-256 of its DER).
- **OpenFlux:** a pre-shared 24-byte key, scrypt, AES-256-GCM, no forward
  secrecy; WebRTC carriers on DTLS 1.2.
- **Relays** end the client's connection fully, then open a new VLESS leg
  with REALITY and the server's VLESS Encryption. Chained relays use REALITY
  or XHTTP over TLS.
- **CDN to origin:** HTTPS to the server's Caddy; to a relay, HTTPS or the
  `http_origin` door (plain HTTP on 8091, IP-allowlisted), where VLESS
  Encryption is the only protection.
- **Upstreams:** `socks5://` and `http://` are plaintext, credentials
  included; `socks5+tls://` and `https://` use Xray's default TLS;
  `wireguard://` is Noise IK over X25519; `openvpn://` negotiates with the
  third-party server.

**Control data and stores**

- **Desired state:** age ciphertext plus a minisign (Ed25519) signature;
  morzer also checks an ML-DSA-65 `.sigs` when `sync.authority` pins an
  ML-DSA key. The manager's authority key is minisign only (core/keys.py).
- **Releases:** bundle-ci signs with minisign only; morzer can verify
  ML-DSA-65 and ML-DSA-87 signatures.
- **Secrets and backups:** age, X25519 unless installed with
  `--suite hybrid`.
- **Manager:** the vault opens with Argon2id (256 MiB, t=3, p=4); the
  recovery kit and facts identity are age X25519 only, and
  `adapters/age.py` refuses `age1pq` recipients.
- **Subscriptions:** HTTPS, unsigned (spec 0004).

## 4. Goals / Non-goals

**Goals**

- One reference page, true to the code, with every inferred cell checked by
  the rig or marked inferred.
- A decision for each post-quantum gap.

**Non-goals**

- Changing what Xray, Caddy, OpenVPN or age negotiate by default.
- Certifying anything: the page states configuration, not a security proof.

## 5. Design

### 5.1 Reference page (P1)

`pages/docs/reference/cryptography.md`, linked from the reference index,
with two tables: legs (leg, outer protection, inner protection, key
exchange, authentication, forward secrecy) and stores (store, encryption,
signature). Each cell says post-quantum, hybrid or classical. Inferred cells
are marked until P2 checks them. A short section says what "harvest now,
decrypt later" reaches: legs whose key exchange is classical (WireGuard
upstreams, OpenFlux, plaintext upstreams).

### 5.2 Rig check (P2)

A server smoke stage records the negotiated group of the TLS handshakes it
can observe and asserts `X25519MLKEM768` for: the XHTTP site on 443 (a
TLS client offering hybrid first), the REALITY target as reached through
the REALITY inbound, and Hysteria2's QUIC. A mismatch fails the stage,
naming the leg and the group found. The page's "inferred" marks then go.

### 5.3 Follow-ups (P3)

Each is one row below; each is its own change when taken.

## 6. Tests

§5.2 is the test for P1's claims. The page is reviewed against the code
paths named in §3 when it lands.

## 7. Out of scope

- **Hysteria2 inner encryption:** the protocol has no VLESS layer; its
  protection is QUIC TLS.
- **OpenFlux forward secrecy:** OpenFlux's protocol, upstream of dotdash.
- **Plaintext upstreams:** supported for providers that offer nothing else;
  the page says so and recommends `socks5+tls://` or `https://`.

## 8. Risks

- An upstream default changes (Caddy or Go drops hybrid first): P2 catches
  it on the next run.

## 9. Decisions

The decision rows are in [decisions.yaml](decisions.yaml).

## 10. Phasing

- **P1 — Page.** §5.1. Row 1.
- **P2 — Rig check.** §5.2. Row 2.
- **P3 — Follow-ups.** Rows 3–6, each separately.
