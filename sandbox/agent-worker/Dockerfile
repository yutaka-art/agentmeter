# AgentMeter Agent Worker image (STEP 05-05c).
# Build-time network is used only for Debian packages and the locked npm dependencies.
# No credential is ever passed as a build arg, env or file; runtime input arrives on stdin.
FROM node@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb

# Release gate (2026-11-30): upgrade Debian packages with fixed HIGH findings (PAM, zstd, zlib)
# instead of moving the pinned base image. CI fails if a fixable HIGH / CRITICAL finding remains.
RUN apt-get update  && apt-get install -y --no-install-recommends --only-upgrade libpam-modules libpam-modules-bin libpam-runtime libpam0g libzstd1 zlib1g  && rm -rf /var/lib/apt/lists/*

# IMP-048: CA certificates and OpenSSL are required for SDK authentication (STEP 05-01 finding).
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates openssl \
 && update-ca-certificates \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /opt/agentmeter-worker
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund \
 && npm cache clean --force  && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /opt/yarn-v*     /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg
# Package managers are removed after install: not needed at run time, and they carried most
# of the image-scan findings outside the Debian base (CI supply-chain job, 2026-11-28).
COPY worker.mjs coding.mjs ./

# Non-secret runtime configuration only. HOME and the runtime directory live on the tmpfs.
ENV HOME=/tmp/agentmeter-home \
    COPILOT_SDK_DEFAULT_CONNECTION=stdio \
    NODE_ENV=production

USER 1000:1000
CMD ["node", "/opt/agentmeter-worker/worker.mjs"]
