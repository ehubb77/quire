FROM node:22-alpine
RUN apk add --no-cache tzdata
WORKDIR /app
COPY package.json ./
COPY server.js ./
COPY lib ./lib
COPY public ./public
RUN chmod -R a+rX /app
ENV PORT=8112 DATA_DIR=/data TZ=America/Detroit NODE_ENV=production
EXPOSE 8112
HEALTHCHECK --interval=60s --timeout=5s CMD wget -qO- http://127.0.0.1:8112/healthz || exit 1
CMD ["node", "server.js"]
