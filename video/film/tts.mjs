// ElevenLabs TTS with character timestamps. Usage: node el/tts.mjs <voiceId> <outBase> "<text>"
import { writeFileSync } from 'node:fs';
const [voice, out, text] = process.argv.slice(2);
const key = process.env.ELEVENLABS_API_KEY;
if (!key) throw new Error('ELEVENLABS_API_KEY is not set');
const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voice}/with-timestamps?output_format=mp3_44100_128`, {
  method: 'POST',
  headers: { 'xi-api-key': key, 'content-type': 'application/json' },
  body: JSON.stringify({ text, model_id: 'eleven_multilingual_v2', voice_settings: { stability: 0.5, similarity_boost: 0.75, style: 0.15, use_speaker_boost: true } }),
});
const j = await res.json();
if (!res.ok) { console.error(res.status, JSON.stringify(j).slice(0, 300)); process.exit(1); }
writeFileSync(`${out}.mp3`, Buffer.from(j.audio_base64, 'base64'));
const a = j.alignment;
const words = [];
let cur = null;
a.characters.forEach((ch, i) => {
  if (/\s/.test(ch)) { if (cur) { words.push(cur); cur = null; } return; }
  if (!cur) cur = { w: '', s: a.character_start_times_seconds[i], e: 0 };
  cur.w += ch; cur.e = a.character_end_times_seconds[i];
});
if (cur) words.push(cur);
writeFileSync(`${out}.json`, JSON.stringify({ text, words }, null, 1));
console.log(out, words.length, 'words, ends', words.at(-1)?.e.toFixed(2));
