FROM --platform=$BUILDPLATFORM golang:1.27-alpine AS build
WORKDIR /src
COPY go.mod ./
COPY *.go ./
COPY web ./web
ARG TARGETOS TARGETARCH
RUN CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH go build -trimpath -ldflags="-s -w" -o /pokecollection .

FROM alpine:3.22
RUN apk add --no-cache ca-certificates tzdata && mkdir /data && chown 1000:1000 /data
COPY --from=build /pokecollection /usr/local/bin/pokecollection
USER 1000:1000
ENV DATA_DIR=/data
VOLUME /data
# 8080: public, read-only. 8081: admin, keep it on your local network.
EXPOSE 8080 8081
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s CMD ["pokecollection", "healthcheck"]
ENTRYPOINT ["pokecollection"]
