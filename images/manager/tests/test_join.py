import json
import shutil
import subprocess

import pytest
from dotdash_manager import Refused
from dotdash_manager.core import join
from dotdash_manager.core.roster import loads

ROSTER = ('[[group]]\nname = "g"\n'
          '[[server]]\nname = "a"\n[[relay]]\nname = "r1"\n[[relay]]\nname = "r2"\nid = "inst_2"\nkey = "RW2"\n')
# A canary's document, as join hands one at init.
DOC = {"parameters": {"dotdash_server": "a.example", "dotdash_port": "443"},
       "secrets": {"dotdash_id": "6e3c4bd2-5a4f-4b8e-9d1e-0f2a3b4c5d6e", "dotdash_short_id": "ab"}}


def make(kind="relay", doc=None, **kw):
    net = loads(ROSTER)
    m = net.find({"server": "a", "relay": "r1"}[kind])
    return join.script(m, "s3://b/net", "RWauth,mldsa65:pq", "age1me", kw.pop("recovery", "age1me"), doc, **kw)


def test_a_relay_script_is_sh_and_ends_in_its_id_and_key():
    s = make(domain="relay.example.net", credentials="kind: s3\nsecret: x\n")
    subprocess.run(["sh", "-n"], input=s, text=True, check=True)
    if shutil.which("shellcheck"):
        subprocess.run(["shellcheck", "-s", "sh", "-"], input=s, text=True, check=True)
    # It comes up idle under its name, and makes its nonce: its facts carry
    # both, and the next sync gives the servers its relay/1 line and it theirs.
    assert "--set name=r1 \\\n  --domain relay.example.net\n" in s
    assert "--recovery-recipient age1me" in s and "secret set" not in s.split("\nelse\n")[0]
    assert "morzer --product dotdash-relay secret set sync_target <<'DOTDASH_END'\nkind: s3\nsecret: x\nDOTDASH_END" in s
    assert "backup target add s3://b/net/backups/r1 --credentials sync_target" in s
    assert ("recipients list --json | grep -qF age1me || morzer --product dotdash-relay secret recipients add age1me "
            "--kind recovery") in s
    # Its objects under its own prefix, documents, row and facts as its backups.
    assert ("config set sync.target=s3://b/net/backups/r1 sync.recipient=age1me sync.enabled=true "
            "sync.authority=RWauth,mldsa65:pq || ") in s
    assert s.index("sync.enabled=true") < s.index("dotdash-relay apply") < s.index("printf 'dotdash-joined")
    # Its last line alone goes to stdout, to the manager; the rest to the terminal.
    assert "exec 3>&1 >&2\n" in s and s.rstrip().endswith(">&3")


def test_what_each_kind_needs():
    s = make("server", None, domain="a.example")
    assert "installing it needs a domain and upstreams'\nexit 1\nelse" in s and "morzer init" not in s
    s = make("server", None, domain="a.example", upstreams="socks5://u:p@h:1080\n")
    assert "--domain a.example" in s and "secret set upstreams <<'DOTDASH_END'\nsocks5://u:p@h:1080\nDOTDASH_END" in s
    # A relay needs its domain, as a server does: 0.29 has no borrowed site, and own-site is no profile to name.
    s = make()
    assert "installing it needs a domain'\nexit 1\nelse" in s and "morzer init" not in s
    s = make(domain="own.example")
    assert "--domain own.example\n" in s and "--profile" not in s and "--set site=" not in s
    with pytest.raises(Refused, match="ends the script"):
        make("server", None, domain="a.example", upstreams="x\nDOTDASH_END\n")
    assert "--set 'note=a b'" in make(doc={"parameters": {"note": "a b"}}, domain="own.example")
    canary = join.script(loads(ROSTER + '[[canary]]\nname = "c1"\nwatches = "r1"\n').find("c1"), "s3://b/net", "RWauth",
                         "age1me", "age1me", DOC)
    assert "--set dotdash_server=a.example \\\n  --set dotdash_port=443" in canary
    assert "dotdash-canary secret set dotdash_short_id <<'DOTDASH_END'\nab\nDOTDASH_END" in canary


