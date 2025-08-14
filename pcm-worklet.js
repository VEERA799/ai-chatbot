// AudioWorkletProcessor to downsample microphone audio to PCM16 mono @16kHz
class PCM16KWriter extends AudioWorkletProcessor {
  constructor() {
    super();
    this._buffer = [];
    this._prevL = 0;
    this._prevR = 0;
    this._ratio = sampleRate / 16000;
    this._carry = 0;
  }
  process(inputs) {
    const input = inputs[0];
    if (!input || !input.length) return true;
    const channel = input[0]; // mono
    // Simple resample: pick every Nth sample (ok for speech demos)
    for (let i = 0; i < channel.length; i += this._ratio) {
      const s = channel[Math.floor(i)] || 0;
      // convert to int16
      const v = Math.max(-1, Math.min(1, s));
      const i16 = v < 0 ? v * 0x8000 : v * 0x7FFF;
      this._buffer.push(i16);
    }
    // Flush about every ~100ms of audio (1600 samples)
    if (this._buffer.length >= 1600) {
      const chunk = new Int16Array(this._buffer.splice(0, 1600));
      const bytes = new Uint8Array(chunk.buffer);
      // base64 encode
      let bin = '';
      for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      const b64 = btoa(bin);
      this.port.postMessage(b64);
    }
    return true;
  }
}
registerProcessor('pcm16k-writer', PCM16KWriter);
