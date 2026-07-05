FROM golang:1.22-alpine AS build
WORKDIR /src
COPY . .
RUN go build -o /bin/gateway .

FROM alpine:3.19
COPY --from=build /bin/gateway /bin/gateway
EXPOSE 8080
CMD ["go", "run", "main.go"]