def test_a_servers_init_turns_on_the_profiles_its_upstreams_need():
    def init(upstreams: str) -> str:
        return make("server", None, domain="a.example", upstreams=upstreams).split("morzer init")[1].split("\nmorzer")[0]

    warm = "name=isp-a warm=4 | socks5://alice:se:c@ret@203.0.113.7:1080\n"
    vpn = "# a comment\n\nopenvpn://H4sIAAAA\n"
    assert init(warm).endswith("--domain a.example \\\n  --profile warm")
    assert init(vpn).endswith("--profile openvpn")
    assert init(warm + vpn).endswith("--profile warm,openvpn")
    # Tags after the URL, the older form, read too; a password holding warm= is no tag.
    assert init("socks5://u:p@203.0.113.7:1080 warm=2\nname=vpn|openvpn://H4s").endswith("--profile warm,openvpn")
    for none in ("socks5://u:p@203.0.113.7:1080\n", "socks5://u:a|warm=1@203.0.113.7:1080\n",
                 "# warm=4 | openvpn://x\nname=home | direct\n"):
        assert "--profile" not in init(none), none


def test_a_certificate_over_acme_dns_comes_with_its_registration_in_the_script():
    doc = {"parameters": {"cert_issuer": "acme-dns"}, "secrets": {"acme_dns": '{"username": "u"}'}}
    s = make(doc=doc, domain="r1.s.example.net")
    assert "--domain r1.s.example.net \\\n  --set cert_issuer=acme-dns\n" in s
    assert "secret set acme_dns <<'DOTDASH_END'\n{\"username\": \"u\"}\nDOTDASH_END" in s.split("\nelse\n")[0]
    assert s.index("secret set acme_dns") < s.index("dotdash-relay apply")
    assert "cert_issuer" not in make(domain="r1.s.example.net")


def stand_in(tmp_path, listing: str = "", refuse: str = "", installed: bool = True, proxy: str = "") -> None:
    """A morzer that logs its calls without --product, says its row, lists
    the backup targets in listing, fails a call starting with refuse, and
    describes an installation where installed; and sops, age and docker, so
    the script finds what bootstrap.sh installs."""
    for tool in ("sops", "age", "docker"):
        (tmp_path / tool).write_text("#!/bin/sh\n")
        (tmp_path / tool).chmod(0o755)
    (tmp_path / "morzer").write_text(
        f'#!/bin/sh\n[ "$1" != --product ] || shift 2\n'
        + ('' if installed else '[ "$1 $2" != "installation describe" ] || exit 1\n')
        + (f'[ "$*" != "config get sync.proxy" ] || echo {proxy}\n' if proxy else '')
        + f'[ "$1 $2" = "installation describe" ] || echo "$*" >>{tmp_path / "calls"}\n'
        + f'[ "$1 $2" != "config apply" ] || sed "s/^/  /" >>{tmp_path / "calls"}\n'
        + (f'[ "$1 $2 $3" != "backup target list" ] || cat {listing}\n' if listing else "")
        + (f'case "$*" in "{refuse}"*) exit 1;; esac\n' if refuse else "")
        + '[ "$1 $2" != "fleet publish" ] || [ "${3:-}" != --dry-run ] || '
        'echo \'{"data": {"row": {"installation_id": "inst_7", "signing_key": "RW7="}}}\'\n')
    (tmp_path / "morzer").chmod(0o755)


def test_an_installed_machine_only_starts_following(tmp_path):
    """The script against a stand-in morzer, on a machine where the relay is
    installed already: no init, no secrets, no apply; sync on, the recovery
    recipient, and its row."""
    stand_in(tmp_path)
    s = make(domain="relay.example.net")
    r = subprocess.run(["sh"], input=s, capture_output=True, text=True, env={"PATH": f"{tmp_path}:/usr/bin:/bin"}, check=True)
    calls = (tmp_path / "calls").read_text().splitlines()
    assert not any(c.startswith(("init", "secret set", "apply")) for c in calls), calls
    assert "secret recipients add age1me --kind recovery" in calls
    assert calls[0].startswith("config set sync.target=s3://b/net/backups/r1 ") and calls[-2:] == ["fleet publish", "fleet publish --dry-run --json"]
    assert "installed here already" in r.stderr and r.stdout == "dotdash-joined r1 inst_7 RW7=\n"
    assert "config set update.check=true update.channel=oci://ghcr.io/morzecrew/dotdash/relay:stable " \
           "update.schedule=*-*-* 04:00:00 UTC" in calls and "config set update.auto_apply=true" in calls
    at = calls.index("config apply")
    assert calls[at + 1:at + 6] == ["  settings:", "    fleet.interval: 3m", "    sync.interval: 2m", "  unset:",
                                    "    settings: [fleet.schedule]"], "a relay reports every 3 minutes, on an interval"
    assert "config set fleet.heartbeat=15m" in calls, "and leaves a row that changed in nothing but its time 15 minutes"
    assert {"config set retention.attestations=500", "config set retention.attestations_remote=500"} <= set(calls)


