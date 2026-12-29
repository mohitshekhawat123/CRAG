FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci --no-audit --no-fund
COPY . .
ARG VITE_API_URL=/
ARG VITE_SITE_URL=http://localhost:8080
ARG VITE_DEMO_MODE=false
RUN npm run build

FROM nginx:1.28-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
HEALTHCHECK --interval=5s --timeout=3s --retries=5 \
  CMD wget -qO /dev/null http://127.0.0.1/index.html || exit 1
