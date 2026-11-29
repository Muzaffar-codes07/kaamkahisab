FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci
COPY . .
RUN npm run typecheck && npm test && npm run build

FROM nginx:stable-alpine AS serve
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