def test_a_machine_pins_both_authority_keys_and_a_morzer_before_025_the_minisign_one(tmp_path):
    pin = "config set sync.target=s3://b/net/backups/r1 sync.recipient=age1me sync.enabled=true sync.authority="
    stand_in(tmp_path)
    r = subprocess.run(["sh"], input=make(domain="relay.example.net"), capture_output=True, text=True,
                       env={"PATH": f"{tmp_path}:/usr/bin:/bin"}, check=True)
    calls = (tmp_path / "calls").read_text().splitlines()
    assert calls[0] == pin + "RWauth,mldsa65:pq" and pin + "RWauth" not in calls and "minisign key alone" not in r.stderr
    (tmp_path / "calls").unlink()
    stand_in(tmp_path, refuse=pin + "RWauth,")
    r = subprocess.run(["sh"], input=make(domain="relay.example.net"), capture_output=True, text=True,
                       env={"PATH": f"{tmp_path}:/usr/bin:/bin"}, check=True)
    calls = (tmp_path / "calls").read_text().splitlines()
    assert calls[:2] == [pin + "RWauth,mldsa65:pq", pin + "RWauth"] and "minisign key alone" in r.stderr
    assert r.stdout == "dotdash-joined r1 inst_7 RW7=\n"


def test_a_hybrid_recovery_key_inits_hybrid_and_a_machine_on_x25519_keys_keeps_its_own(tmp_path):
    hybrid = "age1pq1" + "q" * 1952
    s = make(domain="relay.example.net", recovery=hybrid)
    assert f"--recovery-recipient {hybrid} \\\n  --suite hybrid \\\n" in s
    assert "--suite" not in make(domain="relay.example.net"), "an X25519 one, X25519 keys"
    stand_in(tmp_path, refuse="secret recipients add")
    r = subprocess.run(["sh"], input=s, capture_output=True, text=True, env={"PATH": f"{tmp_path}:/usr/bin:/bin"},
                       check=True)
    assert f"secret recipients add {hybrid} --kind recovery" in (tmp_path / "calls").read_text().splitlines()
    assert "r1's secrets don't take this recovery key" in r.stderr and "with none they die with it" in r.stderr
    assert f"migrate --to hybrid --recovery {hybrid}" in r.stderr
    assert r.stdout == "dotdash-joined r1 inst_7 RW7=\n", "and joins all the same"


def test_a_machine_of_dotdashs_bundles_trusts_its_ml_dsa_release_key_once_there_is_one(tmp_path, monkeypatch):
    assert "release trust add" not in make(domain="relay.example.net"), "none yet: nothing to trust"
    monkeypatch.setattr(join, "RELEASE_MLDSA", "mldsa65:rel")
    assert not any("release trust" in line for line in join._updates("vaultwarden", "mz")), "dotdash-utils signs its own"
    stand_in(tmp_path, refuse="release trust add")
    r = subprocess.run(["sh"], input=make(domain="relay.example.net"), capture_output=True, text=True,
                       env={"PATH": f"{tmp_path}:/usr/bin:/bin"}, check=True)
    assert "release trust add mldsa65:rel" in (tmp_path / "calls").read_text().splitlines()
    assert "trusts dotdash's minisign release key alone" in r.stderr and r.stdout == "dotdash-joined r1 inst_7 RW7=\n"


