FROM node:24.19.0-alpine AS build

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

COPY index.html tsconfig.json tsconfig.app.json tsconfig.node.json vite.config.ts ./
COPY public ./public
COPY src ./src
# Phase 5: the parser model the app expects from the syntax service (compose passes PGT_STANZA_MODEL,
# the same variable that selects the service model); built into the bundle
ARG VITE_PGT_STANZA_MODEL=default
ENV VITE_PGT_STANZA_MODEL=$VITE_PGT_STANZA_MODEL
RUN npm run build

FROM nginx:1.29.1-alpine
COPY docker/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
