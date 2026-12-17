"use client";

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Volume2, Pause, Play, Square, Loader2 } from 'lucide-react';
import { getSettings } from '@/components/law-mate/services/dataService';
import {
  DEFAULT_AZURE_VOICE,
  getAudioUrl,
  isAzureUnavailable,
  normalizeLawTextForTTS,
  pickBrowserVoice,
  playAudioUrl,
  resetAudio,
  unlockAudio,
  TtsProvider,
} from '@/lib/tts';

interface ExamQuestionAudioPlayerProps {
  questionKey: string | number;
  facts?: string | null;
  prompt?: string | null;
  className?: string;
}

interface SpeechSegment {
  label: string;
  text: string;
}

const SPEED_OPTIONS = [0.85, 1.0, 1.2, 1.4];

function splitLongText(text: string, maxLen = 900): string[] {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  if (cleaned.length <= maxLen) return [cleaned];

  const chunks: string[] = [];
  let remaining = cleaned;
  while (remaining.length > 0) {
    if (remaining.length <= maxLen) {
      chunks.push(remaining);
      break;
    }
    let splitIdx = -1;
    for (const sep of [' ', '،', ',', ';', '.']) {
      const idx = remaining.lastIndexOf(sep, maxLen);
      if (idx > maxLen * 0.4 && idx > splitIdx) {
        splitIdx = idx + sep.length;
      }
    }
    if (splitIdx === -1) splitIdx = maxLen;
    chunks.push(remaining.slice(0, splitIdx).trim());
    remaining = remaining.slice(splitIdx).trim();
  }
  return chunks.filter(Boolean);
}

function buildSegments(facts?: string | null, prompt?: string | null): SpeechSegment[] {
  const segments: SpeechSegment[] = [];

  if (facts && facts.trim()) {
    const paragraphs = facts
      .split(/\n+/)
      .map(p => p.trim())
      .filter(Boolean);

    let isFirstFact = true;
    for (const para of paragraphs) {
      const chunks = splitLongText(para, 900);
      for (const chunk of chunks) {
        segments.push({
          label: 'กำลังอ่านข้อเท็จจริง',
          text: isFirstFact ? `ข้อเท็จจริง. ${chunk}` : chunk,
        });
        isFirstFact = false;
      }
    }
  }

  if (prompt && prompt.trim()) {
    const promptChunks = splitLongText(prompt.trim(), 900);
    promptChunks.forEach((chunk, idx) => {
      segments.push({
        label: 'กำลังอ่านประเด็นคำถาม',
        text: idx === 0 ? `ประเด็นที่ให้วินิจฉัย. ${chunk}` : chunk,
      });
    });
  }

  return segments;
}

