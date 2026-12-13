#!/usr/bin/env bash
# age and age-keygen from age's release, at the version and amd64 sha256 the
# manager image pins (images/manager/Dockerfile), first on PATH for the job's
# next steps. The runners' own age, Ubuntu's 1.2, has no hybrid keys.
set -euo pipefail
arg() { sed -n "s/^ARG $1=//p" images/manager/Dockerfile; }
version=$(arg AGE_VERSION)
sum=$(arg AGE_SHA256_AMD64)
dir=$(mktemp -d)
curl -fsSL --retry 3 --retry-all-errors -o "${dir}/age.tar.gz" \
	"https://github.com/FiloSottile/age/releases/download/v${version}/age-v${version}-linux-amd64.tar.gz"
echo "${sum}  ${dir}/age.tar.gz" | sha256sum -c -
install -d "${dir}/bin"
tar -xzf "${dir}/age.tar.gz" -C "${dir}/bin" --strip-components=1 age/age age/age-keygen
"${dir}/bin/age" --version
echo "${dir}/bin" >>"${GITHUB_PATH}"
