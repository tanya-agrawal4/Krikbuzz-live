import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError, askMatch } from '../lib/api';
import type { MatchSummary } from '../types/cricket';

interface AskMatchViewProps {
  match: MatchSummary;
}

interface QaItem {
  id: string;
  question: string;
  answer: string;
}

interface SpeechRecognitionResultEvent {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}

interface SpeechRecognitionErrorEvent {
  error: string;
}

interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechRecognitionResultEvent) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type SpeechRecognitionConstructor = new () => BrowserSpeechRecognition;

function getSpeechRecognitionConstructor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

const SUGGESTED_QUESTIONS = [
  'Who is the current top scorer?',
  'What is the current run rate?',
  'How many balls are remaining?',
  'Who has taken the most wickets?',
  'How many runs are required to win?',
  'How many boundaries have been scored?',
];

export function AskMatchView({ match }: AskMatchViewProps) {
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<QaItem[]>([]);

  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const speechSupported = getSpeechRecognitionConstructor() !== null;

  useEffect(() => {
    return () => {
      recognitionRef.current?.abort();
      recognitionRef.current = null;
    };
  }, []);

  function toggleVoiceCapture() {
    const Recognition = getSpeechRecognitionConstructor();
    if (!Recognition) {
      setVoiceNotice('Voice recognition is not supported in this browser. Use keyboard input.');
      return;
    }

    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    setError(null);
    setVoiceNotice('Listening… Speak your question, then review and edit before submitting.');

    try {
      const recognition = new Recognition();
      recognition.lang = 'en-IN';
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;

      recognition.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript?.trim() ?? '';
        if (transcript) {
          // Put recognized speech into the editable input so the user can review/edit before submitting.
          setQuestion(transcript);
          setVoiceNotice('Voice captured. Review or edit your question below, then press Ask.');
        } else {
          setVoiceNotice('No speech detected. Try again or type your question.');
        }
      };

      recognition.onerror = (event) => {
        setListening(false);
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          setVoiceNotice('Microphone access was denied. You can continue using keyboard input.');
        } else {
          setVoiceNotice('Could not capture voice input. Try again or use keyboard input.');
        }
      };

      recognition.onend = () => {
        setListening(false);
        recognitionRef.current = null;
      };

      recognitionRef.current = recognition;
      setListening(true);
      // Microphone access is requested ONLY after explicit user button click.
      recognition.start();
    } catch {
      setListening(false);
      setVoiceNotice('Unable to start voice recognition. Use keyboard input.');
    }
  }

  async function submitQuestion(text: string) {
    const trimmed = text.trim();
    if (trimmed.length < 2 || asking) {
      return;
    }

    setAsking(true);
    setError(null);
    setVoiceNotice(null);
    try {
      const response = await askMatch(match.id, trimmed);
      setHistory((prev) => [
        {
          id: `${Date.now()}-${prev.length}`,
          question: trimmed,
          answer: response.answer,
        },
        ...prev,
      ]);
      setQuestion('');
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) {
        setError(err.message);
      } else if (err instanceof ApiError && err.status === 503) {
        setError('AI provider is temporarily unavailable. Please try again shortly.');
      } else {
        setError(err instanceof Error ? err.message : 'Unable to answer right now.');
      }
    } finally {
      setAsking(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submitQuestion(question);
  }

  return (
    <section
      aria-labelledby="ask-match-heading"
      className="overflow-hidden rounded-lg border border-[#24324d] bg-[#111b2e]"
    >
      <div className="border-b border-[#24324d] px-4 py-4 sm:px-6">
        <p className="text-xs font-medium uppercase tracking-wider text-emerald-400">
          Grounded Assistant
        </p>
        <h2 id="ask-match-heading" className="mt-1 text-lg font-semibold text-white">
          Ask the Match
        </h2>
        <p className="mt-1 text-xs text-slate-400">
          Answers are derived strictly from verified{' '}
          <strong className="text-slate-200">simulated match data</strong> (cycle #
          {match.currentCycleNumber}) and validated against backend statistics.
        </p>
      </div>

      <div className="space-y-5 p-4 sm:p-6">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
            Suggested Questions
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {SUGGESTED_QUESTIONS.map((item) => (
              <button
                key={item}
                type="button"
                disabled={asking}
                onClick={() => void submitQuestion(item)}
                className="min-h-[34px] rounded-md border border-[#2f4060] bg-[#0b1220] px-3 py-1.5 text-left text-xs text-slate-200 transition-colors hover:border-emerald-500/50 hover:text-emerald-200 disabled:opacity-50"
              >
                {item}
              </button>
            ))}
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-2.5">
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="min-w-0 flex-1">
              <label htmlFor="ask-match-input" className="sr-only">
                Ask a question about the match
              </label>
              <input
                id="ask-match-input"
                type="text"
                maxLength={300}
                value={question}
                onChange={(event) => {
                  setQuestion(event.target.value);
                  if (error) setError(null);
                }}
                placeholder="Ask about top scorer, run rate, chase target, wickets, or boundaries…"
                disabled={asking}
                className="min-h-[42px] w-full rounded-md border border-[#2f4060] bg-[#0b1220] px-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none disabled:opacity-60"
              />
            </div>

            {speechSupported && (
              <button
                type="button"
                onClick={toggleVoiceCapture}
                disabled={asking}
                aria-pressed={listening}
                className={`min-h-[42px] shrink-0 rounded-md border px-3.5 text-xs font-medium transition-colors disabled:opacity-50 ${
                  listening
                    ? 'border-red-400 bg-red-500/20 text-red-200'
                    : 'border-[#2f4060] bg-[#162238] text-slate-200 hover:border-emerald-500/50 hover:text-white'
                }`}
              >
                {listening ? 'Stop mic' : 'Voice'}
              </button>
            )}

            <button
              type="submit"
              disabled={asking || question.trim().length < 2}
              className="min-h-[42px] shrink-0 rounded-md bg-emerald-500 px-5 text-sm font-semibold text-slate-950 transition-colors hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {asking ? 'Checking…' : 'Ask'}
            </button>
          </div>

          {!speechSupported && (
            <p className="text-[11px] text-slate-500">
              Voice input is unavailable in this browser — keyboard input is ready above.
            </p>
          )}

          {voiceNotice && (
            <p
              role="status"
              className="rounded-md border border-[#2f4060] bg-[#0b1220] px-3 py-2 text-xs text-slate-300"
            >
              {voiceNotice}
            </p>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-md border border-red-500/40 bg-red-500/12 px-3 py-2 text-xs text-red-200"
            >
              {error}
            </div>
          )}
        </form>

        <div className="border-t border-[#1e2c45] pt-4">
          {asking && history.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-400">
              Checking verified match statistics…
            </p>
          ) : history.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-400">
              Pick a suggested question or ask your own above. Unrelated questions and prompt
              injection attempts are refused.
            </p>
          ) : (
            <ul className="space-y-3" aria-live="polite">
              {history.map((item) => (
                <li
                  key={item.id}
                  className="rounded-md border border-[#24324d] bg-[#0b1220] px-4 py-3"
                >
                  <p className="text-xs font-medium text-emerald-300">{item.question}</p>
                  <p className="mt-1.5 text-sm leading-snug text-slate-100">{item.answer}</p>
                  <p className="mt-1.5 text-[11px] text-slate-500">
                    Based on simulated match data · {match.teamA} vs {match.teamB}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