export default function ExamQuestionAudioPlayer({
  questionKey,
  facts,
  prompt,
  className = '',
}: ExamQuestionAudioPlayerProps) {
  const [status, setStatus] = useState<'idle' | 'loading' | 'playing' | 'paused'>('idle');
  const [activeLabel, setActiveLabel] = useState<string>('');
  const [rate, setRate] = useState<number>(1.0);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const playTokenRef = useRef<number>(0);
  const usingBrowserRef = useRef<boolean>(false);
  const segmentsRef = useRef<SpeechSegment[]>([]);
  const rateRef = useRef<number>(1.0);

  // Sync initial speakingRate from user settings
  useEffect(() => {
    const settings = getSettings();
    const initialRate = settings.speakingRate || 1.0;
    setRate(initialRate);
    rateRef.current = initialRate;
  }, []);

  // Load browser SpeechSynthesis voices for fallback
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const loadVoices = () => setVoices(window.speechSynthesis.getVoices());
    loadVoices();
    if (window.speechSynthesis.onvoiceschanged !== undefined) {
      window.speechSynthesis.onvoiceschanged = loadVoices;
    }
    return () => {
      if (window.speechSynthesis.onvoiceschanged === loadVoices) {
        window.speechSynthesis.onvoiceschanged = null;
      }
    };
  }, []);

  const stopPlayback = useCallback(() => {
    playTokenRef.current += 1;
    usingBrowserRef.current = false;
    resetAudio(audioRef.current);
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setStatus('idle');
    setActiveLabel('');
  }, []);

  // Automatically stop when question changes or component unmounts
  useEffect(() => {
    stopPlayback();
    return () => {
      stopPlayback();
    };
  }, [questionKey, stopPlayback]);

  const speakWithBrowser = useCallback(
    (segments: SpeechSegment[], index: number, token: number, voiceURI?: string) => {
      if (token !== playTokenRef.current) return;
      if (index >= segments.length) {
        setStatus('idle');
        setActiveLabel('');
        usingBrowserRef.current = false;
        return;
      }

      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        setStatus('idle');
        setActiveLabel('');
        return;
      }

      usingBrowserRef.current = true;
      const seg = segments[index];
      setActiveLabel(seg.label);
      setStatus('playing');

      window.speechSynthesis.cancel();
      const clean = normalizeLawTextForTTS(seg.text);
      const utterance = new SpeechSynthesisUtterance(clean);
      utterance.rate = rateRef.current;

      const available = voices.length > 0 ? voices : window.speechSynthesis.getVoices();
      const selVoice = pickBrowserVoice(available, voiceURI);
      if (selVoice) utterance.voice = selVoice;
      else utterance.lang = 'th-TH';

      utterance.onend = () => {
        if (token !== playTokenRef.current) return;
        speakWithBrowser(segments, index + 1, token, voiceURI);
      };
      utterance.onerror = (e: SpeechSynthesisErrorEvent) => {
        if (e.error === 'canceled' || e.error === 'interrupted') return;
        if (token !== playTokenRef.current) return;
        setStatus('idle');
        setActiveLabel('');
        usingBrowserRef.current = false;
      };

      window.speechSynthesis.speak(utterance);
    },
    [voices]
  );

  const playSegment = useCallback(
    async (
      segments: SpeechSegment[],
      index: number,
      token: number,
      provider: TtsProvider,
      voiceURI: string
    ) => {
      if (token !== playTokenRef.current) return;
      if (index >= segments.length) {
        setStatus('idle');
        setActiveLabel('');
        return;
      }

      const seg = segments[index];
      setActiveLabel(seg.label);

      if (provider === 'browser' || (provider === 'azure' && isAzureUnavailable())) {
        speakWithBrowser(segments, index, token, voiceURI);
        return;
      }

      setStatus('loading');
      const selectedVoice = voiceURI || DEFAULT_AZURE_VOICE;
      const apiRate = provider === 'azure' ? rateRef.current : 1.0;

      try {
        const url = await getAudioUrl(seg.text, selectedVoice, apiRate, provider);
        if (token !== playTokenRef.current) return;

        // Pre-fetch next segment in background for seamless transitions
        if (index + 1 < segments.length) {
          getAudioUrl(segments[index + 1].text, selectedVoice, apiRate, provider).catch(() => {});
        }

        const el = audioRef.current ?? new Audio();
        audioRef.current = el;
        usingBrowserRef.current = false;
        setStatus('playing');

        const clientPlaybackRate = provider === 'azure' ? 1.0 : rateRef.current;
        await playAudioUrl(
          el,
          url,
          {
            onEnded: () => {
              if (token !== playTokenRef.current) return;
              void playSegment(segments, index + 1, token, provider, voiceURI);
            },
            onError: () => {
              if (token !== playTokenRef.current) return;
              speakWithBrowser(segments, index, token, voiceURI);
            },
          },
          clientPlaybackRate
        );
      } catch {
        if (token !== playTokenRef.current) return;
        speakWithBrowser(segments, index, token, voiceURI);
      }
    },
    [speakWithBrowser]
  );

  const handlePlayPause = () => {
    if (status === 'playing') {
      if (usingBrowserRef.current && typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.pause();
      } else if (audioRef.current) {
        audioRef.current.pause();
      }
      setStatus('paused');
      return;
    }

    if (status === 'paused') {
      if (usingBrowserRef.current && typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.resume();
        setStatus('playing');
      } else if (audioRef.current) {
        audioRef.current.play().catch(() => {});
        setStatus('playing');
      }
      return;
    }

    if (status === 'loading') {
      stopPlayback();
      return;
    }

    // Start fresh playback
    const segments = buildSegments(facts, prompt);
    if (segments.length === 0) return;

    segmentsRef.current = segments;
    const token = ++playTokenRef.current;

    // Unlock audio element synchronously inside click handler for mobile Safari
    const el = audioRef.current ?? new Audio();
    audioRef.current = el;
    unlockAudio(el);

    const settings = getSettings();
    const provider: TtsProvider = settings.ttsProvider || 'google';
    const voiceURI = settings.voiceURI || '';

    void playSegment(segments, 0, token, provider, voiceURI);
  };

  const handleCycleSpeed = () => {
    const currentIdx = SPEED_OPTIONS.findIndex(s => Math.abs(s - rate) < 0.05);
    const nextRate = SPEED_OPTIONS[(currentIdx + 1) % SPEED_OPTIONS.length];
    setRate(nextRate);
    rateRef.current = nextRate;

    if (audioRef.current && !usingBrowserRef.current) {
      audioRef.current.playbackRate = nextRate;
    }
  };

  const hasContent = Boolean((facts && facts.trim()) || (prompt && prompt.trim()));
  if (!hasContent) return null;

  return (
    <div className={`inline-flex items-center gap-1.5 flex-wrap ${className}`}>
      <button
        type="button"
        onClick={handlePlayPause}
        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer active:scale-95 ${
          status === 'playing'
            ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs hover:bg-indigo-700'
            : status === 'loading'
            ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
            : status === 'paused'
            ? 'bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100'
            : 'bg-indigo-50/80 text-indigo-700 border-indigo-200 hover:bg-indigo-100'
        }`}
        title={
          status === 'playing'
            ? 'หยุดอ่านชั่วคราว'
            : status === 'paused'
            ? 'อ่านต่อ'
            : 'อ่านออกเสียงคำถามข้อนี้'
        }
      >
        {status === 'loading' ? (
          <>
            <Loader2 size={14} className="animate-spin" />
            <span>กำลังเตรียมเสียง...</span>
          </>
        ) : status === 'playing' ? (
          <>
            <Pause size={14} />
            <span>{activeLabel || 'กำลังอ่าน...'}</span>
          </>
        ) : status === 'paused' ? (
          <>
            <Play size={14} />
            <span>อ่านต่อ</span>
          </>
        ) : (
          <>
            <Volume2 size={14} />
            <span>อ่านออกเสียงโจทย์</span>
          </>
        )}
      </button>

      {(status === 'playing' || status === 'paused' || status === 'loading') && (
        <button
          type="button"
          onClick={stopPlayback}
          className="p-1.5 rounded-xl border border-slate-200 bg-white text-slate-500 hover:text-rose-600 hover:border-rose-200 hover:bg-rose-50 transition-colors cursor-pointer"
          title="หยุดอ่าน"
        >
          <Square size={12} fill="currentColor" />
        </button>
      )}

      <button
        type="button"
        onClick={handleCycleSpeed}
        className="px-2 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 text-[11px] font-bold font-mono transition-colors cursor-pointer"
        title="เปลี่ยนความเร็วการอ่าน"
      >
        {rate.toFixed(rate % 1 === 0 ? 1 : 2).replace(/0$/, '')}x
      </button>
    </div>
  );
}