def test_a_machine_whose_morzer_refuses_unattended_updates_joins_staging_alone(tmp_path):
    """auto_apply needs a signature required, which a machine installed from
    a file may not: it says so and joins all the same."""
    stand_in(tmp_path, refuse="config set update.auto_apply")
    r = subprocess.run(["sh"], input=make(domain="relay.example.net"), capture_output=True, text=True,
                       env={"PATH": f"{tmp_path}:/usr/bin:/bin"}, check=True)
    assert "unattended updates stay off" in r.stderr and r.stdout == "dotdash-joined r1 inst_7 RW7=\n"


def test_an_update_installs_the_staged_release_and_says_so_on_stdout(tmp_path):
    stand_in(tmp_path)
    s = join.update("r1", "relay", "0.25.0")
    subprocess.run(["sh", "-n"], input=s, text=True, check=True)
    r = subprocess.run(["sh"], input=s, capture_output=True, text=True, env={"PATH": f"{tmp_path}:/usr/bin:/bin"}, check=True)
    calls = (tmp_path / "calls").read_text().splitlines()
    assert calls[:2] == ["update --stage", "update --to 0.25.0"] and r.stdout == "dotdash-updated r1 0.25.0\n"
    stand_in(tmp_path, refuse="update --to")
    r = subprocess.run(["sh"], input=s, capture_output=True, text=True, env={"PATH": f"{tmp_path}:/usr/bin:/bin"})
    assert r.returncode != 0 and r.stdout == "", "a failed update prints no marker"


def test_a_machine_morzer_has_no_installation_on_is_installed_whatever_a_failed_init_left(tmp_path):
    """morzer's own record says whether it is installed: a failed init leaves
    /etc/<product> with no installation in it, which is no reason to skip
    init. A machine lacking a tool bootstrap.sh installs gets bootstrap.sh."""
    stand_in(tmp_path, installed=False)
    (tmp_path / "etc").mkdir()
    s = make(domain="relay.example.net").replace("/etc/dotdash-relay", str(tmp_path / "etc"))
    r = subprocess.run(["sh"], input=s, capture_output=True, text=True, env={"PATH": f"{tmp_path}:/usr/bin:/bin"}, check=True)
    calls = (tmp_path / "calls").read_text().splitlines()
    assert calls[0].startswith("init --release oci://ghcr.io/morzecrew/dotdash/relay:stable") and "apply" in calls
    assert "installed here already" not in r.stderr

    # No sops on a PATH of the script's own utilities alone.
    (tmp_path / "sops").unlink()
    (tmp_path / "curl").write_text(f'#!/bin/sh\necho "$*" >>{tmp_path / "fetched"}\n')
    (tmp_path / "curl").chmod(0o755)
    utils = tmp_path / "utils"
    utils.mkdir()
    for u in ("grep", "cut", "cat", "bash"):
        (utils / u).symlink_to(shutil.which(u))
    r = subprocess.run([shutil.which("sh")], input=s, capture_output=True, text=True,
                       env={"PATH": f"{tmp_path}:{utils}"}, check=True)
    assert "join: no sops here: bootstrap.sh installs what a machine needs" in r.stderr
    assert (tmp_path / "fetched").read_text() == f"-fsSL {join.BOOTSTRAP}\n"


def test_backups_go_under_the_machines_own_prefix_and_the_root_target_goes(tmp_path):
    """morzer prunes every backup one level under a target's root, so machines
    sharing the root pruned each other's: each keeps its own prefix, and the
    root target an earlier join added is removed, its backups left in place."""
    log, listing = tmp_path / "calls", tmp_path / "targets"
    stand_in(tmp_path, str(listing))
    s = make(domain="relay.example.net")
    run = lambda: subprocess.run(["sh"], input=s, capture_output=True, text=True,
                                 env={"PATH": f"{tmp_path}:/usr/bin:/bin"}, check=True)
    targets = lambda: [c for c in log.read_text().splitlines() if c.startswith("backup target ") and "list" not in c]

    listing.write_text(json.dumps({"data": [{"url": "s3://b/net", "reachable": True}]}, indent=2))
    run()
    assert targets() == ["backup target add s3://b/net/backups/r1", "backup target remove s3://b/net"]

    log.unlink()
    listing.write_text(json.dumps({"data": [{"url": "s3://b/net/backups/r1", "reachable": True}]}, indent=2))
    run()
    assert targets() == [], "run again, it adds nor removes anything"


