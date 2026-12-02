import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import {
  VANI_ACTIONS,
  VANI_STATES,
  VANI_STATE_COLORS,
  vaniReducer,
} from './state/vaniStateMachine';
import { MicButton } from './components/MicButton/MicButton';
import { IdleView } from './components/StateOverlay/IdleView';
import { ListeningView } from './components/StateOverlay/ListeningView';
import { ProcessingView } from './components/StateOverlay/ProcessingView';
import { SpeakingView } from './components/StateOverlay/SpeakingView';
import { useSocket } from './hooks/useSocket';
import { useAudioRecorder } from './hooks/useAudioRecorder';
import { useAudioPlayer } from './hooks/useAudioPlayer';

const STATE_VIEW_MAP = Object.freeze({
  [VANI_STATES.STATE_IDLE]: IdleView,
  [VANI_STATES.STATE_LISTENING]: ListeningView,
  [VANI_STATES.STATE_PROCESSING]: ProcessingView,
  [VANI_STATES.STATE_SPEAKING]: SpeakingView,
});

export default function App() {
  const [state, dispatch] = useReducer(vaniReducer, VANI_STATES.STATE_IDLE);
  const [hasErrorIcon, setHasErrorIcon] = useState(false);
  const prevStateRef = useRef(VANI_STATES.STATE_IDLE);
  const errorTimerRef = useRef(null);

  const backgroundColor = VANI_STATE_COLORS[state];
  const ActiveStateView = STATE_VIEW_MAP[state];

  const triggerErrorToast = useCallback(() => {
    setHasErrorIcon(true);
    if (errorTimerRef.current) {
      clearTimeout(errorTimerRef.current);
    }
    errorTimerRef.current = setTimeout(() => {
      setHasErrorIcon(false);
      errorTimerRef.current = null;
    }, 3000);
  }, []);

  const { startRecording, stopRecording } = useAudioRecorder();
  const { appendChunk, setSpeechPayload, playBufferedAudio, stop: stopPlayback } = useAudioPlayer();

  const { isConnected, ensureConnected, emitAudioChunk, emitAudioEnd } = useSocket({
    onStateUpdate: useCallback((payload) => {
      if (payload?.state) {
        dispatch({ type: VANI_ACTIONS.SERVER_STATE_UPDATE, state: payload.state });
      }
    }, []),
    onTtsChunk: appendChunk,
    onTtsText: setSpeechPayload,
    onTtsEnd: useCallback(() => {
      playBufferedAudio(() => {
        dispatch({ type: VANI_ACTIONS.SERVER_TTS_END });
      });
    }, [playBufferedAudio]),
    onError: useCallback(() => {
      triggerErrorToast();
      dispatch({ type: VANI_ACTIONS.SERVER_ERROR });
    }, [triggerErrorToast]),
    onDisconnect: useCallback(() => {
      stopRecording();
      stopPlayback();
      dispatch({ type: VANI_ACTIONS.SOCKET_DISCONNECT });
    }, [stopPlayback, stopRecording]),
  });

  useEffect(() => {
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.setAttribute('content', backgroundColor);
    }
  }, [backgroundColor]);

  useEffect(() => {
    const prevState = prevStateRef.current;
    prevStateRef.current = state;

    if (prevState === VANI_STATES.STATE_LISTENING && state === VANI_STATES.STATE_PROCESSING) {
      stopRecording(emitAudioEnd);
    } else if (prevState === VANI_STATES.STATE_LISTENING && state !== VANI_STATES.STATE_LISTENING) {
      stopRecording();
    }

    if (state === VANI_STATES.STATE_LISTENING) {
      stopPlayback();
      ensureConnected();
      startRecording({
        onChunk: emitAudioChunk,
        onSilenceTimeout: () => {
          dispatch({ type: VANI_ACTIONS.SILENCE_TIMEOUT });
        },
        onError: () => {
          triggerErrorToast();
          dispatch({ type: VANI_ACTIONS.SOCKET_DISCONNECT });
        },
      });
    }
  }, [
    state,
    ensureConnected,
    startRecording,
    stopRecording,
    stopPlayback,
    emitAudioChunk,
    emitAudioEnd,
    triggerErrorToast,
  ]);

  useEffect(() => {
    return () => {
      if (errorTimerRef.current) {
        clearTimeout(errorTimerRef.current);
      }
    };
  }, []);

  const handleMicClick = () => {
    if (state === VANI_STATES.STATE_IDLE || state === VANI_STATES.STATE_SPEAKING) {
      dispatch({ type: VANI_ACTIONS.USER_TAP_MIC });
      return;
    }
    if (state === VANI_STATES.STATE_LISTENING) {
      dispatch({ type: VANI_ACTIONS.USER_TAP_MIC_AGAIN });
    }
  };

  return (
    <main
      className="vani-shell"
      data-state={state}
      data-connected={isConnected ? 'true' : 'false'}
      style={{ backgroundColor }}
    >
      {!isConnected && (
        <div
          aria-label="Disconnected"
          data-testid="offline-indicator"
          style={{
            position: 'absolute',
            top: '20px',
            right: '20px',
            color: '#616161',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <line x1="1" y1="1" x2="23" y2="23" />
            <path d="M16.72 11.06A10.94 10.94 0 0 1 19 12.55" />
            <path d="M5 12.55a10.94 10.94 0 0 1 5.17-2.39" />
            <path d="M10.71 5.05A16 16 0 0 1 22.58 9" />
            <path d="M1.42 9a15.91 15.91 0 0 1 4.7-2.88" />
            <path d="M8.53 16.11a6 6 0 0 1 6.95 0" />
            <line x1="12" y1="20" x2="12.01" y2="20" />
          </svg>
        </div>
      )}

      {hasErrorIcon && (
        <div
          aria-label="Error"
          data-testid="error-indicator"
          style={{
            position: 'absolute',
            top: '20px',
            left: '20px',
            color: '#D50000',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <svg
            width="26"
            height="26"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="10" />
            <line x1="12" y1="8" x2="12" y2="12" />
            <line x1="12" y1="16" x2="12.01" y2="16" />
          </svg>
        </div>
      )}

      <div className="vani-stage">
        <ActiveStateView />
        <MicButton state={state} onClick={handleMicClick} />
      </div>
    </main>
  );
}
