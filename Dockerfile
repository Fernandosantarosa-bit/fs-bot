FROM node:22-alpine

WORKDIR /app

# Dependencias de producao
COPY package.json package-lock.json* ./
RUN npm ci --omit=dev 2>/dev/null || npm install --omit=dev

# Codigo do servidor (schema, rotas, servicos)
COPY server ./server

# Directorio persistente da base de dados (montar volume em /data)
RUN mkdir -p /data
ENV FARMGEST_DB=/data/lugafarma.sqlite
ENV NODE_ENV=production
ENV PORT=3001

EXPOSE 3001

CMD ["npm", "start"]