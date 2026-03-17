FROM node:22-alpine AS base
WORKDIR /app
COPY package*.json ./
COPY frontend/package*.json ./frontend/
COPY backend/package*.json ./backend/
RUN npm install
COPY . .
RUN npm run build
EXPOSE 3000 8787
CMD ["npm", "run", "dev"]