def test_the_mirror_is_a_second_backup_target_added_once_and_never_in_the_way(tmp_path):
    """Under the same prefix, with a credential secret of its own, so the
    first's stays; sync stays on the first. A mirror that doesn't answer is
    said, and the machine joins all the same."""
    log, listing = tmp_path / "calls", tmp_path / "targets"
    stand_in(tmp_path, str(listing))
    s = make(domain="relay.example.net", credentials="secret: first\n", mirror="s3://m/net",
             mirror_credentials="secret: second\n")
    assert "secret set sync_target <<'DOTDASH_END'\nsecret: first\n" in s
    assert "secret set backup_mirror <<'DOTDASH_END'\nsecret: second\n" in s
    assert "sync.target=s3://b/net/backups/r1 " in s and "sync.target=s3://m" not in s
    run = lambda: subprocess.run(["sh"], input=s, capture_output=True, text=True,
                                 env={"PATH": f"{tmp_path}:/usr/bin:/bin"}, check=True)
    targets = lambda: [c for c in log.read_text().splitlines() if c.startswith("backup target ") and "list" not in c]

    listing.write_text(json.dumps({"data": [{"url": "s3://b/net/backups/r1"}]}))
    run()
    assert targets() == ["backup target add s3://m/net/backups/r1 --credentials backup_mirror"]

    log.unlink()
    listing.write_text(json.dumps({"data": [{"url": "s3://b/net/backups/r1"}, {"url": "s3://m/net/backups/r1"}]}))
    run()
    assert targets() == [], "run again, it adds it once"

    stand_in(tmp_path, str(listing), refuse="backup target add s3://m/")
    listing.write_text(json.dumps({"data": [{"url": "s3://b/net/backups/r1"}]}))
    r = run()
    assert "the mirror s3://m/net/backups/r1 did not answer" in r.stderr and r.stdout == "dotdash-joined r1 inst_7 RW7=\n"
    assert "backup_mirror" not in make(domain="relay.example.net"), "no mirror, no second target"
    assert join.unmirror("r1", "relay", "s3://m/net") == \
        "sudo morzer --product dotdash-relay backup target remove s3://m/net/backups/r1"


def test_the_script_prints_the_row_it_published(tmp_path):
    """The script's last two lines, against a stand-in morzer."""
    bin_ = tmp_path / "morzer"
    bin_.write_text('#!/bin/sh\nprintf \'{\\n  "data": {"row": {"installation_id": "inst_01ab",\\n "signing_key": "RWQabc+/="}}}\\n\'\n')
    bin_.chmod(0o755)
    tail = "\n".join(["exec 3>&1", *make(domain="own.example").splitlines()[-3:]])
    out = subprocess.run(["sh", "-c", tail], capture_output=True, text=True, env={"PATH": f"{tmp_path}:/usr/bin:/bin"}, check=True).stdout
    assert join.marker(out, "r1") == ("inst_01ab", "RWQabc+/=")


def test_marker():
    assert join.marker("Applying…\n", "r1") is None
    for line, says in [("dotdash-joined r2 inst_1 RW1", "another machine"), ("dotdash-joined r1 inst_1", "incomplete"),
                       ("dotdash-joined r1  ", "incomplete"), ("dotdash-joined r1 nope RW1", "no installation id")]:
        with pytest.raises(Refused, match=says):
            join.marker(line, "r1")


def test_a_release_turns_sync_off_and_says_so_on_stdout(tmp_path):
    stand_in(tmp_path)
    s = join.release("r1", "relay")
    subprocess.run(["sh", "-n"], input=s, text=True, check=True)
    r = subprocess.run(["sh"], input=s, capture_output=True, text=True, env={"PATH": f"{tmp_path}:/usr/bin:/bin"}, check=True)
    assert (tmp_path / "calls").read_text() == "config set sync.enabled=false\n"
    assert r.stdout == "dotdash-released r1\n" and "keeps what it applied" in r.stderr


def test_joined_finds_the_marker_or_refuses():
    assert join.joined("Applying…\ndotdash-joined r1 inst_1 RW1=\n", "r1") == ("inst_1", "RW1=")
    with pytest.raises(Refused, match="stopped before its last line"):
        join.joined("Applying…\nError: boom\n", "r1")


