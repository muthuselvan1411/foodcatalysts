// All settings come from environment variables (see .env.example).
const path = require('path');
const fs = require('fs');

// tiny .env loader (no extra dependency)
const envFile = path.join(__dirname, '..', '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

const num = (k, d) => (process.env[k] !== undefined && process.env[k] !== '' ? Number(process.env[k]) : d);
const bool = (k, d) => (process.env[k] ? /^(1|true|yes)$/i.test(process.env[k]) : d);

module.exports = {
  PORT: num('PORT', 3000),
  SITE_NAME: process.env.SITE_NAME || 'Food Catalysts',
  BASE_URL: process.env.BASE_URL || 'http://localhost:3000',
  DATA_DIR: process.env.DATA_DIR || path.join(__dirname, '..', 'data'),
  COOKIE_SECURE: bool('COOKIE_SECURE', false),          // true in production (HTTPS)
  // true on the public website: demo payments, demo OTP and the practice admin can never be used
  LIVE_SITE: bool('LIVE_SITE', false),
  SESSION_DAYS: num('SESSION_DAYS', 30),

  SITE_DESCRIPTION: process.env.SITE_DESCRIPTION || 'Food Catalysts: TN MRB FSO, FSSAI CFSO and state Food Safety Officer exam preparation. Previous year papers with detailed explanations, real-exam CBT mock tests, syllabus and study notes.',
  GOOGLE_SITE_VERIFICATION: process.env.GOOGLE_SITE_VERIFICATION || '',   // Google Search Console HTML-tag code
  YOUTUBE_URL: process.env.YOUTUBE_URL || 'https://www.youtube.com/@Foodcatalysts',
  TELEGRAM_URL: process.env.TELEGRAM_URL || 'https://t.me/FSSAIFSO',
  TELEGRAM_DISCUSSION_URL: process.env.TELEGRAM_DISCUSSION_URL || 'https://t.me/food_safety_officer_discussion',
  QUIZ_CHALLENGE_TITLE: process.env.QUIZ_CHALLENGE_TITLE || '30-Day Daily Quiz Challenge',
  QUIZ_TIME: process.env.QUIZ_TIME || '8:00 PM IST',
  CONTACT_PHONE: process.env.CONTACT_PHONE || '',

  // account sharing controls
  MAX_DEVICES: num('MAX_DEVICES', 2),                  // devices per account
  SINGLE_SESSION: bool('SINGLE_SESSION', true),        // new login logs out the old one

  // secure book viewer
  PAGE_DPI: num('PAGE_DPI', 150),                      // page image sharpness for phones / normal view (A4 ≈ 1240 px wide)
  PAGE_DPI_HD: num('PAGE_DPI_HD', 220),                // sharper level for big / high-density screens and zoom (A4 ≈ 1820 px)
  PAGE_QUALITY: num('PAGE_QUALITY', 88),               // JPEG quality of page images (1–100)
  PAGES_PER_MINUTE: num('PAGES_PER_MINUTE', 20),
  PAGES_PER_DAY: num('PAGES_PER_DAY', 350),
  BOOK_APP_ONLY: bool('BOOK_APP_ONLY', false),         // true = book opens only in the Android app
  APP_UA_TOKEN: process.env.APP_UA_TOKEN || 'FoodCatalystsApp',

  // video classes
  VIDEO_HEIGHT: num('VIDEO_HEIGHT', 720),
  VDOCIPHER_API_SECRET: process.env.VDOCIPHER_API_SECRET || '',   // optional DRM service
  LIVE_JOIN_EARLY_MIN: num('LIVE_JOIN_EARLY_MIN', 15),          // join link appears this many minutes before start

  // exams
  FOCUS_VIOLATION_LIMIT: num('FOCUS_VIOLATION_LIMIT', 5), // leaving full screen / switching tabs this many times auto-submits

  // payments (Razorpay)
  RAZORPAY_KEY_ID: process.env.RAZORPAY_KEY_ID || '',
  RAZORPAY_KEY_SECRET: process.env.RAZORPAY_KEY_SECRET || '',
  RAZORPAY_WEBHOOK_SECRET: process.env.RAZORPAY_WEBHOOK_SECRET || '',
  RESEND_API_KEY: process.env.RESEND_API_KEY || '',
  EMAIL_FROM: process.env.EMAIL_FROM || '',
  GMAIL_ADDRESS: process.env.GMAIL_ADDRESS || '',
  GMAIL_APP_PASSWORD: process.env.GMAIL_APP_PASSWORD || '',

  // OTP login by SMS (MSG91). Leave empty while testing: then the demo OTP can be used.
  SMS_PROVIDER: process.env.SMS_PROVIDER || '',              // msg91
  MSG91_AUTHKEY: process.env.MSG91_AUTHKEY || '',
  MSG91_TEMPLATE_ID: process.env.MSG91_TEMPLATE_ID || '',     // DLT-approved OTP template
};
