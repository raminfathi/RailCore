FROM node:20-alpine AS builder
WORKDIR /app
COPY web/ctc-dashboard/package*.json ./
RUN npm ci
COPY web/ctc-dashboard/ ./
ARG VITE_USE_RELATIVE_API=true
ENV VITE_USE_RELATIVE_API=$VITE_USE_RELATIVE_API
RUN npm run build

FROM nginx:1.27-alpine
COPY web/ctc-dashboard/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/dist /usr/share/nginx/html
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]