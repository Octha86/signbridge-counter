// Cloudflare Workers entry point. The API key is provided as a secret:
//   wrangler secret put SIGN_SPEAK_API_KEY
// Never commit the real key to this repository.

const MAX_BODY_BYTES = 34000000;
const hits = new Map();

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

function checkRateLimit(ip) {
  const now = Date.now();
  const hourAgo = now - 60 * 60 * 1000;
  const dayAgo = now - 24 * 60 * 60 * 1000;
  const recent = (hits.get(ip) || []).filter((t) => t > dayAgo);
  const inLastHour = recent.filter((t) => t > hourAgo).length;
  if (inLastHour >= 5 || recent.length >= 30) {
    hits.set(ip, recent);
    return false;
  }
  recent.push(now);
  hits.set(ip, recent);
  return true;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const model = env.SIGN_SPEAK_MODEL || "iris.5.view";

    if (url.pathname === "/api/health" && request.method === "GET") {
      return json({
        ok: true,
        keyConfigured: Boolean(env.SIGN_SPEAK_API_KEY),
        model,
      });
    }

    if (url.pathname === "/api/recognize") {
      if (request.method !== "POST") {
        return json({ error: "Method not allowed." }, 405);
      }
      const ip = request.headers.get("CF-Connecting-IP") || "unknown";
      if (!checkRateLimit(ip)) {
        return json(
          { error: "Rate limit exceeded. Please wait and try again later." },
          429,
        );
      }
      if (!env.SIGN_SPEAK_API_KEY) {
        return json(
          { error: "Server is not configured: SIGN_SPEAK_API_KEY is missing." },
          500,
        );
      }
      const contentLength = Number(request.headers.get("content-length") || 0);
      if (contentLength > MAX_BODY_BYTES) {
        return json({ error: "Recording is too large." }, 413);
      }
      const text = await request.text();
      if (text.length > MAX_BODY_BYTES) {
        return json({ error: "Recording is too large." }, 413);
      }
      let payload;
      try {
        payload = JSON.parse(text || "{}");
      } catch {
        return json({ error: "Invalid JSON body." }, 400);
      }
      const videoBase64 = payload.videoBase64;
      const mimeType = payload.mimeType || "video/webm";
      if (typeof videoBase64 !== "string" || !videoBase64) {
        return json({ error: "Missing videoBase64." }, 400);
      }
      const upstream = await fetch(
        "https://api.sign-speak.com/v1/sign/translations",
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "X-API-Key": env.SIGN_SPEAK_API_KEY,
            "Idempotency-Key": crypto.randomUUID(),
          },
          body: JSON.stringify({
            model,
            input: { data: videoBase64, mime_type: mimeType },
            language: "en",
            sign_language: "ase",
            response_format: "json",
          }),
        },
      );
      const data = await upstream.json().catch(() => ({}));
      if (!upstream.ok) {
        return json(
          {
            error: "Sign-Speak request failed.",
            detail: JSON.stringify(data).slice(0, 500),
          },
          upstream.status,
        );
      }
      return json({ jobId: data.id, status: data.status, model }, 202);
    }

    if (url.pathname === "/api/result") {
      if (request.method !== "GET") {
        return json({ error: "Method not allowed." }, 405);
      }
      const id = url.searchParams.get("id");
      if (!id) {
        return json({ error: "Missing id." }, 400);
      }
      if (!env.SIGN_SPEAK_API_KEY) {
        return json(
          { error: "Server is not configured: SIGN_SPEAK_API_KEY is missing." },
          500,
        );
      }
      const upstream = await fetch(
        `https://api.sign-speak.com/v1/sign/translations/${encodeURIComponent(id)}`,
        {
          headers: { "X-API-Key": env.SIGN_SPEAK_API_KEY },
        },
      );
      const data = await upstream.json().catch(() => ({}));
      if (!upstream.ok) {
        return json(
          {
            error: "Sign-Speak request failed.",
            detail: JSON.stringify(data).slice(0, 500),
          },
          upstream.status,
        );
      }
      if (data.status !== "completed") {
        return json({ status: data.status }, 202);
      }
      const regions = (data.segments || []).map((s) => ({
        start: s.start,
        end: s.end,
        text: s.text,
        confidence: data.confidence ?? null,
      }));
      return json({
        status: "completed",
        model,
        regions,
        transcript: data.text || "",
        usage: data.usage ?? null,
      });
    }

    return env.ASSETS.fetch(request);
  },
};
