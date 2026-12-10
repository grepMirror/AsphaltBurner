FROM node:22-alpine

WORKDIR /app

COPY package.json ./
COPY src ./src
COPY scripts ./scripts

ENV DATA_DIR=/data
VOLUME ["/data"]

EXPOSE 3011

CMD ["node", "--experimental-sqlite", "src/server.js"]
