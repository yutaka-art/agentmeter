# AgentMeter Agent Worker image (STEP 05-05c).
# Build-time network is used only for Debian packages and the locked npm dependencies.
# No credential is ever passed as a build arg, env or file; runtime input arrives on stdin.
FROM node@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb

# IMP-048: CA certificates and OpenSSL are required for SDK authentication (STEP 05-01 finding).
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates openssl \
 && update-ca-certificates \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /opt/agentmeter-worker
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund \
 && npm cache clean --force
COPY worker.mjs coding.mjs ./

# Non-secret runtime configuration only. HOME and the runtime directory live on the tmpfs.
ENV HOME=/tmp/agentmeter-home \
    COPILOT_SDK_DEFAULT_CONNECTION=stdio \
    NODE_ENV=production

USER 1000:1000
CMD ["node", "/opt/agentmeter-worker/worker.mjs"]
