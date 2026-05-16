FROM node:20-alpine

RUN apk add --no-cache python3 make g++ \
 && ln -sf python3 /usr/bin/python

WORKDIR /app

COPY package.json ./
RUN npm install --omit=dev --build-from-source=better-sqlite3

COPY server.js ./
COPY public ./public

ENV NODE_ENV=production
ENV PORT=3023
ENV DATA_DIR=/data

EXPOSE 3023
VOLUME ["/data"]

CMD ["node", "server.js"]
