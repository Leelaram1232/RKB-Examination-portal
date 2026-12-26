# Connecting the RKB app and the exam portal

The app and the portal stay on their own Supabase projects. Their servers talk to each other with signed messages, using one shared secret. Neither side gets the other's keys, and only a student's app ID, name and batch are sent to the portal.

## How it works

1. **App → Admin → Tests → Create Test**, tick **Online exam in the exam portal**. A draft exam appears in the portal with that batch's students already added.
2. **Portal:** in **Edit Exam**, choose the **Exam Format** (JEE Main, JEE Advanced, AP or TG EAPCET), or set your own marks. Then add the questions, with the Question Generator or by hand, and press **Open exam to students** on the exam page.
3. **Student:** taps **Start Exam** in the app on the exam day. The exam opens with no email or password. The link works once, for 2 minutes. After a closed browser or lost connection, tapping Start Exam again continues the same exam.
4. **Portal:** press **Publish Results**. Marks and ranks go to the app, students who never started are marked absent, and families get a notification.

Good to know:

- Change the name, date, time and students in the app. Once a student has started, the date, time and duration stay fixed.
- Corrected marks and recalculated ranks go to the app by themselves. **Unpublish** removes the results from the app.
- If the app cannot be reached, results are still published in the portal. The Results page says so and offers **Send to app again**.
- A student who started but has no submitted result is not marked absent. The Results page shows how many there are.
- Deleting the test in the app closes the exam. Its questions stay in the portal.
- Free Supabase projects pause after a week without use. If either one is paused, Start Exam and results stop. Open both the day before an exam.

## Set up

Follow `docs/DEPLOY.md` in the exam portal's folder. It covers both databases, the secrets, both websites and a trial run.
