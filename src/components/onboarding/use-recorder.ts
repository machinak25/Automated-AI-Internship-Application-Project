'use client';
// Reusable microphone recorder: explicit start/stop, bounded duration, converts to the canonical 16 kHz mono WAV the
// backend validates, and always stops tracks on unmount. The mic never starts without an explicit start() call.
import { useEffect, useRef, useState } from 'react';
import { recordingToWav } from '@/lib/voice-onboarding';

export type RecorderStatus = 'idle' | 'requesting' | 'recording' | 'converting';

export function useRecorder(maxSeconds = 30) {
  const [status, setStatus] = useState<RecorderStatus>('idle');
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState('');
  const [supported] = useState(() => typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getUserMedia === 'function'
    && typeof window !== 'undefined' && typeof window.MediaRecorder !== 'undefined' && typeof window.AudioContext !== 'undefined' && typeof window.OfflineAudioContext !== 'undefined');
  const recorder = useRef<MediaRecorder | null>(null), stream = useRef<MediaStream | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null), alive = useRef(true), onWav = useRef<(wav: Blob) => void>(() => {});
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; const r = recorder.current; if (r && r.state !== 'inactive') { r.onstop = null; r.stop(); }
      stream.current?.getTracks().forEach(t => t.stop()); if (timer.current) clearInterval(timer.current); };
  }, []);
  function cleanup() { stream.current?.getTracks().forEach(t => t.stop()); stream.current = null; if (timer.current) clearInterval(timer.current); timer.current = null; }
  async function start(handler: (wav: Blob) => void) {
    if (status !== 'idle') return;
    onWav.current = handler; setError(''); setElapsed(0); setStatus('requesting');
    try {
      const media = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!alive.current) { media.getTracks().forEach(t => t.stop()); return; }
      stream.current = media;
      const mime = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find(t => MediaRecorder.isTypeSupported(t));
      const r = new MediaRecorder(media, mime ? { mimeType: mime } : undefined); recorder.current = r;
      const chunks: Blob[] = []; let bytes = 0, oversize = false, failed = false;
      r.ondataavailable = e => { if (e.data.size) { bytes += e.data.size; if (bytes > 8 * 1024 * 1024) { oversize = true; if (r.state !== 'inactive') r.stop(); } else chunks.push(e.data); } };
      r.onerror = () => { failed = true; if (r.state !== 'inactive') r.stop(); cleanup(); if (alive.current) { setStatus('idle'); setError('Recording failed. Please try again or type your answer.'); } };
      r.onstop = async () => {
        cleanup(); if (!alive.current) return; setStatus('converting');
        try {
          if (failed) throw Error('Recording failed. Please try again.');
          if (oversize) throw Error('That recording is too long. Please record a shorter segment.');
          const wav = await recordingToWav(new Blob(chunks, { type: r.mimeType }));
          if (alive.current) onWav.current(wav);
        } catch (e) { if (alive.current) setError(e instanceof Error ? e.message : 'Recording could not be read.'); }
        finally { if (alive.current) setStatus('idle'); }
      };
      r.start(1000); setStatus('recording');
      const started = Date.now();
      timer.current = setInterval(() => { const sec = Math.floor((Date.now() - started) / 1000); setElapsed(sec); if (sec >= maxSeconds - 5 && r.state !== 'inactive') r.stop(); }, 250);
    } catch { cleanup(); if (alive.current) { setStatus('idle'); setError('Microphone access is unavailable. Allow it in your browser, or type your answer.'); } }
  }
  function stop() { recorder.current?.stop(); }
  return { status, elapsed, error, supported, start, stop, setError };
}
