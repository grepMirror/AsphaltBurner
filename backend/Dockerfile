FROM node:22-alpine

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY src ./src
COPY shared ./shared
COPY scripts ./scripts

ENV DATA_DIR=/data
VOLUME ["/data"]

EXPOSE 3011

CMD ["node", "--experimental-sqlite", "src/server.js"]
