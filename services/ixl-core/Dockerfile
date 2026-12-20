FROM golang:1.22-alpine AS builder
WORKDIR /src
COPY services/ixl-core/go.mod ./
COPY services/ixl-core/ ./
RUN CGO_ENABLED=0 GOOS=linux go build -o /railcore-server ./cmd/railcore-server

FROM alpine:3.20
WORKDIR /app
COPY --from=builder /railcore-server /app/railcore-server
COPY scenarios/ /app/scenarios/
ENV RAILCORE_SCENARIO=/app/scenarios/corridor_3stations_ir.json
ENV PORT=8080
EXPOSE 8080
CMD ["/app/railcore-server"]