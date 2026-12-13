# Build the web app, build the Go server, ship both in an empty image (about 10 MB).
FROM node:22.21-alpine3.22 AS web
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web/ ./
RUN npm run build

FROM golang:1.25.5-alpine3.22 AS server
WORKDIR /src
COPY go.mod ./
COPY *.go ./
# -p 1 and a low GOGC keep the build gentle on small servers.
ENV CGO_ENABLED=0 GOGC=50
RUN go build -p 1 -trimpath -ldflags="-s -w" -o /wallplan .

FROM scratch
COPY --from=server /wallplan /wallplan
COPY --from=web /web/dist /web
ENV ADDR=:8080 DATA_DIR=/data STATIC_DIR=/web
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s CMD ["/wallplan", "-health"]
ENTRYPOINT ["/wallplan"]
