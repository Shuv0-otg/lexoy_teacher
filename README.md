# Lexoy Teacher Panel

Teacher-only exam authoring panel for Lexica and Othoy. The site is plain HTML/CSS/JavaScript and uses a Google Apps Script backend bound to a separate Teacher Google Sheet.

## Exam behavior

- Teachers sign in using an active `Teachers` sheet row matching username, email, and phone, then verify a 6-digit email code.
- Teachers create multiple-choice papers with 2–8 options per question, per-question points and optional negative marks, a time limit, a target site, and scheduled start/end times. Times use the teacher browser’s local timezone.
- Students use their existing Lexica/Othoy account. The backend verifies the account session against the main Lexoy user sheet.
- Students can make one attempt during the scheduled live window and one extra archive practice attempt after the exam ends. The timer is enforced by the server; selected answers autosave.
- Students see their score after submitting. Correct answers are revealed after the scheduled end. Teachers can see names and marks only while an exam is live. Archived marks are available in Lexoy Moderator.
- Correct choices stay in the Teacher Sheet and are never included in the question payload sent to students.

## Set up the Teacher Sheet and API

1. Create a new Google Sheet and open **Extensions → Apps Script** from that sheet.
2. Paste `backend/Code.gs`, save, and run `setup()` once. It creates the required tabs and script properties.
3. In the `Teachers` tab, add one row per approved teacher: `username`, `email`, `phone`, `active` (`true`).
4. In this script's **Project Settings → Script Properties**, add `LEXOY_PEPPER` with the exact `PEPPER` value from the main Lexica Apps Script. The main sheet ID is configured in `CFG.LEXOY_SHEET_ID` and should match the ID used by Lexoy Moderator.
5. Deploy as **Web app**, executing as **Me**, with access set to **Anyone**. Copy the `/exec` URL.
6. The supplied `/exec` URL is now configured in `teacher.js` and in the Lexica and Othoy copies of `live-exams.js`. If you create a different deployment later, replace the URL in all three files.
7. Host this folder on a static site. Treat the URL as public: access is enforced by the backend teacher allowlist and OTP, not by hiding the page.
8. Copy `live-exams.html` and `live-exams.js` into both the Lexica Pages root (`lexica-V8/lexica-v8/`) and Othoy Pages root (`Othoy-v2/`). In the Othoy HTML, set `lang="bn"` and `data-site="othoy"`; Lexica uses `lang="en"` and `data-site="lexica"`. Both index pages link to this student page as **Live exams**.

## Show exam scores to the moderator

1. In the moderator Apps Script **Project Settings → Script Properties**, add `TEACHER_SHEET_ID` with the ID of the new Teacher Sheet.
2. Deploy a new version of the moderator web app after updating `lexoy-moderator/backend/Code.gs`.
3. Deploy the updated moderator `index.html` to its Pages site. The new results table shows submitted scores, including archived practice marks.

## Data tabs

`Teachers`, `TeacherOtps`, and `TeacherSessions` control teacher access. `Exams` stores exam settings, `ExamQuestions` stores question text and answer keys, and `Attempts` stores student identity, timer state, saved answers, and scores. Keep the Teacher Sheet and its Apps Script restricted to the owner.

Google Apps Script and Sheets have per-user quotas and execution limits. This implementation is intended for modest cohorts; monitor Apps Script executions and quotas before using it for a large simultaneous exam.
