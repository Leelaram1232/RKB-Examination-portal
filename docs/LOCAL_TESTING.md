# Local Testing Plan

Goal: test every phase (security, exam flow, payments, proctoring, OCR, results) **without touching the live site or real students**.

Never point local testing at the production Supabase project (`hwhhgprivdgdbnlqruln`). Use one of the two setups below.

---

## Step 0 — Choose a setup

| | Option A: Fully local (recommended) | Option B: Free test project in the cloud |
|---|---|---|
| Needs | Docker Desktop (Windows 11 Home works via WSL2), ~4 GB RAM free | Only a browser + a second free Supabase project |
| Internet | Only for AI/LiveKit/Cashfree calls | Yes |
| Emails | Free Mailtrap test inbox (no real emails sent) | Same |
| Reset data | `supabase db reset` (seconds) | Manual |
| Payments webhook | Can't reach localhost (verify-payment path still testable) | Works |

If your laptop can run Docker, use **A**. Otherwise use **B**. The checklists in Step 3 are the same for both.

---

## Step 1A — Fully local setup

```powershell
# 1. Install Docker Desktop: https://www.docker.com/products/docker-desktop  (enable WSL2 when asked), then restart.
# 2. From the project folder:
npx supabase@2 start                 # starts Postgres, Auth, Storage, Studio (first run downloads images)
npx supabase@2 status                # prints API URL, anon key, service_role key, Studio URL
```

The first `start` applies all migrations to a fresh database. **This is itself test #1**: if any migration fails, note the file and error and send it to me — the migrations were generated over time by Lovable and have never been replayed from scratch.

Create the secrets file for edge functions (gitignored, never commit):

```powershell
# supabase/.env.local  (functions read these)
GROQ_API_KEY=...            # free key: https://console.groq.com
GEMINI_API_KEY=...          # free key: https://aistudio.google.com/apikey
GROQ_VISION_MODEL=meta-llama/llama-4-scout-17b-16e-instruct
CASHFREE_APP_ID=...         # SANDBOX keys only: https://merchant.cashfree.com (Test mode)
CASHFREE_SECRET_KEY=...
CASHFREE_ENVIRONMENT=sandbox
LIVEKIT_URL=...             # optional, free cloud project: https://cloud.livekit.io
LIVEKIT_API_KEY=...
LIVEKIT_API_SECRET=...
SMTP_HOST=sandbox.smtp.mailtrap.io   # free test inbox: https://mailtrap.io (Email Testing -> SMTP credentials)
SMTP_PORT=587
SMTP_USER=...
SMTP_PASSWORD=...
SMTP_FROM_EMAIL=RKB Test <test@example.com>
```

`SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are provided automatically by the local stack.

```powershell
npx supabase@2 functions serve --env-file supabase/.env.local    # keep this terminal open
```

Frontend `.env.local` (project root):

```
VITE_SUPABASE_URL=http://127.0.0.1:54321
VITE_SUPABASE_PUBLISHABLE_KEY=<anon key from `supabase status`>
```

```powershell
npm install
npm run dev          # http://localhost:8080 (or the port Vite prints)
```

## Step 1B — Free cloud test project

1. Create a new free project at supabase.com (name it `rkb-test`).
2. Link and push the schema + functions to **that** project only:
   ```powershell
   npx supabase@2 login
   npx supabase@2 link --project-ref <TEST_PROJECT_REF>
   npx supabase@2 db push                         # test #1: migrations apply cleanly
   npx supabase@2 secrets set --env-file supabase/.env.local
   npx supabase@2 functions deploy
   ```
3. Root `.env.local` → the test project's URL and anon key. `npm run dev`.

> `supabase/config.toml` contains the production `project_id`. `link` overrides it locally; just double-check `npx supabase@2 projects list` shows the test project as linked before every `db push` / `deploy`.

---

## Step 2 — Test data

1. **Admin user**: open the app → `/admin/login` → sign up (or create the user in Studio → Authentication). Then in Studio → SQL editor:
   ```sql
   insert into public.user_roles (user_id, role)
   select id, 'admin' from auth.users where email = 'you+admin@example.com';
   ```
2. **Exam**: as admin, create an exam with
   - proctoring ON, max violations 3, Liberty Level **Moderate**
   - start time = a few minutes from now, duration 15 min
   - a small fee (₹1) to test payments, or 0 to skip
3. **Questions**: add 5 manually (MCQ + numerical) and upload one real PDF with Accurate mode (Step 3.6).
4. **Students**: register 2–3 students with different emails (use `+` aliases, e.g. `you+s1@gmail.com`). Use a second browser / incognito for students.

Reset everything (Option A): `npx supabase@2 db reset` then redo Step 2.

---

## Step 3 — Test checklist

Tick each item. If something fails, copy the browser console error + the `functions serve` terminal output.

### 3.1 Security (Phase 1)
- [ ] Call an admin function without logging in → **401**:
  ```powershell
  curl.exe -X POST http://127.0.0.1:54321/functions/v1/calculate-rankings -H "apikey: <anon>" -H "Authorization: Bearer <anon>" -d "{}"
  ```
  Repeat for `recalculate-result`, `send-result-emails`, `admin-update-answers`, `ocr-page`.
- [ ] Same calls with an admin's access token (copy from browser DevTools → Application → Local Storage `sb-...-auth-token`) → succeed.
- [ ] Exam login with a wrong password 6 times → "Too many attempts".
- [ ] `cashfree-webhook` with no/invalid signature → rejected (400/401).
- [ ] As a logged-out user, try downloading a file from the `proctoring-snapshots` bucket URL → denied.

### 3.2 Registration, approval, payment (Phases 1–2)
- [ ] Register a student; photo upload works.
- [ ] Pay in **Cashfree sandbox** with a test card/UPI from Cashfree's test docs → status becomes completed via `verify-payment`.
  - After paying you should return to `http://localhost:.../payment-status` (localhost is accepted in sandbox mode).
