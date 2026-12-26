# Connecting the RKB app and the exam portal

The app and the portal stay on their own Supabase projects. Their servers talk to each other with signed messages, using one shared secret. Neither side gets the other's keys, and only a student's app ID, name and batch are sent to the portal.

## How it works

1. **App → Admin → Tests → Create Test**, choose who writes it (one or more batches, chosen students, or all students) and tick **Online exam in the exam portal**. A draft exam appears in the portal with those students already added, and they get an invitation email with the details and link.
2. **Portal:** in **Edit Exam**, choose the **Exam Format** (JEE Main, JEE Advanced, AP or TG EAPCET), or set your own marks. Then add the questions, with the Question Generator or by hand, and press **Open exam to students** on the exam page.
3. **Student, before the exam day:** opens `https://www.rkbems.site/open` on a laptop or desktop, in Chrome or Edge, and installs **RKB Exam**.
4. **Student, on the exam day:** signs in to the app's website on that computer and presses **Start Exam**. The exam opens in the RKB Exam window with no email or password. A computer without RKB Exam is asked to install it first. The link works once, for 10 minutes. After a closed window or lost connection, pressing Start Exam again continues the same exam.
5. **Portal:** press **Publish Results**. Marks and ranks go to the app, students who never started are marked absent, and families get a notification.

Good to know:

- Exams do not open on phones or tablets. Registration, hall tickets and results still do.
- RKB Exam is this website installed as an app: its own icon and window, with no address bar. It does not lock the computer. The exam's proctoring settings still watch for leaving the window.
- It cannot be installed from Incognito, InPrivate or Guest windows, and some computer labs block installing. Open the address above on every lab computer before the exam day.
- An invitation goes out once per student. After an edit, only newly added students get one, or everyone if the date, time or duration changed. **Email invitations** on the test sends the missing ones, and can send to everyone again.
- Students whose email is a generated login have no mailbox. The app names them, so you can tell them yourself.
- Invitations use the same email account as fee reminders, so its daily limit is shared.
- Change the name, date, time and students in the app. Once a student has started, the date, time and duration stay fixed.
- Corrected marks and recalculated ranks go to the app by themselves. **Unpublish** removes the results from the app.
- If the app cannot be reached, results are still published in the portal. The Results page says so and offers **Send to app again**.
- A student who started but has no submitted result is not marked absent. The Results page shows how many there are.
- Deleting the test in the app closes the exam. Its questions stay in the portal.
- Free Supabase projects pause after a week without use. If either one is paused, Start Exam and results stop. Open both the day before an exam.

## Set up

Follow `docs/DEPLOY.md` in the exam portal's folder. It covers both databases, the secrets, both websites and a trial run.
