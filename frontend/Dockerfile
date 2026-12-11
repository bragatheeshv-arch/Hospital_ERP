# syntax=docker/dockerfile:1
# Vite SPA — build static assets with Node, serve them with nginx.

FROM node:22-alpine AS build
WORKDIR /app

# package-lock.json is required: npm ci fails without it by design.
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY . .

# Baked into the bundle at build time. Leave empty when serving behind the nginx
# proxy so the app calls /api/... on its own origin; set an absolute origin only
# when the SPA talks to the backend directly.
ARG VITE_API_BASE_URL=""
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL

RUN npm run build

FROM nginx:alpine AS runtime

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
    CMD wget -q --spider http://127.0.0.1/healthz || exit 1