- [ ] Re-open the payment-status page → payment is not downgraded or duplicated.
- [ ] Admin approves → approval email arrives in the Mailtrap inbox and shows Login Email + password/DOB hint.

### 3.3 Exam flow (Phase 2)
- [ ] Student logs in before start time → blocked with a clear message; after start → enters.
- [ ] Answer questions; turn Wi-Fi off for 20 s, answer more, turn on → answers sync (header shows sync status).
- [ ] Refresh the page mid-exam → resumes with answers and timer intact.
- [ ] Wait past the end time (+2 min grace) → saving is rejected and the exam submits.
- [ ] Manual submit → lands on the submitted page; a result row exists.
- [ ] Admin: Session Management shows the session live; terminate one from admin → student is submitted.
- [ ] Admin message popup still reaches the student.

### 3.4 Automatic proctoring (Phase 2b) — use a real webcam
Open DevTools console on the student tab; look for `[proctor]` logs.
- [ ] First seconds: "Calibrating – look at the screen" appears, then disappears.
- [ ] Normal sitting, reading, short glances for 10 minutes → **no** warnings.
- [ ] Cover the camera ~6 s → amber "We can't see your face" banner; uncover → banner clears, violation count unchanged.
- [ ] Cover for ~15 s → counted violation dialog ("Face Not Visible").
- [ ] Turn head to the side ~6 s → "Please look at your screen".
- [ ] Second person enters frame ~3 s → counted "Multiple People Detected".
- [ ] Hold a phone up to the camera ~3 s → counted "Phone Detected".
- [ ] Reach max violations → auto-submit (or block, if auto-submit is off).
- [ ] Set Liberty Level **Strict**, repeat second-person test → after cloud confirmation the exam auto-submits; **Relaxed** → warnings take longer.
- [ ] Admin → session's violation log shows "auto-warning · not counted" entries with details, and "AI Review: confirmed / not confirmed".
- [ ] Tab switch / exit fullscreen → counted as before.
- [ ] Block `storage.googleapis.com` in DevTools (Network → request blocking) and reload → console says falling back to cloud checks; exam still works.
- [ ] Try on the slowest laptop you have: question navigation stays smooth.

### 3.5 Screen share & live monitoring (optional, needs LiveKit)
- [ ] Screen recording ON: student must share **entire screen**; choosing a window/tab is refused.
- [ ] Stop sharing → violation + blocking overlay until re-shared.
- [ ] Admin Live Monitoring shows camera and screen.

### 3.6 Accurate OCR
- [ ] Upload a **digital** PDF paper (text selectable) with Accurate mode → questions, options, LaTeX math correct.
- [ ] Upload a **scanned** PDF → still extracted; low-confidence ones flagged.
- [ ] Questions with diagrams: hover the image badge → correct crop. Import → the diagram shows in the student exam.
- [ ] Paper with an answer key page → correct answers filled.
- [ ] Cancel mid-way works; failed pages can be retried by re-uploading.

### 3.7 Results
- [ ] Calculate rankings; check one student's score by hand (correct, wrong with negative marks, unanswered).
- [ ] Admin edits an answer in Student Answer Review → result recalculates.
- [ ] Publish results → result emails (Mailtrap); student result login works and shows the scorecard.

### 3.8 Phase 5 features
- [ ] Apply migration 20261118000003; deploy hall-ticket, ai-answer-tools, send-reminders, exam-login, result-login, finalize-registration.
- [ ] Approval email has a **Download Hall Ticket** button; the page shows photo, signature, exam time; Print → Save as PDF fits one A4 page.
- [ ] Hall ticket for a pending registration is refused; 6 wrong passwords → rate limited.
- [ ] Questions → **AI Check Key**: deliberately set one wrong key → it is flagged "Disagrees"; **Use AI answer** updates it and the Audit Log shows it.
- [ ] **Translations & Solutions** → AI draft → edit → Save; values persist after reload.
- [ ] **Copy From Exam** copies questions (with images) into an empty exam.
- [ ] Exam settings ON (calculator, shuffle questions, shuffle options, second language): two students see different orders; refresh keeps the same order; a correct answer under shuffled options is still scored correct.
- [ ] Calculator: sin(30)=0.5 in DEG, 2^10=1024; Escape closes it.
- [ ] After results: Question Analysis shows the wrong-key question as "Check answer key"; Export CSV works on Results, Registrations, Sessions, Audit log.
- [ ] Merit certificates (top 10) and participation certificates download as one PDF.
- [ ] With "Show answers & solutions after results" ON, the student scorecard shows Answer Review with filters; OFF → hidden.
- [ ] Reminders: set an exam date to tomorrow, POST to send-reminders as admin → emails arrive once; a second call reports "already sent".
- [ ] Load test with 20–50 test students: `node scripts/load-test.mjs --url ... --anon ... --exam ... --students students.csv --minutes 3`; failure rate < 1%.

---

## Step 4 — Automated checks (no setup needed)

```powershell
npx tsc --noEmit -p tsconfig.app.json     # expect 0 errors
npm run build                              # needs VITE_* in .env.local
npm run lint                               # many pre-existing warnings; Phase 4 cleans these
npx -y deno@2 check --no-lock supabase/functions/*/index.ts
```

---

## Known limitations before you start
- Payment webhook can't reach `localhost` in Option A (the `verify-payment` path covers it).
- Images in `student-uploads` / `question-uploads` are private: admins and scorecards use signed links (check they display).
- First proctored exam per browser downloads ~10–15 MB of detection models (cached afterwards).
