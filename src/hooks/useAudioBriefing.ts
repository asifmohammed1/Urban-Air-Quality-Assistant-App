import { useCallback, useEffect, useState } from 'react';
import { safeFetchJson } from '../lib/http.ts';

interface TtsApiResponse {
  audioBase64?: string;
  fallbackSpeech?: boolean;
  text?: string;
}

interface ScopedBriefingState {
  key: string;
  audioUrl: string | null;
  isSpeakingLocal: boolean;
  audioError: string | null;
}

function cancelWebSpeech(): void {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

/** Manages Gemini WAV audio briefing synthesis with Web Speech fallback and clean lifecycle cancellation. */
export function useAudioBriefing(resetKey: string) {
  const [state, setState] = useState<ScopedBriefingState>({
    key: resetKey,
    audioUrl: null,
    isSpeakingLocal: false,
    audioError: null,
  });
  const [isGeneratingAudio, setIsGeneratingAudio] = useState(false);

  const isCurrent = state.key === resetKey;
  const audioUrl = isCurrent ? state.audioUrl : null;
  const isSpeakingLocal = isCurrent ? state.isSpeakingLocal : false;
  const audioError = isCurrent ? state.audioError : null;

  useEffect(() => {
    cancelWebSpeech();
    return () => {
      cancelWebSpeech();
    };
  }, [resetKey]);

  const playOrStop = useCallback(
    async (briefingText: string) => {
      if (isSpeakingLocal) {
        cancelWebSpeech();
        setState({ key: resetKey, audioUrl: null, isSpeakingLocal: false, audioError: null });
        return;
      }

      setIsGeneratingAudio(true);
      setState({ key: resetKey, audioUrl: null, isSpeakingLocal: false, audioError: null });

      try {
        let audioBase64: string | undefined;
        let fallbackText = briefingText;

        try {
          const payload = await safeFetchJson<TtsApiResponse>('/api/advisor/tts', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text: briefingText }),
          });
          audioBase64 = payload.audioBase64;
          if (payload.text) fallbackText = payload.text;
        } catch {
          audioBase64 = undefined;
        }

        if (audioBase64) {
          setState({
            key: resetKey,
            audioUrl: `data:audio/wav;base64,${audioBase64}`,
            isSpeakingLocal: false,
            audioError: null,
          });
          return;
        }

        if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
          window.speechSynthesis.cancel();
          const utterance = new SpeechSynthesisUtterance(fallbackText);
          utterance.rate = 0.98;
          utterance.onend = () =>
            setState((prev) =>
              prev.key === resetKey ? { ...prev, isSpeakingLocal: false } : prev
            );
          utterance.onerror = () =>
            setState((prev) =>
              prev.key === resetKey ? { ...prev, isSpeakingLocal: false } : prev
            );
          setState({ key: resetKey, audioUrl: null, isSpeakingLocal: true, audioError: null });
          window.speechSynthesis.speak(utterance);
          return;
        }

        throw new Error('Audio briefing is unavailable on this browser.');
      } catch (err) {
        setState({
          key: resetKey,
          audioUrl: null,
          isSpeakingLocal: false,
          audioError: err instanceof Error ? err.message : 'Audio briefing failed.',
        });
      } finally {
        setIsGeneratingAudio(false);
      }
    },
    [isSpeakingLocal, resetKey]
  );

  return {
    audioUrl,
    isSpeakingLocal,
    isGeneratingAudio,
    audioError,
    playOrStop,
  };
}
