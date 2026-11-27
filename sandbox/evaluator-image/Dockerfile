# AgentMeter Evaluator image (STEP 05-13). Network is used only at build time for the locked
# TypeScript compiler, which evaluators use for structural (AST) checks. At runtime the container
# has network none, no credentials, a read-only root and runs as a non-root user.
FROM node@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb

WORKDIR /opt/agentmeter-evaluator
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund \
 && npm cache clean --force

ENV NODE_ENV=production
USER 1000:1000
CMD ["node", "--version"]
