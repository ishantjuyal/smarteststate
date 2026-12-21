FROM node:24-bookworm-slim AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --include=dev
COPY tsconfig.json ./
COPY shared shared

# Optional self-hosted frontend. Vercel uses npm run build:web directly.
FROM dependencies AS web-build
COPY web web
COPY gateway gateway
COPY api api
RUN npm run build:web

FROM scratch AS assets
COPY --from=web-build /app/web/dist/ /

FROM nginx:alpine AS web
COPY deploy/nginx.conf /etc/nginx/nginx.conf
COPY deploy/default.conf.template /etc/nginx/templates/default.conf.template
COPY --from=web-build /app/web/dist/ /usr/share/nginx/html/
ENV API_UPSTREAM=api:8080
EXPOSE 80

FROM dependencies AS server-build
COPY server server
RUN npm run build:server

# Railway builds the last stage. Its PORT is supplied at runtime.
FROM node:24-bookworm-slim AS api
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY --from=server-build /app/server/dist server/dist
ENV NODE_ENV=production HOST=0.0.0.0
USER node
CMD ["node","server/dist/server/src/main.js"]
