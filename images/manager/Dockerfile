# dotdash-manager: the service, its built web UI, and the morzer and age it
# runs, on a slim Python 3.13 (forze's floor). Every base is pinned by digest.
# Built from manager/ (the context) by the manager-release workflow on a
# release tag, and by the manager workflow's image job on a pull request.
#
# It runs as an unprivileged user on a read-only root, its data in /data and
# nothing written elsewhere but /tmp; bundles/manager/compose/compose.yaml says
# how (network_mode: host, the service bound to 127.0.0.1 alone).

# The morzer it publishes and reads facts with, as the workflows rehearse with.
ARG MORZER_VERSION=0.26.0
# The age it makes and opens hybrid (age1pq1) keys with: 1.3 and later.
ARG AGE_VERSION=1.4.0

FROM docker.io/library/node:26-alpine@sha256:6bd9ab43c0ec0190ca7b2d193906cb8b7edf6e7f4afa43ddeccd6452710bffb5 AS web
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web/ ./
RUN npm run build

FROM docker.io/library/python:3.15-slim@sha256:08a4c22c92b79ec821a7ad49768480039ee5b7accac3955228e75366e30abc8e AS app
COPY --from=ghcr.io/astral-sh/uv:0.13.10@sha256:a3ea1357342c1a4bf9a0c53a3deb1b55379aefa037338d8113d5771efa01774f /uv /usr/local/bin/uv
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never UV_PROJECT_ENVIRONMENT=/app/venv
WORKDIR /src
COPY pyproject.toml uv.lock README.md ./
RUN uv sync --locked --no-dev --no-install-project
COPY src/ src/
RUN uv sync --locked --no-dev --no-editable

# morzer by its release's minisign signature, as bundle-ci's tools.sh fetches it.
FROM docker.io/library/python:3.15-slim@sha256:08a4c22c92b79ec821a7ad49768480039ee5b7accac3955228e75366e30abc8e AS morzer
ARG MORZER_VERSION TARGETARCH
# `morzer.pub` at the root of morzecrew/morzer, as its install.sh carries it.
ARG MORZER_PUBKEY=RWRS3ZHbN8tEYuF9Se2e+JzQMiUCoLbABbJtzSxBThI/U4Bhw+AR+IbQ
RUN apt-get update -qq && apt-get install -y -qq --no-install-recommends ca-certificates curl minisign zstd >/dev/null
WORKDIR /morzer
RUN set -eu; base=https://github.com/morzecrew/morzer/releases/download/v${MORZER_VERSION}; \
    tarball=morzer_${MORZER_VERSION}_linux_${TARGETARCH:-amd64}.tar.zst; \
    for f in "${tarball}" SHA256SUMS SHA256SUMS.minisig; do \
      curl -fsSL --retry 3 --retry-all-errors -o "${f}" "${base}/${f}"; done; \
    minisign -Vm SHA256SUMS -P "${MORZER_PUBKEY}"; \
    grep " ${tarball}\$" SHA256SUMS | sha256sum -c -; \
    tar --zstd -xf "${tarball}" morzer; ./morzer --version

# age and age-keygen from age's release, by the sha256 GitHub lists for each
# archive (bump the two with AGE_VERSION). Debian's 1.2 has no hybrid keys.
FROM docker.io/library/python:3.15-slim@sha256:08a4c22c92b79ec821a7ad49768480039ee5b7accac3955228e75366e30abc8e AS age
ARG AGE_VERSION TARGETARCH
ARG AGE_SHA256_AMD64=63d2f666efd5456eff86c956449ecb322f2b6eb6c5a5af4714ebb318650867cd
ARG AGE_SHA256_ARM64=2d6f8a8c3eb30f365103993601a71fce71e57eeccf6a4c43c42192f899eab436
RUN apt-get update -qq && apt-get install -y -qq --no-install-recommends ca-certificates curl >/dev/null
WORKDIR /age
RUN set -eu; arch=${TARGETARCH:-amd64}; \
    case "${arch}" in amd64) sum=${AGE_SHA256_AMD64} ;; arm64) sum=${AGE_SHA256_ARM64} ;; *) exit 1 ;; esac; \
    curl -fsSL --retry 3 --retry-all-errors -o age.tar.gz \
      "https://github.com/FiloSottile/age/releases/download/v${AGE_VERSION}/age-v${AGE_VERSION}-linux-${arch}.tar.gz"; \
    echo "${sum}  age.tar.gz" | sha256sum -c -; \
    tar -xzf age.tar.gz --strip-components=1 age/age age/age-keygen; ./age --version

FROM docker.io/library/python:3.15-slim@sha256:08a4c22c92b79ec821a7ad49768480039ee5b7accac3955228e75366e30abc8e
# The dotdash release it is built for, which the service says it runs.
ARG VERSION=0.0.0
LABEL org.opencontainers.image.title=dotdash-manager \
      org.opencontainers.image.description="The dotdash manager: a local service with a web UI that runs a dotdash network" \
      org.opencontainers.image.source=https://github.com/morzecrew/dotdash \
      org.opencontainers.image.licenses=MIT \
      org.opencontainers.image.version=$VERSION
RUN useradd --system --uid 10001 --home-dir /data --shell /usr/sbin/nologin manager \
    && install -d -m 0700 -o manager -g manager /data
COPY --from=morzer /morzer/morzer /usr/local/bin/morzer
# age and age-keygen, for the facts' identity and the recovery kit.
COPY --from=age /age/age /age/age-keygen /usr/local/bin/
COPY --from=app /app/venv /app/venv
COPY --from=web /web/dist /app/web
ENV PATH=/app/venv/bin:$PATH HOME=/tmp PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 \
    DOTDASH_MANAGER_VERSION=$VERSION
USER 10001:10001
# Bound to 127.0.0.1 alone, as the service always is: run it on the host's network.
ENTRYPOINT ["dotdash-manager", "serve", "--data", "/data", "--web", "/app/web"]
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
    CMD ["python", "-c", "import http.client as h; c = h.HTTPConnection('127.0.0.1', 8470, timeout=4); c.request('GET', '/api/status', headers={'Host': 'localhost:8470'}); exit(c.getresponse().status != 200)"]
