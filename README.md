# Electronics VLSI Institute

Full-stack web application for **Electronics VLSI Institute**, built with zero external npm dependencies using Node.js (`node:http`, `node:sqlite`, `node:crypto`) and Tailwind CSS.

## Features

- **Courses & Syllabi**: 4 flagship VLSI courses (`Digital Design Circuits`, `RTL Design`, `Design Verification`, `Analog Circuit Design`) with 5-module roadmaps, open-source toolchains, and batch schedules.
- **University Core**: Interactive Year 1–4 curriculum explorer covering 24 ECE core subjects.
- **Demo Videos (YouTube)**: Course-filtered demo video gallery with embedded YouTube playback and admin upload/delete support.
- **Announcements, Flyers & Study Notes**: Admin-uploaded flyers, posters, PDFs, and reference notes with inline preview and file downloads.
- **Student & Admin Portals**: Session-authenticated Student Portal (course progress tracking, receipts, certificates) and Admin Console (video/flyer uploads, payment verification, enrolment & demo booking overview).
- **Payment Portal (UPI QR Scanner)**: Dynamic UPI QR scanner with UTR receipt submission and admin verification.
- **Public Certificate Registry & Demo Bookings**: Certificate ID verification and free demo class booking with WhatsApp integration.

## Running Locally

Requires **Node.js >= 22.5** (tested on Node.js v24.21.0).

```bash
node server.js
```

Open `http://127.0.0.1:3000` in your browser.

## Running Tests

```bash
node --test test/api.test.js
```
