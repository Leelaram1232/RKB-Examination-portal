# Connecting the RKB app and the exam portal

The app and the portal stay on their own Supabase projects. Their servers talk to each other with signed messages, using one shared secret. Neither side gets the other's keys, and only a student's app ID, name and batch are sent to the portal.

## How it works

1. **App → Admin → Tests → Create Test**, choose who writes it (one or more batches, chosen students, or all students) and tick **Online exam in the exam portal**. A draft exam appears in the portal with those students already added, and they get an invitation email with the details and link.
2. **Portal:** in **Edit Exam**, choose the **Exam Format** (JEE Main, JEE Advanced, AP or TG EAPCET), or set your own marks. Then add the questions, with the Question Generator or by hand, and press **Open exam to students** on the exam page.
3. **Student, on the exam day:** opens the link in the email on a laptop or desktop, signs in to the app's website and presses **Start Exam**. The exam opens in the browser with no email or password. The link works once, for 10 minutes. After a closed browser or lost connection, pressing Start Exam again continues the same exam.
4. **Portal:** press **Publish Results**. Marks and ranks go to the app, students who never started are marked absent, and families get a notification. Each student with a real email address also gets their marks and rank by email.

## Exams already in the portal

When creating a test in the app, tick **Online exam in the exam portal** and choose the exam under **Which exam?** The students you choose are added to it. The exam keeps its name, time, marks and questions, and stays open for registration on the website. Deleting the test in the app then removes only the link: the exam and its website registrations stay.

## Who can see an exam on the website

An exam created from the app is only for the students chosen in the app, so the website does not list it. To take other registrations too, turn on **Also open to everyone on this website** in the portal's **Edit Exam**, and check the registration dates.

## Fees

For a paid exam, **Edit Exam** asks what RKB app students pay: no fee (the default), a lower fee, or the same fee. Everyone else pays the full fee.

- **Added from the app:** the student sees the fee on the test and pays from there, also on a phone, before the exam can start.
- **Registering on the website:** the student pays the RKB price when the email and mobile number match an active student in the app. A student whose app login was generated is matched by mobile number and full name. Each student can use it once per exam.
- If the app cannot be reached, the student is asked to try again. Nobody is charged the full fee by mistake.
- Anyone who knows a student's email and mobile number could register as that student, so look over the registrations of a paid exam.

## Registering on the website

- The student gets an email from the portal as soon as they register: received, waiting for payment, or waiting for approval.
- When **I approve each registration myself** is off in **Edit Exam**, a registration is approved by itself: right after the payment, or at once for a free exam. The login details are emailed then.

## Good to know

- After submitting, students read that results come 15 to 20 minutes after the exam time. Results do not publish themselves: press **Publish Results** in that time. App students are taken back to the app after 15 seconds.
- **Edit Exam → Submit only when the time is over** keeps Submit off until the student's time ends. The exam is then submitted by itself.
- A result is emailed once per student, and again only if you unpublish and publish again. Students whose time is over but who never submitted are submitted when you publish, with the answers they had saved. **Email results** on the test in the app sends the ones that are missing, for example after the email account's daily limit.
- Exams do not open on phones or tablets. Registration, hall tickets and results still do.
- Installing the exam as a desktop app (**RKB Exam**, its own window with no address bar) is built but switched off: `EXAM_NEEDS_INSTALLED_APP` in `src/lib/desktopApp.ts`.
- An invitation goes out once per student. After an edit, only newly added students get one, or everyone if the date, time or duration changed. **Email invitations** on the test sends the missing ones, and can send to everyone again.
- Students whose email is a generated login have no mailbox. The app names them, so you can tell them yourself.
- Invitations use the same email account as fee reminders, so its daily limit is shared.
- Choose the students in the app. The fee is set in the portal. The name, date, time, duration and description can be changed in the app or in the portal, and the other side follows by itself. Total marks follow the portal.
- When the date, time or duration changes in the portal, students get a notification, and those who had an invitation get an email. For a very large exam, press **Email invitations** on the test in the app to send any that are left.
- Once a student has started, the app cannot move the exam: it goes back to the portal's date and time.
- If the app could not be told about a change, the portal says so. Press **Send to app again** on the exam page.
- Deleting the exam in the portal is shown on the test in the app. **Send again** there makes a new, empty exam.
- Corrected marks and recalculated ranks go to the app by themselves. **Unpublish** removes the results from the app.
- If the app cannot be reached, results are still published in the portal. The Results page says so and offers **Send to app again**.
- A student who started but has no submitted result is not marked absent. The Results page shows how many there are.
- Deleting the test in the app closes an exam that is only for app students. Its questions stay in the portal.
- Free Supabase projects pause after a week without use. If either one is paused, Start Exam and results stop. Open both the day before an exam.

## Set up

Follow `docs/DEPLOY.md` in the exam portal's folder. It covers both databases, the secrets, both websites and a trial run.
