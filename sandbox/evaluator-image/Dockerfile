# AgentMeter Evaluator image (STEP 05-13). Network is used only at build time for the locked
# TypeScript compiler, which evaluators use for structural (AST) checks. At runtime the container
# has network none, no credentials, a read-only root and runs as a non-root user.
FROM node@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb

# Release gate (2026-11-30): upgrade Debian packages with fixed HIGH findings (PAM, zstd, zlib)
# instead of moving the pinned base image. CI fails if a fixable HIGH / CRITICAL finding remains.
RUN apt-get update  && apt-get install -y --no-install-recommends --only-upgrade libpam-modules libpam-modules-bin libpam-runtime libpam0g libzstd1 zlib1g  && rm -rf /var/lib/apt/lists/*

WORKDIR /opt/agentmeter-evaluator
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund \
 && npm cache clean --force  && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /opt/yarn-v*     /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg
# Package managers are removed after install: not needed at run time, and they carried most
# of the image-scan findings outside the Debian base (CI supply-chain job, 2026-11-28).

ENV NODE_ENV=production
USER 1000:1000
CMD ["node", "--version"]
