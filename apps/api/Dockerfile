FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json* tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/

RUN npm ci --workspace=@deropay/shared --workspace=@deropay/api --include-workspace-root=false || npm install

COPY packages/shared packages/shared
COPY apps/api apps/api

RUN npm run build:shared && npm run build:api

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

RUN addgroup -S deropay && adduser -S deropay -G deropay

COPY --from=builder /app/package.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/packages/shared/package.json ./packages/shared/
COPY --from=builder /app/apps/api/dist ./apps/api/dist
COPY --from=builder /app/apps/api/src/database/migrations ./apps/api/dist/database/migrations
COPY --from=builder /app/apps/api/package.json ./apps/api/

USER deropay
EXPOSE 4000

HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=5 \
  CMD wget -qO- http://localhost:4000/api/v1/health || exit 1

CMD ["sh", "-c", "node apps/api/dist/database/run-migrations.js && if [ \"$ALLOW_DEMO_SEED\" = \"true\" ]; then node apps/api/dist/database/seeds/dev-demo-seed.js; fi && node apps/api/dist/main.js"]
