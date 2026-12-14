# Getting students to the website: SEO and promotion plan

## Part A: Get found on Google (SEO)

The site handles the main technical SEO:
- Pages are built on the server, so Google can read them.
- Every page has its own title, description and canonical address.
- WhatsApp and Telegram show a preview card when a link is shared.
- Structured data tells Google about your organisation, courses, FAQ, articles and practice tests.
- `sitemap.xml` and `robots.txt` are in place, and paid content is never exposed.

Search indexing is disabled until the public deployment uses `LIVE_SITE=true` and `BASE_URL=https://your-real-domain`. Keep `LIVE_SITE=false` on the laptop and test servers. Ranking is not guaranteed; Google needs to discover and evaluate useful public pages after the site is live.

What you need to do:

1. **Google Search Console** (free): after the public domain works, go to search.google.com/search-console, choose *Add property*, then the *URL prefix* method and the *HTML tag* option.
   - Copy the code from `content="…"` into `.env` as `GOOGLE_SITE_VERIFICATION=…` and run `pm2 restart foodcatalysts`. Then click *Verify*.
   - Go to *Sitemaps* and submit `sitemap.xml`. Check *Pages* every week for errors.
2. **Google Business Profile** (free): list "Food Catalysts – FSO Exam Coaching" with the website, the Telegram link and your category (Educational institution / Coaching center). It shows up for "FSO coaching near me" and builds trust.
3. **Pages that bring search traffic.** Write these in Admin → *Syllabus & articles*. Answer the student's question in your own words, cite official notifications when relevant, and link to a matching free test. Add enough detail to be useful; there is no required word count.

   | Page to write | Search terms it targets |
   |---|---|
   | TN MRB Food Safety Officer Syllabus 2026 (unit-wise, with the official PDF attached) | tn fso syllabus, tn mrb fso syllabus pdf |
   | FSSAI CFSO Syllabus and Exam Pattern | fssai cfso syllabus, central food safety officer exam pattern |
   | TN FSO Previous Year Question Papers (links to each /papers test) | tn fso previous year question paper, fso question paper pdf |
   | How to prepare for the TN FSO exam in 90 days | fso exam preparation, how to become food safety officer |
   | FSO eligibility, salary and selection process (Tamil Nadu) | food safety officer salary tamil nadu, fso eligibility |
   | FSS Act 2006: important sections for the FSO exam | fss act important sections mcq |
   | FSSAI regulations list (all 26) | fssai regulations list |
   | FSO exam notification / result / answer key updates (whenever they come out) | tn mrb fso notification 2026, fso answer key |

   - Also write a **Tamil-language version** of the top 2–3 pages. Publish them only if you can maintain them accurately.
   - Update the syllabus page when a new notification is released. Include the notification date and official source.
4. **Make every published test free to preview.** The `/papers/...` pages are public and indexed, so "Meghalaya FSO 2024 mock test" brings people in. Keep 3–5 tests **Free** as the hook.
5. **Links from your channels**:
   - Put the website in the YouTube channel banner, the About section and every video description, with a direct link to the matching test or syllabus page.
   - Pin it in the Telegram channel and add it to your Instagram bio.
   - These links help students find the site directly; search ranking effects vary.

## Part B: Promotion to the right people

**Who to reach:** B.Tech/M.Sc graduates in food technology, dairy technology, microbiology, biotechnology, chemistry, agriculture and veterinary sciences, plus pharmacy and medicine graduates eligible for FSO posts, and people already preparing for state FSO, CFSO, Food Analyst and Junior Analyst exams.

1. **A free All-India Mock Test every Sunday (the biggest driver).**
   - Announce it on Telegram, YouTube Community and WhatsApp on Thursday.
   - On Monday, post the top-10 leaderboard as an image (names with permission) with "Attempt it now: link".
   - The result page already has **WhatsApp and Telegram share buttons**. Students who share their score bring in their friends.
2. **YouTube:**
   - Post 5–8 minute "PYQ explained" videos, one paper at a time. Each video ends with "Take this paper as a real CBT test on our website", and the link to that paper's test is pinned in the comments.
   - Post Shorts with one MCQ each and "answer in the comments".
3. **Telegram:**
   - Post a daily MCQ poll, and every evening post the explanation with "Full explanation in the PYQ Explanation Book".
   - Every 2 weeks, run a free 30-minute live doubt session on Google Meet, open to everyone, and promote the course at the end.
4. **Colleges:**
   - Email or WhatsApp the HODs of food technology, microbiology and dairy colleges in Tamil Nadu (TNAU, TANUVAS, Anna University affiliated colleges and private colleges) with a free mock-test code for final-year students.
   - Offer a free 1-hour seminar: "Careers as a Food Safety Officer".
5. **Exam-notification moments:**
   - When MRB, TNPSC or FSSAI release a notification or answer key, publish an article the same day and post it everywhere.
   - These are the days when search traffic jumps.
6. **Referral:**
   - Give existing students a personal message: "Get ₹200 back for each friend who joins." Pay it manually at first, and automate it once it works.
7. **Paid ads** (only after the free steps work):
   - YouTube or Instagram ads of ₹200–500 a day, targeted at Tamil Nadu, ages 21–32, with interests in food technology, government jobs and TNPSC.
   - Send people to the free test, not straight to the payment page.

## Part C: Track what works
- **Search Console:** see which searches show your site and the click rate. Improve the titles of pages with many impressions but few clicks.
- **Admin overview:** check new students each week, paid students and revenue.
- Add `?ref=yt`, `?ref=tg` or `?ref=insta` to links you share, so you can tell later where students came from. Ask for a source report when you want it built.

> Before promoting the site publicly as its founder, make sure your government permission (sanction) for running the institute also covers this website and the paid courses.