def test_a_relay_syncs_through_its_tunnel_and_back_directly(tmp_path):
    """on: each backup target again with the tunnel as its proxy, then
    sync.proxy; a target the tunnel doesn't reach stays direct and sync.proxy
    unset. off or waits: undone where its own tunnel was set, never a proxy
    set by hand. None: nothing, as for a server or canary."""
    run = lambda s: subprocess.run(["sh"], input=s, capture_output=True, text=True,
                                   env={"PATH": f"{tmp_path}:/usr/bin:/bin"}, check=True)
    t, p = "s3://b/net/backups/r1", join.TUNNEL
    s = make(domain="relay.example.net", tunnel="on", mirror="s3://m/net")
    subprocess.run(["sh", "-n"], input=s, text=True, check=True)
    if shutil.which("shellcheck"):
        subprocess.run(["shellcheck", "-s", "sh", "-"], input=s, text=True, check=True)
    stand_in(tmp_path)
    r = run(s)
    calls = (tmp_path / "calls").read_text().splitlines()
    assert [c for c in calls if t in c][-2:] == [f"backup target remove {t}", f"backup target add {t} --proxy {p}"]
    assert f"backup target add s3://m/net/backups/r1 --proxy {p}" in calls and f"config set sync.proxy={p}" in calls
    assert "through its own tunnel" in r.stderr and r.stdout == "dotdash-joined r1 inst_7 RW7=\n"

    (tmp_path / "calls").unlink()
    stand_in(tmp_path, refuse=f"backup target add {t} --proxy")
    r = run(s)
    calls = (tmp_path / "calls").read_text().splitlines()
    assert f"config set sync.proxy={p}" not in calls and calls.count(f"backup target add {t}") >= 1
    assert f"{t} did not answer: it stays direct" in r.stderr

    for state, says in [("off", "directly again"), ("waits", "once it has a live group")]:
        (tmp_path / "calls").unlink()
        stand_in(tmp_path, proxy=p)
        r = run(make(domain="relay.example.net", tunnel=state))
        calls = (tmp_path / "calls").read_text().splitlines()
        assert "config unset sync.proxy" in calls and f"backup target add {t}" in calls and says in r.stderr
    (tmp_path / "calls").unlink()
    stand_in(tmp_path, proxy="socks5h://127.0.0.1:1080")
    run(make(domain="relay.example.net", tunnel="off"))
    assert "config unset sync.proxy" not in (tmp_path / "calls").read_text(), "a proxy set by hand stays"
    assert "sync.proxy" not in make(domain="relay.example.net")


def test_a_ticket_lets_the_manager_hold_or_name_the_release_and_an_old_morzer_goes_on(tmp_path):
    s = make(domain="relay.example.net")
    assert s.index("update.auto_apply=true") < s.index("config set sync.allow_release=gated")
    assert "sync.allow_release=gated" in join.takeover("r1", "relay", "true", "s3://b", "RW", "age1me", "age1me")
    stand_in(tmp_path, refuse="config set sync.allow_release")
    r = subprocess.run(["sh"], input=s, capture_output=True, text=True, env={"PATH": f"{tmp_path}:/usr/bin:/bin"}, check=True)
    assert "can't hold or name this machine's release" in r.stderr and r.stdout == "dotdash-joined r1 inst_7 RW7=\n"


def test_a_renamed_machine_stays_in_the_folder_it_joined_under():
    """Its sync.target, backup targets and own credential name that folder, so
    a rename changes nothing on it: taken over again or installed, it stays."""
    net = loads(ROSTER.replace('name = "r1"', 'name = "edge"\nfolder = "r1"\nlink_name = "shown"'))
    s = join.script(net.find("edge"), "s3://b/net", "RWauth", "age1me", "age1me", None,
                    domain="s.example", mirror="s3://m/net", tunnel="on")
    assert "sync.target=s3://b/net/backups/r1 " in s and "backup target add s3://m/net/backups/r1" in s
    assert "backups/edge" not in s and "--set name=shown " in s
    t = join.takeover("edge", "relay", "echo read", "s3://b/net", "RWauth", "age1me", "age1me", folder="r1")
    assert "sync.target=s3://b/net/backups/r1 " in t and "backups/edge" not in t
