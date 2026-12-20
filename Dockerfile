FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --include=dev
COPY tsconfig.json ./
COPY shared shared
COPY api api
COPY web web
COPY scripts scripts
COPY tests tests
RUN npm run build

# Copy this target to a CDN or use the nginx target behind a TLS ingress.
FROM scratch AS assets
COPY --from=build /app/web/dist/ /

FROM nginx:alpine AS web
COPY deploy/nginx.conf /etc/nginx/nginx.conf
COPY deploy/default.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/web/dist/ /usr/share/nginx/html/
ENV API_UPSTREAM=api:8080
EXPOSE 80

FROM node:24-bookworm-slim AS api
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY --from=build /app/api/dist api/dist
COPY supabase/migrations supabase/migrations
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8080
USER node
EXPOSE 8080
CMD ["node","api/dist/api/src/main.js"]
