const $ = id => document.getElementById(id);
let blob = null, stream = null, recorder = null, chunks = [];

fetch('/api/health').then(r => r.json()).then(h => {
  $('health').textContent = h.keyConfigured
    ? `● API ready · model ${h.model}`
    : '○ API key not configured on server yet — UI works, translation needs SIGN_SPEAK_API_KEY.';
}).catch(() => $('health').textContent = '○ Server unreachable');

function setBlob(b, url) {
  blob = b;
  $('preview').src = url || URL.createObjectURL(b);
  $('preview').muted = false;
  $('sendBtn').disabled = false;
}
$('file').onchange = e => { const f = e.target.files[0]; if (f) setBlob(f); };

$('camBtn').onclick = async () => {
  stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
  $('preview').srcObject = stream; $('preview').muted = true; $('preview').play();
  $('recBtn').disabled = false;
};
$('recBtn').onclick = () => {
  if (recorder?.state === 'recording') { recorder.stop(); $('recBtn').textContent = '● Record signing'; return; }
  chunks = [];
  recorder = new MediaRecorder(stream, { mimeType: MediaRecorder.isTypeSupported('video/webm;codecs=vp9') ? 'video/webm;codecs=vp9' : 'video/webm' });
  recorder.ondataavailable = e => chunks.push(e.data);
  recorder.onstop = () => { $('preview').srcObject = null; setBlob(new Blob(chunks, { type: 'video/webm' })); };
  recorder.start(); $('recBtn').textContent = '■ Stop';
};

const toBase64 = b => new Promise((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(r.result.split(',')[1]);
  r.onerror = rej; r.readAsDataURL(b);
});

$('sendBtn').onclick = async () => {
  $('sendBtn').disabled = true;
  $('transcript').textContent = 'Translating with IRIS 5…';
  try {
    const started = Date.now();
    const videoBase64 = await toBase64(blob);
    const r = await fetch('/api/recognize', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ videoBase64, mimeType: blob.type || 'video/mp4' }),
    });
    let data = await r.json();
    if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
    if (data.jobId) {
      const deadline = Date.now() + 300000;
      while (data.status !== 'completed') {
        if (Date.now() > deadline) throw new Error('Timed out waiting for the result.');
        await new Promise(resolve => setTimeout(resolve, 5000));
        const pr = await fetch(`/api/result?id=${encodeURIComponent(data.jobId)}`);
        data = await pr.json();
        if (!pr.ok) throw new Error(data.error || ('HTTP ' + pr.status));
      }
    }
    data.elapsedMs = Date.now()-started;
    $('transcript').textContent = data.transcript || '(no signing recognized — try normal-speed conversational ASL, upper body in frame)';
    $('regions').innerHTML = data.regions.map(x =>
      `<p class="region">${x.start != null ? `[${x.start.toFixed(1)}–${x.end?.toFixed(1)}s] ` : ''}${x.text}${x.confidence != null ? ` · confidence ${(x.confidence * 100).toFixed(0)}%` : ''}</p>`).join('')
      + `<p class="region">Model ${data.model} · ${(data.elapsedMs / 1000).toFixed(1)}s</p>`;
    $('speakBtn').disabled = $('copyBtn').disabled = !data.transcript;
    if (data.transcript) {
      const li = document.createElement('li');
      li.textContent = `Visitor (ASL): ${data.transcript}`;
      $('log').prepend(li);
    }
  } catch (e) {
    $('transcript').textContent = `⚠ ${e.message}`;
  } finally { $('sendBtn').disabled = false; }
};

$('speakBtn').onclick = () => speechSynthesis.speak(new SpeechSynthesisUtterance($('transcript').textContent));
$('copyBtn').onclick = () => navigator.clipboard.writeText($('transcript').textContent);

['Hello, welcome!', 'Please take a queue number.', 'May I see your ID card?', 'Please wait a moment.', 'Your document is ready.', 'Thank you, have a good day.']
  .forEach(t => {
    const b = document.createElement('button');
    b.textContent = t;
    b.onclick = () => {
      $('replyDisplay').textContent = t;
      const li = document.createElement('li');
      li.textContent = `Officer: ${t}`;
      $('log').prepend(li);
    };
    $('replies').append(b);
  });
