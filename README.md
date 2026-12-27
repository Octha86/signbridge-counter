# SignBridge Counter

ASL-to-text kiosk for public service desks (village office, hospital, bank, licensing counter), built for the Sign-Speak IRIS 5 Hackathon.

A Deaf visitor signs in ASL to the camera or uploads a clip; Sign-Speak IRIS 5 translates it into large, readable English text for the officer. The officer can play the translation aloud and tap quick replies that are shown back to the visitor. A running two-way conversation log keeps both sides on one screen. No video is stored by the app.

## Why

Public counters rarely have a sign-language interpreter on site. SignBridge Counter turns any counter computer with a webcam into an accessible desk.

## Requirements

- Node.js 18 or newer (zero npm dependencies)
- A Sign-Speak API key with IRIS 5 access: https://client.sign-speak.com/portal/keys

## Run

```sh
cp .env.example .env   #   then put your key in .env, or export it directly:
SIGN_SPEAK_API_KEY=your_key_here node server.mjs
# open http://localhost:4173
```

The API key stays server-side in the environment. The browser only talks to this server's `/api/recognize` endpoint and never sees the key. Never commit a real key; `.env` is git-ignored.

Optional: `PORT` (default `4173`) and `SIGN_SPEAK_MODEL` (default `iris.5.view`; also `iris.5.glimpse`, `iris.5.glance`, `iris.5.gaze`).

## How the Sign-Speak API is used

- The browser records or uploads an ASL clip and sends it as base64 to the local server.
- The server calls `POST https://api.sign-speak.com/v1/sign/translations` with header `X-API-Key` and body:
  `{ model: "iris.5.view", input: { data: <base64 video>, mime_type: "video/mp4" }, language: "en", sign_language: "ase", response_format: "json" }`
- The API returns `202` with a queued job; the server polls `GET /v1/sign/translations/{id}` until the job completes.
- The returned text, timed segments, and confidence are displayed in large type, with optional text-to-speech playback and one-tap officer replies.

Note: use the **v1** API (`/v1/sign/translations`). Keys issued for v1 are rejected by the legacy unversioned `/recognize-sign` endpoint.

## Verified live test

On 27 December 2026, a Pexels ASL test clip (video 5211969, Pexels License) was translated live with `iris.5.view`:

- Text: “You. I'm going to show you”
- Confidence: 0.8207 (82%)
- Usage: 10.72 input seconds

## Project layout

```text
server.mjs        Zero-dependency Node server + Sign-Speak v1 integration
public/
  index.html      Kiosk UI
  app.js          Camera/upload, translation, quick replies, conversation log
  style.css       Large-type, high-contrast styling with visible focus states
.env.example      Environment template (no real key)
```

## Accessibility choices

- Large, high-contrast translation text readable across a counter
- Visible keyboard focus states
- One-tap quick replies, no typing under pressure
- `aria-live` regions for translation and replies
- No video stored by the app

## Backend verification
Sanitized live-test evidence, including endpoint, job lifecycle, result, confidence, and usage, is recorded in [VERIFICATION.md](VERIFICATION.md). No API key is included.


