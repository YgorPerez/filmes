# Separate from the app image. Never mount app data, credentials or a profile.
FROM node:24-bookworm-slim
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/browsers
WORKDIR /reader
RUN npm install --no-audit --no-fund --ignore-scripts playwright@1.64.0 \
    && ./node_modules/.bin/playwright install --with-deps --only-shell chromium \
    && mkdir -p /run/cinemark \
    && chown node:node /run/cinemark
COPY server/cinemark-*.ts server/public-address.ts ./server/
USER node
CMD ["node", "server/cinemark-reader.ts"]
