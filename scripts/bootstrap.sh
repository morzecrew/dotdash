#!/usr/bin/env bash
# Prepares a fresh Debian or Ubuntu server for dotdash: Docker and Compose from
# Docker's own repository, sops, age, zstd, minisign and qrencode, morzer, SSH
# that takes keys only, unattended security updates, and a clock kept in step.
# Run again, it redoes nothing that is already done.
#
#   curl -fsSLO https://morzecrew.github.io/dotdash/bootstrap.sh
#   less bootstrap.sh && sudo bash bootstrap.sh [--volatile-logs]
#
# --volatile-logs keeps the system journal in memory alone, so a machine
# powered off keeps none of it, SSH logins' addresses included.
#
# The site serves the copy from the newest release (docs-release.yml).
#
# It leaves the firewall alone: Docker's published ports bypass ufw and
# firewalld anyway, and an SSH port guessed wrong would lock you out.
set -euo pipefail

say() { printf 'bootstrap: %s\n' "$*"; }
die() {
	printf 'bootstrap: %s\n' "$*" >&2
	exit 1
}

# Ahead of the first `declare -A`, which a Mac's own bash 3.2 fails on.
[ "$(uname -s)" = Linux ] || die "Debian or Ubuntu only. On a Mac, follow https://morzecrew.github.io/dotdash/latest/guides/client/mac/"

# Renovate bumps MORZER_VERSION (renovate.json); SOPS_VERSION, MINISIGN_VERSION,
# the installer's commit and their sums by hand.
MORZER_VERSION=0.29.0
# morzer's install.sh at the v0.18.0 tag's commit. It installs any version, and
# checks that release's archive against morzer's minisign key, which it carries.
MORZER_INSTALL_COMMIT=ab214a0fb9514af8e9853d7eb0f739ffbf9eaa7f
MORZER_INSTALL_SHA256=e282c8dbe1137a6cd6bdfdf9c68f457d532223d3df1b0b0634da48e58756ab7e
# Docker's apt key, as download.docker.com documents it. apt trusts every key in
# the file, so it must hold this one alone.
DOCKER_KEY_FINGERPRINT=9DC858229FC7DD38854AE2D88D81803C0EBFCD88
SOPS_VERSION=3.13.3
declare -A SOPS_SHA256=(
	[amd64]=e5bec3346a873ae91d871550f3e698c1aad962aff462a080e40f25fde17fef6b
	[arm64]=53b0abacd38ef1b12a66d6c100956691b9cefce018d91f81e73ddf7438b94d77
)
# Where the distribution has none (Debian 11, Ubuntu 22.04): minisign's own
# static build, one archive for both architectures, its signature checked
# against minisign's key when this sum was taken.
MINISIGN_VERSION=0.12
MINISIGN_SHA256=9a599b48ba6eb7b1e80f12f36b94ceca7c00b7a5173c95c3efc88d9822957e73
declare -A MINISIGN_ARCH=([amd64]=x86_64 [arm64]=aarch64)

volatile=false
for a in "$@"; do
	case ${a} in
	--volatile-logs) volatile=true ;;
	*) die "unknown option ${a}: the one option is --volatile-logs" ;;
	esac
done

[ "$(id -u)" -eq 0 ] || die "run it as root: sudo bash $0"
# shellcheck source=/dev/null
. /etc/os-release
case ${ID} in debian | ubuntu) ;; *) die "Debian or Ubuntu only, not ${ID}" ;; esac
arch=$(dpkg --print-architecture)
[ -n "${SOPS_SHA256[${arch}]:-}" ] || die "amd64 or arm64 only, not ${arch}"
tmp=$(mktemp -d)
trap 'rm -rf "${tmp}"' EXIT

export DEBIAN_FRONTEND=noninteractive
say "packages"
apt-get update -qq
apt-get install -y -qq ca-certificates curl gnupg zstd age qrencode unattended-upgrades >/dev/null
if command -v minisign >/dev/null; then
	:
elif apt-cache show minisign >/dev/null 2>&1; then
	apt-get install -y -qq minisign >/dev/null
else
	say "minisign ${MINISIGN_VERSION}, as ${PRETTY_NAME} has none"
	curl -fsSL -o "${tmp}/minisign.tar.gz" \
		"https://github.com/jedisct1/minisign/releases/download/${MINISIGN_VERSION}/minisign-${MINISIGN_VERSION}-linux.tar.gz"
	echo "${MINISIGN_SHA256}  ${tmp}/minisign.tar.gz" | sha256sum -c --quiet
	tar --warning=no-unknown-keyword -xzf "${tmp}/minisign.tar.gz" -C "${tmp}" "minisign-linux/${MINISIGN_ARCH[${arch}]}/minisign"
	install -m 0755 "${tmp}/minisign-linux/${MINISIGN_ARCH[${arch}]}/minisign" /usr/local/bin/minisign
fi

