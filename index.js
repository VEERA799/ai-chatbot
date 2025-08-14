  import 'dotenv/config';
  import express from 'express';
  import { WebSocketServer } from 'ws';
  import { GoogleGenAI, Live, Modality } from '@google/genai';
  import { sendRevoltMessage } from './revolt.js';
  import path from 'path';
  import { fileURLToPath } from 'url';

  const __filename = fileURLToPath(import.meta.url);
  const __dirname = path.dirname(__filename);

  // ----- Express HTTP server to host the frontend -----
  const app = express();
  const PORT = process.env.PORT || 3000;
  app.use(express.static(path.join(__dirname, '..', 'web')));

  const server = app.listen(PORT, () => {
    console.log(`HTTP server listening on http://localhost:${PORT}`);
  });

  // ----- WebSocket server for browser <-> Node bridge -----
  const wss = new WebSocketServer({ server, path: '/live' });

  // One session per browser client
  wss.on('connection', async (ws) => {
    console.log('Client connected to /live');
    let session = null;
    let ai = null;
    let playing = false; // track if we're currently sending audio
    let pendingAudio = []; // queue to prevent flooding client

    const SYSTEM_PROMPT_DEFAULT = `
You are Rev, a friendly, concise, real‑time voice assistant for Revolt Motors.
Only answer questions about Revolt products, services, specs, pricing, availability,
financing, charging, delivery, service and test rides. If a question is unrelated
to Revolt, politely steer the user back to Revolt topics.
When the user sounds upset, acknowledge feelings briefly and stay helpful.
If you don't know, say so and offer the next best step (e.g., schedule a callback).
Keep responses short (one or two sentences) unless asked to elaborate.
`;

    const flushAudio = () => {
      if (playing) return;
      if (!pendingAudio.length) return;
      playing = true;
      // send in FIFO order
      const chunk = pendingAudio.shift();
      ws.send(JSON.stringify({ type: 'audio', mime: 'audio/pcm;rate=24000', data: chunk }));
      // throttle slightly to let browser queue
      setTimeout(() => { playing = false; flushAudio(); }, 10);
    };

    // Create a Live session when the browser says "start"
    async function startSession(systemPrompt) {
      ai = new GoogleGenAI({ apiKey: process.env.GOOGLE_API_KEY });
      const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash-preview-native-audio-dialog';
      session = await ai.live.connect({
        model,
        config: {
          responseModalities: [Modality.AUDIO],
          enableAffectiveDialog: true,
          systemInstruction: { role: 'user', parts: [{ text: systemPrompt || SYSTEM_PROMPT_DEFAULT }] }
        },
        callbacks: {
          onopen: () => {
            ws.send(JSON.stringify({ type: 'ready', model }));
          },
          onmessage: (event) => {
            const msg = event.data;
            // The SDK delivers either raw audio blobs or structured server messages.
            if (msg && msg instanceof Blob) {
              // Convert Blob to base64 for transport over WS
              const reader = new FileReader();
              reader.onloadend = () => {
                const base64 = reader.result.split(',')[1];
                pendingAudio.push(base64);
                flushAudio();
              };
              reader.readAsDataURL(msg);
              return;
            }
            // Structured messages can contain text turns
            try {
              const data = typeof msg === 'string' ? JSON.parse(msg) : msg;
              const turn = data?.serverContent?.modelTurn;
              if (turn?.parts?.length) {
                const textParts = turn.parts.filter(p => p.text).map(p => p.text).join(' ');
                if (textParts) {
                  ws.send(JSON.stringify({ type: 'text', text: textParts }));
                  // Mirror text to Revolt channel (fire-and-forget)
                  sendRevoltMessage(textParts).catch(err => console.error('Failed to post to Revolt:', err));
                }
              }
              if (data?.serverContent?.turnComplete) {
                ws.send(JSON.stringify({ type: 'end' }));
              }
            } catch (e) {
              // Best-effort: ignore parsing errors
            }
          },
          onerror: (e) => {
            console.error('Live session error:', e);
            ws.send(JSON.stringify({ type: 'error', error: e?.message || 'unknown error' }));
          },
          onclose: () => {
            ws.send(JSON.stringify({ type: 'closed' }));
          }
        }
      });
    }

    ws.on('message', async (raw) => {
      try {
        const { type, data, prompt } = JSON.parse(raw.toString());
        if (type === 'start') {
          await startSession(prompt);
        } else if (type === 'audio_chunk') {
          if (!session) return;
          // data is base64 PCM16 mono @16k from the browser worklet
          const bytes = Buffer.from(data, 'base64');
          // Send realtime audio to Gemini
          session.sendRealtimeInput({ media: new Blob([bytes], { type: 'audio/pcm;rate=16000' }) });
        } else if (type === 'stop') {
          if (!session) return;
          // Ask server to finish the current turn (optional, VAD usually handles it)
          session.sendClientContent({ turnComplete: true });
        } else if (type === 'user_text') {
          if (!session) return;
          session.sendClientContent({ turns: [{ role: 'user', parts: [{ text: data }] }], turnComplete: true });
        } else if (type === 'barge_in') {
          // Stop sending already queued audio to the browser to simulate barge-in UX
          pendingAudio = [];
          playing = false;
        }
      } catch (e) {
        console.error('WS parse error:', e);
      }
    });

    ws.on('close', () => {
      console.log('Client disconnected');
      try { session?.close(); } catch {}
      session = null;
    });
  });
