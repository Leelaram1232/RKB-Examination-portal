# Going live: exam portal and RKB app

One guide for both databases and both websites. Do the steps in this order, at a time when no exam is running. Allow about two hours.

| | Exam portal | RKB app |
|---|---|---|
| Supabase project | `hwhhgprivdgdbnlqruln` | `cyvfzrtdxalliytanmur` |
| Folder on the computer | `D:\Moved from C\Downloads\RKB-Examination-portal-main\RKB-Examination-portal-main` | `D:\rkbtejacoachingcenter-main\rkbtejacoachingcenter-main` |

Check that these two project codes match the ones in your Supabase dashboard address bar before you start.

If anything goes wrong, stop at that step. Until step 5 the live sites keep working as before.

## 1. Portal database

Open the **portal** project in Supabase → SQL Editor. For each file: open it in the folder, copy everything, paste, Run.

1. Run `supabase/checks/backup_before_deploy.sql`. Both numbers it shows must match. Also export the `results`, `registrations` and `questions` tables as CSV from the Table Editor.
2. Run **part 1** of `supabase/checks/before_deploy_check.sql`. It changes nothing. Each row that says **false** is an update you still need.
3. Run the missing files from `supabase/migrations`, in this order. Skip the ones whose rows all say true.
   1. `20261117000001_security_storage_policies.sql`
   2. `20261117000002_login_attempts.sql`
   3. `20261118000001_scoring_integrity.sql` (keeps only the newest result if a session has more than one)
   4. `20261118000002_private_upload_buckets.sql`
   5. `20261118000003_phase5_features.sql`
   6. `20261226000001_app_connection.sql`
   7. `20261226000002_exam_formats.sql`
   8. `20261226000003_app_fees_and_public.sql` (not in the check; safe to run twice)
   9. `20261226000004_submit_at_end.sql` (not in the check; safe to run twice)
   10. `20261228000001_question_picture_storage.sql` (not in the check; safe to run twice)
   11. `20261228000002_live_exam.sql` (not in the check; safe to run twice). Run it when no exam is going on, before the functions `proctoring-event`, `exam-cleanup`, `save-answer`, `exam-login`, `get-stream-token` and `analyze-faces`, and before the website.
4. Run part 1 again. Every row must say **true**.
5. Run **part 2**. It must return no rows.

## 2. App database

Open the **app** project in Supabase → SQL Editor and run these files from the app folder, one after the other:

1. `supabase/migrations/20261226200000_exam_portal_link.sql`
2. `supabase/migrations/20261226210000_exam_invites.sql`
3. `supabase/migrations/20261226220000_exam_fee.sql`
4. `supabase/migrations/20261226230000_exam_result_emails.sql`

## 3. Secrets

Make one shared secret. Run this in a terminal and copy the result. Do not send it in chat or save it in the code.

```sh
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Add these in Supabase → Edge Functions → Secrets.

**Portal project**

| Name | Value |
|---|---|
| `EXAM_BRIDGE_SECRET` | the shared secret |
| `RKB_APP_BRIDGE_URL` | `https://cyvfzrtdxalliytanmur.supabase.co/functions/v1/exam-results-in` |
| `GROQ_API_KEY` | the portal's own Groq key |
| `GEMINI_API_KEY` | a Gemini key from Google AI Studio. Without it, the same AI writes and checks the questions. |

**App project**

| Name | Value |
|---|---|
| `EXAM_BRIDGE_SECRET` | the same shared secret |
| `EXAM_PORTAL_BRIDGE_URL` | `https://hwhhgprivdgdbnlqruln.supabase.co/functions/v1/app-bridge` |
| `EXAM_PORTAL_SITE_URL` | `https://www.rkbexamination.online` |

Invitation emails use the app's existing `SMTP_*` secrets.

## 4. Edge functions

Docker is not needed. In a terminal, log in once:

```sh
npx supabase login
```

In the portal folder (this replaces every live portal function):

```sh
npx supabase functions deploy --use-api --project-ref hwhhgprivdgdbnlqruln
```

In the app folder (only these three):

```sh
npx supabase functions deploy exam-portal exam-results-in send-exam-invitations --use-api --project-ref cyvfzrtdxalliytanmur
```

If you use two Supabase logins, run `npx supabase login` again with the other account before the second command.

Go straight on to step 5. The old portal website and the new functions should not run together for long.

## 5. Websites

**Portal.** In Vercel → the portal project → Settings → Environment Variables, check that both of these exist. The site stays blank without them:

| Name | Value (portal project in Supabase → Project Settings → API) |
|---|---|
| `VITE_SUPABASE_URL` | `https://hwhhgprivdgdbnlqruln.supabase.co` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | the public (anon) key, never the service_role key |

Then, from the portal folder, choose the existing portal project when asked:

```sh
npx vercel link
npx vercel --prod
```

**App.** The new code is only on this computer. From the app folder, send it to GitHub:

```sh
git push -u origin exam-connect-phase1
```

Then open the repository on GitHub, create a pull request from `exam-connect-phase1` into `main`, and merge it. The website updates by itself if Vercel follows `main`.

If the portal is not hosted on Vercel, first create a file `.env.local` in its folder with the two lines above as `NAME=value`, then run `npm run build` and upload the `dist` folder the way you do now.

## 6. Android app

After the merge in step 5, raise the version number, then build and release from `main` the usual way. Students on an old version do not see Start Exam for online exams; they can use the app's website until they update.

## 7. Try it before a real exam

Use a batch with two test students.

- [ ] App → Admin → Tests → Create Test, tick **Online exam in the exam portal**, 30 minutes, starting now. The app says the exam is ready in the portal.
- [ ] Portal → the exam → Edit Exam: choose **Exam Format**, for example JEE Main. Save.
- [ ] Portal → Question Generator: choose the exam, write 3 questions, read them, save. Do this for Single correct and Numerical.
- [ ] The exam page shows each question type with its marks. Press **Set total to …**, because this is a short test. Then press **Open exam to students**.
- [ ] Both test students got the invitation email. Its link opens the student's tests in the RKB app.
- [ ] Phone: Start Exam says to use a laptop or desktop.
- [ ] Laptop: Start Exam opens the exam in the browser under the right name. Answer, close the browser, press Start Exam again: the answers are still there. Submit. Leave the second student out.
- [ ] Portal → Results → **Publish Results**. The app shows marks and rank for the first student and Absent for the second.
- [ ] **Unpublish**. The results disappear from the app.
- [ ] Delete the test in the app. The portal exam is closed.
- [ ] Paid exam of ₹1 on the website: register with an email that is not in the app and pay. The registration shows as paid.
- [ ] Register for it again with a test student's email and mobile number: no fee is asked.

## 8. Old exams

- Run **part 3** of `before_deploy_check.sql`. If an old exam lists wrong marks, fix them in Questions → select all → bulk edit marks, then recalculate its results.
- Run **part 4**. It lists exams where students were told one deduction but another was used.

## If something does not work

| What you see | What to check |
|---|---|
| "The question generator did not answer" | Step 4 for the portal, and that you are signed in as admin |
| "The AI is busy" | The free AI limit for the minute or the day. Wait, or write fewer questions |
| Creating an online test in the app fails | The secrets in step 3: the shared secret must be the same in both projects |
| Published, but no results in the app | Portal → Results → **Send to app again** shows the reason |
| Start Exam and results both stop | A free Supabase project pauses after a week without use. Open both dashboards |

`APP_CONNECTION.md` explains how the two work together day to day. `QUESTION_GENERATOR.md` explains formats and question writing.
