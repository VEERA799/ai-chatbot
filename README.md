# Revolt x Gemini Live – Voice Assistant (Server-to-Server)

A minimal Node.js/Express app that proxies microphone audio from the browser to the **Gemini Live API** using a **server-to-server WebSocket** session and plays back the model’s real‑time spoken responses. It also mirrors the model’s text replies to a **Revolt** channel via the REST API.

## Quickstart

1) **Install**

```bash
cd revolt-voice-bot
npm install
cp .env.example .env
# then edit .env:
#  - GOOGLE_API_KEY=... (from https://aistudio.google.com )
#  - GEMINI_MODEL=gemini-2.5-flash-preview-native-audio-dialog  # required for submission
#  - REVOLT_BOT_TOKEN=...  (Create a bot and copy token)
#  - REVOLT_CHANNEL_ID=... (Target channel ID)
```

2) **Run**

```bash
npm run dev
# open http://localhost:3000
```

3) **Use**
 - Click **Start** → grant mic access → speak.
 - You can **interrupt** the AI by speaking; the UI also drops queued audio instantly to make the barge‑in feel snappy.
 - Toggle **Mute AI** to test latency without audio.
 - Type a line and press **Enter** to send **text** during a voice session.
 - Every AI reply is **posted to Revolt** (if env vars are set).

## Architecture

- Browser streams **PCM16 mono @16kHz** chunks to Node over `/live` (WS).
- Node creates a **Live API** session with `@google/genai` and relays chunks using `session.sendRealtimeInput(...)`.
- Live API returns **audio bytes (~24kHz PCM16)** and **structured server messages**; Node forwards audio to the browser and posts any **text** parts to Revolt.
- This is **server‑to‑server** (the API key never touches the browser).

## Notes

- For development you may temporarily use `gemini-2.0-flash-live-001` or `gemini-live-2.5-flash-preview` to avoid native‑audio model rate limits, but switch back to
  `gemini-2.5-flash-preview-native-audio-dialog` for the final run.
- The system prompt confines responses to **Revolt Motors** topics. Edit it in `server/index.js` or use the input on the page.
- Audio out is queued and can be **cleared on barge‑in** to improve perceived interruptibility; the model also natively supports interruption handling.

## Production tips

- Serve over **HTTPS** to avoid mixed‑content mic issues in browsers.
- Pin a specific `@google/genai` version and handle **onerror/onclose** to auto‑reconnect sessions.
- Consider using `inputAudioTranscription` / `outputAudioTranscription` in the Live config if you need guaranteed transcripts in a particular language.
- Implement VAD client‑side to avoid sending silence.

## License
MIT (demo code)
