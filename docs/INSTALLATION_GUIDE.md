# DeroPay — Local Installation & Developer Guide

## 1. Prerequisites
- **Node.js** `>= 20.0.0` (tested on `v24.15.0`)
- **npm** `>= 10` (tested on `11.12.1`)
- **Docker Desktop** (for local PostgreSQL 16, Redis 7, MinIO, and Mailpit)

## 2. Environment Setup
1. Copy the environment template:
   ```powershell
   Copy-Item .env.example .env
   ```
2. Install all workspace dependencies:
   ```powershell
   npm install
   ```
3. Build shared packages:
   ```powershell
   npm run build:shared
   ```

## 3. Start Infrastructure & Initialize PostgreSQL
1. Ensure Docker Desktop is running, then launch Postgres, Redis, MinIO, and Mailpit:
   ```powershell
   npm run docker:up
   ```
2. Run SQL schema & reference seed migrations:
   ```powershell
   npm run migrate
   ```
3. *(Development only)* Seed demo accounts (Customer, Merchant, Agent, Super Admin, Support Agent):
   ```powershell
   npm run seed
   ```
   > Demo accounts use password `DeroPay@2026!` and 5-digit PIN `12345` when `ALLOW_DEMO_SEED=true`.

## 4. Run Backend API & Web Portals
1. Start the NestJS API (`http://localhost:4000/api/v1`, Swagger at `http://localhost:4000/api/docs`):
   ```powershell
   npm run dev:api
   ```
2. In a second terminal, start the Next.js Web & Mobile-First Customer Portal (`http://localhost:3000`):
   ```powershell
   npm run dev:web
   ```

## 5. Run Automated Tests (No External Postgres Required)
The Jest integration suite runs against real PostgreSQL DDL, triggers, and ACID transactions via PGlite:
```powershell
npm run test:api
```
