# MediTrack

## Overview

MediTrack is a full-stack health report organizer for Indian patients. It parses lab PDF reports and displays a clean longitudinal timeline of test results, helping patients track their health over time.

## Stack

- **Monorepo tool**: pnpm workspaces
- **Node.js version**: 24
- **Package manager**: pnpm
- **TypeScript version**: 5.9
- **Frontend**: React + Vite + Tailwind CSS + Recharts (at `/`)
- **API framework**: Express 5
- **Database**: PostgreSQL + Drizzle ORM
- **Validation**: Zod (`zod/v4`), `drizzle-zod`
- **API codegen**: Orval (from OpenAPI spec)
- **Build**: esbuild (CJS bundle)
- **Python Parser**: FastAPI microservice (in `parser/` directory)

## Key Features

- PDF upload with built-in parser + optional Python/OCR fallback
- Longitudinal test timeline chart with reference range bands
- Abnormal result detection and color coding
- Condition-based filtering (Diabetes, Thyroid, Blood Count, Kidney, Liver, Vitamins)
- Shareable doctor links with 72-hour expiry
- Mobile-first responsive design
- Indian phone number (+91) based demo auth flow

## Pages

- `/` — Login with Indian phone number + OTP (demo: any 10-digit number, then any 4-digit code)
- `/dashboard` — Timeline charts, condition filters, report cards, share with doctor
- `/upload` — Drag-and-drop PDF upload with progress tracking
- `/report/:id` — Individual report detail with all test results
- `/share/:token` — Public doctor view (no login required)

## Database Schema

- `patients` — Patient profiles with phone number
- `reports` — Lab report records (lab name, date, parse status)
- `test_results` — Individual test values with reference ranges
- `share_tokens` — Shareable links with 72-hour expiry

## Demo Data

Patient ID 1 ("Rahul Sharma") has 3 sample reports (Dr Lal PathLabs, Thyrocare, SRL Diagnostics) with 21 test results spanning June 2024 – January 2025.

## Key Commands

- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- `pnpm --filter @workspace/api-server run dev` — run API server locally
- `pnpm --filter @workspace/meditrack run dev` — run frontend locally

## Python Parser (Optional)

The `parser/` directory contains a FastAPI microservice for enhanced PDF parsing with OCR support. Set `PARSER_SERVICE_URL` environment variable to enable it. Without it, the built-in JS parser handles common Indian lab test patterns.

## Environment Variables

- `DATABASE_URL` — PostgreSQL connection string (auto-provisioned)
- `PARSER_SERVICE_URL` — Optional: URL of the Python FastAPI parser service
- `SESSION_SECRET` — Session secret for the API server

See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details.
