// Strict 4-state FSM per VANI_PRD.md Section 3

export const VANI_STATES = Object.freeze({
  STATE_IDLE: 'STATE_IDLE',
  STATE_LISTENING: 'STATE_LISTENING',
  STATE_PROCESSING: 'STATE_PROCESSING',
  STATE_SPEAKING: 'STATE_SPEAKING',
});

export const VANI_STATE_COLORS = Object.freeze({
  [VANI_STATES.STATE_IDLE]: '#F5F5F5',       // neutral background
  [VANI_STATES.STATE_LISTENING]: '#00E676',  // bright green
  [VANI_STATES.STATE_PROCESSING]: '#FFD600', // pulsing yellow
  [VANI_STATES.STATE_SPEAKING]: '#2979FF',   // blue (waveform)
});

export const VANI_ACTIONS = Object.freeze({
  USER_TAP_MIC: 'user_tap_mic',
  USER_TAP_MIC_AGAIN: 'user_tap_mic_again',
  USER_RELEASE: 'user_release',
  SILENCE_TIMEOUT: 'silence_timeout',
  SERVER_STATE_UPDATE: 'server_state_update',
  SERVER_ERROR: 'server_error',
  SERVER_TTS_END: 'server_tts_end',
  SOCKET_DISCONNECT: 'socket_disconnect',
});

/**
 * Pure finite state machine reducer for Vani.
 * Only transitions defined in VANI_PRD.md Section 3.2 are permitted.
 */
export function vaniReducer(state, action) {
  if (!action || typeof action.type !== 'string') {
    return state;
  }

  switch (action.type) {
    case VANI_ACTIONS.SOCKET_DISCONNECT:
      return VANI_STATES.STATE_IDLE;

    case VANI_ACTIONS.USER_TAP_MIC:
      if (state === VANI_STATES.STATE_IDLE || state === VANI_STATES.STATE_SPEAKING) {
        return VANI_STATES.STATE_LISTENING;
      }
      return state;

    case VANI_ACTIONS.USER_TAP_MIC_AGAIN:
    case VANI_ACTIONS.USER_RELEASE:
    case VANI_ACTIONS.SILENCE_TIMEOUT:
      if (state === VANI_STATES.STATE_LISTENING) {
        return VANI_STATES.STATE_PROCESSING;
      }
      return state;

    case VANI_ACTIONS.SERVER_STATE_UPDATE:
      if (state === VANI_STATES.STATE_PROCESSING && action.state === 'SPEAKING') {
        return VANI_STATES.STATE_SPEAKING;
      }
      return state;

    case VANI_ACTIONS.SERVER_ERROR:
      if (state === VANI_STATES.STATE_PROCESSING) {
        return VANI_STATES.STATE_IDLE;
      }
      return state;

    case VANI_ACTIONS.SERVER_TTS_END:
      if (state === VANI_STATES.STATE_SPEAKING) {
        return VANI_STATES.STATE_IDLE;
      }
      return state;

    default:
      return state;
  }
}
