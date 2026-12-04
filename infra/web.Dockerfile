FROM node:22-slim AS build
RUN corepack enable
WORKDIR /web
COPY web/package.json web/pnpm-lock.yaml web/pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY web .
ARG NEXT_PUBLIC_API_URL=http://localhost:8000
ARG NEXT_PUBLIC_API_MODE=live
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL NEXT_PUBLIC_API_MODE=$NEXT_PUBLIC_API_MODE
RUN pnpm build

FROM node:22-slim
RUN corepack enable
WORKDIR /web
ENV NODE_ENV=production
COPY --from=build /web .
EXPOSE 3000
CMD ["pnpm", "start"]
