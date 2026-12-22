# G-TEC HRMS mobile app

iPhone and Android app, built with Expo SDK 58 and Expo Router. **Screens only for now:** every screen runs on
sample data held in memory. It does not call the HRMS API, sign anyone in, save anything or send anything, and
restarting the app resets it.

## See it on a phone

```bash
cd mobile
npm install
npx expo start
```

Install Expo Go on the phone, then scan the QR code with it (Android) or with the Camera app (iPhone). The phone and
the computer must be on the same Wi-Fi. On an iPhone, Expo Go also needs the same free Expo account on both sides: run
`npx expo login` on the computer and sign in to Expo Go. Press `w` instead to open it in a browser.

On the sign-in screen, pick a sample person to see what their role sees:

| Person | Role | Extra screens |
| --- | --- | --- |
| Rahul Menon | Employee | |
| Priya Mathew | Department Manager | Team attendance, approvals inbox |
| Fathima Nazar | Area Coordinator | Trips, trip wallet, expenses |

Typing any email and password also works and opens Rahul's view.

## Where things are

- `src/app/`: one file per screen (Expo Router). `(tabs)/` holds Home, Attendance, Leave, Approvals and More.
- `src/components/`: shared parts. `icon.tsx` uses the same icon paths as the web app.
- `src/theme.ts`: colours, type and radii, taken from `app/globals.css` and PRD 7.14.
- `src/data/sample.ts`: all sample data. `src/data/store.tsx`: what the buttons do. These two files are what an API
  layer would replace.

`npm run typecheck` checks types.

## Not built

Real sign-in, API calls, location checks, push notifications, offline queue, camera and file upload, and payslip
PDFs. Their buttons show the intended result with sample data.

All screens at a glance: [docs/screens.jpg](docs/screens.jpg).
