# Backend verification — SignBridge Counter

Sanitized record of the live Sign-Speak IRIS 5 test run on 27 December 2026. No API key, authorization header value, or account credential is included.

## Request

POST https://api.sign-speak.com/v1/sign/translations
X-API-Key: [redacted]
Content-Type: application/json

Body fields: model iris.5.view; input.data [base64 video omitted]; input.mime_type video/mp4; language en; sign_language ase; response_format json.

Test input: Pexels ASL video 5211969, used under the Pexels License. The clip contains burned-in overlay text, “WHERE ARE YOU FROM?”; that overlay is not treated as annotated ground truth.

## Job lifecycle

- Initial response: HTTP 202, job queued.
- Polling: GET /v1/sign/translations/{id}.
- Observed states: queued → in_progress → completed.
- Job ID: slrtx_9f0ce6c9919e4f5e8bc67ee040fc48dc.
- Elapsed time: about 29 seconds.

## Result returned by IRIS 5

- Model: iris.5.view
- Status: completed
- Text: “You. I'm going to show you”
- Confidence: 0.8207142938985917
- Segments: 1.32–2.56s “You.”; 4.80–5.88s “I'm going to show you”
- Usage: 10.72 input seconds

The translation is shown exactly as returned, without cherry-picking or correction, even though it differs from the clip's burned-in overlay text.

## Security boundary

- The browser sends the clip only to this app's local /api/recognize endpoint.
- The Node server reads SIGN_SPEAK_API_KEY from its environment and calls Sign-Speak server-side.
- The key is never sent to the browser and is not committed to this repository.
- .env is git-ignored; .env.example contains only a placeholder.
