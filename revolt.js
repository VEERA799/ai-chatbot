import 'dotenv/config';

export async function sendRevoltMessage(text) {
  try {
    const token = process.env.REVOLT_BOT_TOKEN;
    const channelId = process.env.REVOLT_CHANNEL_ID;
    if (!token || !channelId) return;
    const res = await fetch(`https://api.revolt.chat/channels/${channelId}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Bot-Token': token
      },
      body: JSON.stringify({ content: text })
    });
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Revolt API ${res.status}: ${body}`);
    }
  } catch (e) {
    console.error('[Revolt] send failed:', e.message);
  }
}
