FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
ARG PUBLIC_REPORT_ENDPOINT
RUN node --test newsletter/newsletter.test.mjs && npm run build

FROM nginx:stable-alpine
COPY --from=build /app/dist /usr/share/nginx/html
COPY newsletter/nginx.conf /etc/nginx/conf.d/default.conf
