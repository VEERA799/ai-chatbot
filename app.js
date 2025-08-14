const logEl = document.getElementById('log');
const txEl = document.getElementById('transcript');
const startBtn = document.getElementById('start');
const stopBtn = document.getElementById('stop');
const muteBtn = document.getElementById('mute');
const promptEl = document.getElementById('prompt');
const utterEl = document.getElementById('utter');

let ws;
let audioContext;
let audioQueue = [];
let isPlaying = false;
let micStream;
let workletNode;
let aiMuted = false;

function log(...args) {
  const line = args.map(a => typeof a === 'string' ? a : JSON.stringify(a)).join(' ');
  logEl.textContent += line + "\n";
  logEl.scrollTop = logEl.scrollHeight;
}

function appendText(text, who='AI') {
  const d = document.createElement('div');
  d.className = 'bubble';
  d.textContent = who + ': ' + text;
  txEl.appendChild(d);
  txEl.scrollTop = txEl.scrollHeight;
}

async function start() {
  if (ws && ws.readyState === WebSocket.OPEN) return;
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/live');
  ws.addEventListener('open', () => {
    ws.send(JSON.stringify({ type: 'start', prompt: promptEl.value }));
    log('WS connected');
  });
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.type === 'ready') {
      log('Session ready:', msg.model);
      startMic();
    } else if (msg.type === 'audio') {
      if (aiMuted) return;
      enqueueAudioBase64(msg.data);
    } else if (msg.type === 'text') {
      appendText(msg.text, 'Rev');
    } else if (msg.type === 'error') {
      log('Error:', msg.error);
    }
  });
  ws.addEventListener('close', () => log('WS closed'));
}

async function startMic() {
  audioContext = audioContext || new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 48000 });
  await audioContext.audioWorklet.addModule('./pcm-worklet.js');
  micStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: false });
  const micSource = audioContext.createMediaStreamSource(micStream);
  workletNode = new AudioWorkletNode(audioContext, 'pcm16k-writer');
  workletNode.port.onmessage = (ev) => {
    const base64 = ev.data;
    ws?.send(JSON.stringify({ type: 'audio_chunk', data: base64 }));
    // Barge‑in UX: drop queued AI audio whenever the user speaks
    if (audioQueue.length || isPlaying) {
      ws?.send(JSON.stringify({ type: 'barge_in' }));
      audioQueue = [];
      isPlaying = false;
    }
  };
  micSource.connect(workletNode);
  workletNode.connect(audioContext.destination); // keep node alive
}

function stopAll() {
  ws?.send(JSON.stringify({ type: 'stop' }));
  micStream?.getTracks().forEach(t => t.stop());
  workletNode?.disconnect();
  ws?.close();
  ws = null;
}

// ---- Audio playback (24k PCM Int16 coming from server) ----
async function enqueueAudioBase64(b64) {
  const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  const pcm16 = new Int16Array(bytes.buffer);
  const float32 = new Float32Array(pcm16.length);
  for (let i = 0; i < pcm16.length; i++) {
    float32[i] = Math.max(-1, Math.min(1, pcm16[i] / 32768));
  }
  const ctx = audioContext || new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 48000 });
  const buf = ctx.createBuffer(1, float32.length, 24000); // Gemini outputs 24kHz
  buf.copyToChannel(float32, 0);
  audioQueue.push(buf);
  if (!isPlaying) playNext();
}

function playNext() {
  if (!audioQueue.length) { isPlaying = false; return; }
  isPlaying = true;
  const buf = audioQueue.shift();
  const src = (audioContext || new AudioContext()).createBufferSource();
  src.buffer = buf;
  src.connect(audioContext.destination);
  src.onended = () => { isPlaying = false; playNext(); };
  src.start();
}

startBtn.onclick = start;
stopBtn.onclick = stopAll;
muteBtn.onclick = () => { aiMuted = !aiMuted; muteBtn.textContent = aiMuted ? 'Unmute AI' : 'Mute AI'; };

// Send typed user text (useful for quick tests)
utterEl.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.currentTarget.value.trim()) {
    ws?.send(JSON.stringify({ type: 'user_text', data: e.currentTarget.value.trim() }));
    appendText(e.currentTarget.value.trim(), 'You');
    e.currentTarget.value = '';
  }
});