# The distribution's docker.io is older than the Docker 28 and Compose 2.35
# dotdash requires.
if ! docker compose version >/dev/null 2>&1; then
	say "Docker, from download.docker.com"
	curl -fsSL "https://download.docker.com/linux/${ID}/gpg" -o "${tmp}/docker.asc"
	# The fingerprint of each primary key in the file, one per line.
	fprs=$(GNUPGHOME=${tmp} gpg --quiet --show-keys --with-colons "${tmp}/docker.asc" | awk -F: '$1 == "pub" {p = 1} $1 == "fpr" && p {print $10; p = 0}')
	[ "${fprs}" = "${DOCKER_KEY_FINGERPRINT}" ] || die "download.docker.com's key is not ${DOCKER_KEY_FINGERPRINT}"
	install -m 0755 -d /etc/apt/keyrings
	install -m 0644 "${tmp}/docker.asc" /etc/apt/keyrings/docker.asc
	echo "deb [arch=${arch} signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/${ID} ${VERSION_CODENAME} stable" \
		>/etc/apt/sources.list.d/docker.list
	apt-get update -qq
	apt-get install -y -qq docker-ce docker-ce-cli containerd.io docker-compose-plugin >/dev/null
fi
systemctl enable --now docker >/dev/null

if ! sops --version 2>/dev/null | grep -q "^sops ${SOPS_VERSION}"; then
	say "sops ${SOPS_VERSION}"
	curl -fsSL -o "${tmp}/sops" "https://github.com/getsops/sops/releases/download/v${SOPS_VERSION}/sops-v${SOPS_VERSION}.linux.${arch}"
	echo "${SOPS_SHA256[${arch}]}  ${tmp}/sops" | sha256sum -c --quiet
	install -m 0755 "${tmp}/sops" /usr/local/bin/sops
fi

# Never older: `morzer self-update` may have moved past this, and an older
# manager refuses a machine a newer one has run on. None yet fails the
# pipeline, which pipefail would make fatal.
have=$(morzer --version 2>/dev/null | awk '{print $NF}' || true)
if [ "$(printf '%s\n' "${MORZER_VERSION}" "${have:-0}" | sort -V | head -1)" != "${MORZER_VERSION}" ]; then
	say "morzer ${MORZER_VERSION}"
	curl -fsSL -o "${tmp}/install.sh" "https://raw.githubusercontent.com/morzecrew/morzer/${MORZER_INSTALL_COMMIT}/install.sh"
	echo "${MORZER_INSTALL_SHA256}  ${tmp}/install.sh" | sha256sum -c --quiet
	sh "${tmp}/install.sh" --version "${MORZER_VERSION}" --dir /usr/local/bin --require-signature \
		--no-modify-path --no-completions >/dev/null
fi

cat >/etc/apt/apt.conf.d/20auto-upgrades <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
EOF

# A clock kept in step: certificates and morzer's signatures check it, and a
# REALITY inbound with maxTimeDiff turns away every device once this machine
# drifts past it. The distribution's daemon where one runs, else timesyncd.
if ! systemctl is-active --quiet chrony chronyd ntpsec ntp systemd-timesyncd 2>/dev/null; then
	say "time sync: systemd-timesyncd"
	apt-get install -y -qq systemd-timesyncd >/dev/null
	systemctl enable --now systemd-timesyncd >/dev/null 2>&1
fi
timedatectl set-ntp true 2>/dev/null || true

# Keys only, but never on a machine nobody could then log in to. sshd keeps the
# first value it reads, and this file sorts before cloud-init's 50-.
if command -v sshd >/dev/null; then
	keys=$(cat /root/.ssh/authorized_keys /home/*/.ssh/authorized_keys 2>/dev/null | grep -c -E '^(ssh-|ecdsa-|sk-)' || true)
	if [ "${keys}" -gt 0 ]; then
		say "SSH: keys only"
		install -d /etc/ssh/sshd_config.d
		cat >/etc/ssh/sshd_config.d/10-dotdash.conf <<'EOF'
# bootstrap.sh: keys only.
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin prohibit-password
EOF
		install -d -m 0755 /run/sshd # sshd -t wants it; ssh.service makes it when it starts
		sshd -t
		# A no-op while sshd is not running, as under Ubuntu's socket activation.
		systemctl try-reload-or-restart ssh.service 2>/dev/null || systemctl try-reload-or-restart sshd.service
	else
		say "SSH: no authorized key on this machine, so password login stays on; add one and run this again"
	fi
fi

if ${volatile}; then
	say "the journal: in memory alone"
	install -d /etc/systemd/journald.conf.d
	cat >/etc/systemd/journald.conf.d/10-dotdash.conf <<'EOF'
# bootstrap.sh --volatile-logs: the journal in memory alone, at most 64 MB.
# What is already in /var/log/journal stays until it is deleted.
[Journal]
Storage=volatile
RuntimeMaxUse=64M
EOF
	systemctl restart systemd-journald
fi

say "done: $(docker --version | cut -d, -f1), compose $(docker compose version --short), $(sops --version | head -1), $(morzer --version)"
say "next: DNS, then the Deploy step of Install at https://morzecrew.github.io/dotdash/"
