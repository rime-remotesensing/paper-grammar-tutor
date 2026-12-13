# Build context: the repository root (compose.yaml), so the frontend sources come from web/ and the
# nginx configuration from docker/web/.
FROM node:24.19.0-alpine AS build

WORKDIR /app
COPY web/package.json web/package-lock.json ./
RUN npm ci

COPY web/index.html web/tsconfig.json web/tsconfig.app.json web/tsconfig.node.json web/vite.config.ts ./
COPY web/public ./public
COPY web/src ./src
# Phase 5: the parser model the app expects from the syntax service (compose passes PGT_STANZA_MODEL,
# the same variable that selects the service model); built into the bundle
ARG VITE_PGT_STANZA_MODEL=default
ENV VITE_PGT_STANZA_MODEL=$VITE_PGT_STANZA_MODEL
# Phase 7: the Ollama model the app selects by default (compose passes PGT_OLLAMA_MODEL)
ARG VITE_PGT_OLLAMA_MODEL=qwen2.5:7b-instruct
ENV VITE_PGT_OLLAMA_MODEL=$VITE_PGT_OLLAMA_MODEL
# Phase 7: the translation model and its Ollama (compose.yaml ollama-translate); 'off' = Qwen alone
ARG VITE_PGT_TRANSLATION_MODEL=hf.co/pfnet/plamo-3-translate-2b-GGUF:Q4_K_M
ENV VITE_PGT_TRANSLATION_MODEL=$VITE_PGT_TRANSLATION_MODEL
ARG VITE_PGT_TRANSLATION_OLLAMA_URL=http://localhost:11436
ENV VITE_PGT_TRANSLATION_OLLAMA_URL=$VITE_PGT_TRANSLATION_OLLAMA_URL
# CPU mode (compose.cpu.yaml passes cpu): the longer waits of CPU inference and the CPU OCR service;
# anything else = the GPU mode (web/src/config/settings.ts COMPUTE_MODE)
ARG VITE_PGT_COMPUTE_MODE=gpu
ENV VITE_PGT_COMPUTE_MODE=$VITE_PGT_COMPUTE_MODE
RUN npm run build

FROM nginx:1.29.1-alpine
COPY docker/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
