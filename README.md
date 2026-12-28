# RKB Examination Portal

Online exam platform: registration with payment, admin approval, proctored computer-based exams, automatic scoring, ranks and results.

**Stack:** React 18 + TypeScript + Vite + Tailwind/shadcn-ui (frontend) · Supabase Postgres, Auth, Storage and Deno Edge Functions (backend) · Cashfree (payments) · LiveKit (optional live video) · Gemini / Groq (AI OCR and question tools) · MediaPipe (on-device proctoring).

## Quick start

```sh
npm install
npm run setup:env      # creates .env.local from .env.example — fill in VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY
npm run dev
```

Full local setup (database, edge functions, test data and a feature-by-feature checklist): **[docs/LOCAL_TESTING.md](docs/LOCAL_TESTING.md)**. Never test against the production Supabase project.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Vite dev server |
| `npm run build` | Production build (`dist/`) |
| `npm run typecheck` | TypeScript check of the frontend |
| `npm run lint` | ESLint |
| `npm test` | Unit tests (scoring, ranking, proctoring rules, OCR merge, auth/rate-limit helpers) via Deno |
| `npm run check:functions` | Type-check all edge functions |

## Android app for admins

Folder `android/`, app "RKB Exams" (`online.rkbexamination.admin`). It shows the live admin pages from `https://rkb-examination-portal.vercel.app`, so a website update needs no new APK. Only changes in `android/` or `capacitor.config.json` do.

1. After a fresh clone or a change in `capacitor.config.json`: `npm install`, then `npx cap sync android`.
2. Open the folder `android` in Android Studio, then Build > Generate Signed App Bundle or APK > APK > release.
3. For a new version raise `versionCode` and `versionName` in `android/app/build.gradle`, and sign with the same key.

`public/.well-known/assetlinks.json` names the signing key whose APK may open admin links by itself. Saving, sharing and printing go through `src/lib/androidApp.ts` and `PortalAppPlugin.java`.

## Project layout

```
src/
  pages/                 routes (admin/* = admin panel; lazy-loaded)
  components/exam/       exam UI: timer, questions, CameraMonitor, ScreenCapture, AudioMonitor
  components/admin/      question upload / preview
  lib/proctorRules.ts    automatic proctoring decisions (pure, unit-tested)
  lib/faceDetector.ts    MediaPipe on-device face/phone detection
  lib/pdfOcr.ts          page-by-page OCR with diagram cropping
  lib/storageUrl.tsx     signed URLs for private storage buckets
supabase/
  migrations/            database schema (apply in order)
  functions/             edge functions (one folder each)
  functions/_shared/     auth.ts (admin checks), rateLimit.ts, scoring.ts
tests/                   Deno unit tests
docs/                    DEPLOY.md, APP_CONNECTION.md, LOCAL_TESTING.md
ocr/                     optional self-hosted OCR service (Python)
```

## How key parts work

- **Students** do not use Supabase Auth. They log in with email + date of birth (or an admin-set password) through the `exam-login` function, which is rate-limited. All student writes go through edge functions (`save-answer`, `submit-exam`, `proctoring-event`), which validate the session and the exam deadline.
- **Admins** use Supabase Auth plus a row in `user_roles` with role `admin`. Admin-only functions call `requireAdmin()` from `_shared/auth.ts`.
- **Scoring** lives only in `supabase/functions/_shared/scoring.ts` (used by `submit-exam` and `recalculate-result`). Numerical answers accept equivalent numbers, ranges (`2.4 to 2.6`) and alternatives (`2 | 3`). One result per session.
- **Ranks** (`calculate-rankings`): shared competition ranking (1, 2, 2, 4) with a per-exam tie-break (`exams.rank_tie_break`), plus percentile.
- **Proctoring**: on-device detection of no face / looking away / extra person / phone, with calibration and persistence thresholds. Students get soft warnings first; ignored or critical events become counted violations. Sensitivity = the exam's Liberty Level. Cloud AI (`analyze-faces`) is used only as a second opinion or fallback.
- **Storage**: `student-uploads` and `question-uploads` are private (signed URLs). `proctoring-snapshots` is admin-read only.
- **Payments**: Cashfree order → `verify-payment` / signed `cashfree-webhook`. A payment is never downgraded, and the amount and order are verified.

## Feature guide (Phase 5)

| Feature | Where | Notes |
|---|---|---|
| Hall ticket | `/exam/:examId/hall-ticket` (link in approval + reminder emails) | Approved students only; print / save as PDF |
| Question analysis | Results → exam → **Question Analysis** | Difficulty, discrimination, option choices; flags likely wrong answer keys |
| AI answer-key check | Questions → **Check answers** | AI solves each question; nothing changes unless you accept |
| Solutions & translations | Questions → **Translations & Solutions** | AI can draft solutions; admin reviews before saving |
| Copy questions | Questions → **Copy From Exam** | Question bank reuse, including images |
| CSV export | Registrations, Sessions, Results, Audit log, Analysis | Opens in Excel |
| Certificates | Results → **Merit / Participation Certificates** | One PDF, one page per student |
| Detailed scorecard | Exam setting "Show answers & solutions after results" | Off by default |
| Calculator / shuffling / second language | Exam form settings | Off by default; answers are always stored with original option letters |
| Reminders | `send-reminders` + daily schedule | Setup: [docs/REMINDERS.md](docs/REMINDERS.md) |
| Audit log | Admin → **Audit Log** | Answer-key edits, approvals, unblocks, terminations, recalculations, publishing |
| Load test | `node scripts/load-test.mjs --help` | Test project only; refuses production |

## Configuration

All variables are documented in [.env.example](.env.example). Frontend variables (`VITE_*`) go in `.env.local`; edge-function secrets go in Supabase → Edge Functions → Secrets. Never put the service-role key in a `VITE_*` variable.

## Deploying changes

1. Apply new migrations (`supabase db push`) **before** deploying functions that depend on them.
2. `supabase functions deploy <name>` (or `supabase functions deploy` for all).
3. Build and deploy the frontend (Vercel config: `vercel.json`).
