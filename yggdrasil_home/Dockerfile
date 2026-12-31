# Steg 1: Bygg React/TypeScript-frontend
FROM node:22-alpine AS builder
WORKDIR /build

COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci

COPY frontend/ ./
RUN npm run build

# Steg 2: Android-appen for veggpanelet, hentet fra GitHub Releases og låst med SHA-256
FROM node:22-alpine AS wallpanel
WORKDIR /build
COPY wallpanel.json server/wallpanel.mjs ./
RUN node wallpanel.mjs wallpanel.json out

# Steg 3: Lettvekts produksjonsserver for HAOS (statisk frontend + /data synk + HAOS WS-bro)
FROM node:22-alpine AS runtime
WORKDIR /app
RUN apk add --no-cache openssl

COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev

COPY server/index.mjs server/access.mjs server/charging.mjs server/devices.mjs server/haUsers.mjs server/haRequest.mjs server/lanAddress.mjs server/userAccess.mjs server/viewLocks.mjs server/wallpanel.mjs server/storage.mjs server/tablet.mjs server/certificates.mjs server/vanaheimStorage.mjs server/vanaheimDeploy.mjs server/energyEngine.mjs server/history.mjs server/recovery.mjs server/wsPolicy.mjs ./
COPY --from=builder /build/dist ./public
COPY --from=wallpanel /build/out ./wallpanel

ENV NODE_ENV=production
ENV PORT=8100
ENV DATA_DIR=/data

EXPOSE 8099 8100
CMD ["node", "index.mjs"]
