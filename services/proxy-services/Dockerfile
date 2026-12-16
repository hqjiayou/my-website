# syntax=docker/dockerfile:1
# 多阶段构建：CGO_ENABLED=0 静态编译，运行阶段用 distroless/static（自带 CA 证书与 tzdata，无 shell）。
# 仍以 root 运行：compose 把 auths 挂到 /root/.cli-proxy-api，换成非 root 用户会让 auth 目录落点改变。
# 注意：CGO_ENABLED=0 编译出的二进制不支持动态库插件（项目未使用插件；plugins/ 为空）。

FROM golang:1.26-bookworm AS builder

WORKDIR /app

COPY go.mod go.sum ./

RUN go mod download

COPY . .

ARG VERSION=dev
ARG COMMIT=none
ARG BUILD_DATE=unknown

RUN CGO_ENABLED=0 GOOS=linux go build -buildvcs=false -trimpath -ldflags="-s -w -X 'main.Version=${VERSION}' -X 'main.Commit=${COMMIT}' -X 'main.BuildDate=${BUILD_DATE}'" -o ./CLIProxyAPI ./cmd/server/

FROM gcr.io/distroless/static-debian12

COPY --from=builder ./app/CLIProxyAPI /CLIProxyAPI/CLIProxyAPI

COPY config.example.yaml /CLIProxyAPI/config.example.yaml

WORKDIR /CLIProxyAPI

EXPOSE 8317

ENV TZ=Asia/Shanghai

CMD ["/CLIProxyAPI/CLIProxyAPI"]
