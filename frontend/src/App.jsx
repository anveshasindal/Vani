import { useEffect, useReducer } from 'react';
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

const STATE_VIEW_MAP = Object.freeze({
  [VANI_STATES.STATE_IDLE]: IdleView,
  [VANI_STATES.STATE_LISTENING]: ListeningView,
  [VANI_STATES.STATE_PROCESSING]: ProcessingView,
  [VANI_STATES.STATE_SPEAKING]: SpeakingView,
});

// Phase 1 dummy dispatches to cycle through all 4 FSM states on mic tap
const PHASE1_DUMMY_CLICK_ACTION = Object.freeze({
  [VANI_STATES.STATE_IDLE]: { type: VANI_ACTIONS.USER_TAP_MIC },
  [VANI_STATES.STATE_LISTENING]: { type: VANI_ACTIONS.USER_TAP_MIC_AGAIN },
  [VANI_STATES.STATE_PROCESSING]: { type: VANI_ACTIONS.SERVER_STATE_UPDATE, state: 'SPEAKING' },
  [VANI_STATES.STATE_SPEAKING]: { type: VANI_ACTIONS.SERVER_TTS_END },
});

export default function App() {
  const [state, dispatch] = useReducer(vaniReducer, VANI_STATES.STATE_IDLE);
  const backgroundColor = VANI_STATE_COLORS[state];
  const ActiveStateView = STATE_VIEW_MAP[state];

  useEffect(() => {
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.setAttribute('content', backgroundColor);
    }
  }, [backgroundColor]);

  const handleMicClick = () => {
    dispatch(PHASE1_DUMMY_CLICK_ACTION[state]);
  };

  return (
    <main
      className="vani-shell"
      data-state={state}
      style={{ backgroundColor }}
    >
      <div className="vani-stage">
        <ActiveStateView />
        <MicButton state={state} onClick={handleMicClick} />
      </div>
    </main>
  );
}
