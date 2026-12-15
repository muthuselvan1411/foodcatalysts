> Students sign up by verifying their email and creating a password. Login uses email and password, with email OTP available if the password is forgotten. Admins use email and password. Mobile OTP is disabled. For hosting, see [HOSTING_PLAN.md](HOSTING_PLAN.md).

# Food Catalysts Learning Platform

Your own website for selling and delivering:

1. **The PYQ Explanation Books**, in a secure reader. Students can read but can't download, print or copy.
2. **CBT mock tests and PYQ tests** that feel like the real exam (TCS iON / NTA style), with rank, analysis and in-app solutions. No PDF is ever given out.
3. **Razorpay payments**, which unlock access automatically.
4. **An admin panel** to upload books, import tests from Excel, manage students and watch security alerts.
5. **Recorded video classes**, encrypted (AES-128 HLS), with no download and a moving name watermark. Optional VdoCipher DRM.
6. **Live doubt sessions** on Google Meet or Zoom. The join link is shown only to paid students, starting 15 minutes before the class.
7. **Course contents**: chapter-wise notes and classes. Chapters not ready yet show **"Will be uploaded soon"**, and buyers get new chapters automatically.
8. **SEO-ready public pages**: home, course contents, syllabus, articles and a previous-papers catalogue, plus a sitemap, structured data and share previews. See **PROMOTION.md** for the growth plan.
9. **Free section** (a gold bar at the top of every page):
   - *Telegram Quiz Materials & Videos*: the 30-day challenge roadmap, each day's MCQs as a free test and the explanation video.
   - *Demo Classes* and *YouTube Classes*: embedded from YouTube.
   - A link to the daily 8 PM Telegram quiz.
10. **Easy quiz upload**: paste questions as plain text (number, A–D, `Answer:`, `Explanation:`), or upload Excel or CSV.
11. **Course pages** with a partner credit (e.g. "In association with Food Feeds") and a results poster. These appear only on the course page.
12. **An Android app** (in the `android/` folder) that blocks screenshots and screen recording completely.

---

## The honest truth about protection

No website or app in the world can stop someone from **photographing the screen with another phone**. Big platforms like Testbook and Kindle work under the same limit. This platform makes copying **very hard, slow and traceable**:

| Threat | What the platform does |
|---|---|
| Download the PDF | The PDF **never leaves the server**. Students get one page at a time as an image. |
| Print / Save as PDF | Ctrl+P and Ctrl+S are blocked, the print preview comes out blank, and every attempt is logged. |
| Right-click, copy, drag the image | Blocked. The page is painted on a canvas, so there's no image file to save. |
| Open the page link in a new tab, or let a script or AI agent pull the book | Page requests only work from inside the reader. **Rate limits** (20 pages a minute, 350 a day) stop bulk scraping, and every limit hit is logged. |
| Download a video class | No MP4 file is ever exposed. The video is cut into encrypted 6-second pieces, and the key goes only to the logged-in buyer (rate limited). The student's name, ID and phone number move across the video. For true DRM, which also blocks most screen recorders, connect VdoCipher (`VDOCIPHER_API_SECRET`). |
| Share the login with friends | Only one device can be signed in at a time. Log out before signing in on another device; device history and login events are recorded. |
| Screenshots / screen recording | **Android app:** fully blocked by the operating system (FLAG_SECURE). **Browser:** the page hides when the window loses focus or the PrintScreen key is pressed, but a browser can't fully block screenshots. |
| Photo of the screen, or a leaked screenshot | **The student's name, masked phone number, ID and the date and time are burned into every page image**, across the whole page and in a footer strip. A leaked page shows exactly who leaked it. The Admin → *Trace a leak* tool lists everyone who opened a given page. |

**Strongest setting:** set `BOOK_APP_ONLY=true`. Books then open only in the Android app, where screenshots are impossible. iPhone users would need the website, so turn this on only if your students mostly use Android. (A skilled person can fake the app identity, so the watermark and rate limits remain the real backstop.)

**What to tell students:** "Your name and number are printed on every page. Leaked pages are traced, and the account is blocked without refund." That warning is what really stops sharing.

---

## Features

**Students**
- Register and log in with email or mobile number. Reset devices through support.
- *My Books*: a secure reader with page jump, zoom and resume from the last page read.
- *Tests*: search and filter by exam, year, type and free/unlocked, like foodsciencedaily.
- The exam screen:
  - Instructions page with a consent checkbox.
  - Full screen, and a **server-side timer** that auto-submits at zero.
  - Section tabs and a palette with the 5 standard colours (Not Visited, Not Answered, Answered, Marked, Answered & Marked).
  - Save & Next, Mark for Review & Next, and Clear Response.
  - Answers are saved on every click, so the test **resumes after a power or network cut**.
  - Leaving full screen or switching tabs triggers warnings, and the test **auto-submits** after 5.
  - Questions load **one at a time**, and the answer key never reaches the browser during the test.
- Result:
  - Score, rank, percentile, accuracy, time taken, and topper and average scores.
  - Section-wise score and a question map.
  - Time spent per question.
- Solutions: one question at a time, inside the site, watermarked and copy-blocked.

**Admin** (`/admin`): Course chapters · Video classes (upload an MP4 with a progress bar) · Live sessions · Syllabus & articles (a Markdown editor with Google title and description fields, plus an optional public PDF) · and the items below
- Overview: students, paid students, revenue, attempts and alerts.
- Books: upload a PDF (it stays on the server).
- Tests: download the Excel template, import tests, set them free or published, and preview.
- Products: set the price, validity and what's included (books, single tests or all tests).
- Students: search, give a product (for cash or UPI payments), revoke, block, reset devices, and see each student's full activity log.
- Security alerts: print, save and screenshot-key attempts, developer tools, rate limits, device-limit hits, exam violations and fake-payment attempts.
- Trace a leak: shows who opened a given page.

---

## Folder structure

```
server.js            the web server
lib/                 settings, database, logins, page watermarking, Excel import
routes/              account, book reader, exams, payments, admin
public/              all web pages, styles and scripts
scripts/             create_admin.js, import_test.js, seed_content.js, pyq_to_excel.py
android/             Android Studio project for the secure app
samples/             a ready-made test: Meghalaya FSO 2025 (100 questions with explanations)
DEPLOY.md            step-by-step hosting guide
PROMOTION.md         SEO and marketing plan
```

## Run it on your computer (to try it out)

1. Install **Node.js 22.13 or later** (24 or 26 also work). Nothing else is needed: the PDF renderer, the database and ffmpeg for videos come with the site.
   - On Windows, you can simply double-click **Start Food Catalysts (Windows).bat** (see START HERE.txt).
   - Windows: use WSL.
2. Open the folder and run these commands:
   ```bash
   npm install
   cp .env.example .env
   node scripts/create_admin.js "Venkadesh B" you@example.com 9XXXXXXXXX "a-strong-password"
   node scripts/import_test.js samples/Meghalaya_FSO_2025.xlsx
   node scripts/seed_content.js        # 10 syllabus units, syllabus page, 30-day quiz roadmap
   node scripts/add_video.js Day1.mp4 "Day 1 explanation" --free --day 1   # optional
   npm start
   ```
3. Open http://localhost:3000. Log in as admin, upload a book PDF, and create a product.

## Adding tests

- **Easiest:** Admin → Tests → download the Excel template, fill in the questions, and upload.
- **From the Food Catalysts PYQ data:** `scripts/pyq_to_excel.py` turns the parsed PYQ files and explanation files into the Excel format. It uses Food Catalysts' answer where a key is disputed, and marks deleted questions so everyone gets the marks.
