import test from 'node:test';
import assert from 'node:assert/strict';
import {
  VANI_STATES,
  VANI_STATE_COLORS,
  VANI_ACTIONS,
  vaniReducer,
} from './vaniStateMachine.js';

test('defines exactly the 4 required states and PRD colors', () => {
  assert.deepEqual(Object.keys(VANI_STATES), [
    'STATE_IDLE',
    'STATE_LISTENING',
    'STATE_PROCESSING',
    'STATE_SPEAKING',
  ]);
  assert.equal(VANI_STATE_COLORS[VANI_STATES.STATE_IDLE], '#F5F5F5');
  assert.equal(VANI_STATE_COLORS[VANI_STATES.STATE_LISTENING], '#00E676');
  assert.equal(VANI_STATE_COLORS[VANI_STATES.STATE_PROCESSING], '#FFD600');
  assert.equal(VANI_STATE_COLORS[VANI_STATES.STATE_SPEAKING], '#2979FF');
});

test('transitions through the primary cycle IDLE -> LISTENING -> PROCESSING -> SPEAKING -> IDLE', () => {
  let state = VANI_STATES.STATE_IDLE;
  state = vaniReducer(state, { type: VANI_ACTIONS.USER_TAP_MIC });
  assert.equal(state, VANI_STATES.STATE_LISTENING);

  state = vaniReducer(state, { type: VANI_ACTIONS.USER_TAP_MIC_AGAIN });
  assert.equal(state, VANI_STATES.STATE_PROCESSING);

  state = vaniReducer(state, { type: VANI_ACTIONS.SERVER_STATE_UPDATE, state: 'SPEAKING' });
  assert.equal(state, VANI_STATES.STATE_SPEAKING);

  state = vaniReducer(state, { type: VANI_ACTIONS.SERVER_TTS_END });
  assert.equal(state, VANI_STATES.STATE_IDLE);
});

test('supports user_release, silence_timeout, barge-in, server_error, and socket_disconnect', () => {
  assert.equal(
    vaniReducer(VANI_STATES.STATE_LISTENING, { type: VANI_ACTIONS.USER_RELEASE }),
    VANI_STATES.STATE_PROCESSING
  );
  assert.equal(
    vaniReducer(VANI_STATES.STATE_LISTENING, { type: VANI_ACTIONS.SILENCE_TIMEOUT }),
    VANI_STATES.STATE_PROCESSING
  );
  assert.equal(
    vaniReducer(VANI_STATES.STATE_SPEAKING, { type: VANI_ACTIONS.USER_TAP_MIC }),
    VANI_STATES.STATE_LISTENING
  );
  assert.equal(
    vaniReducer(VANI_STATES.STATE_PROCESSING, { type: VANI_ACTIONS.SERVER_ERROR }),
    VANI_STATES.STATE_IDLE
  );

  for (const state of Object.values(VANI_STATES)) {
    assert.equal(
      vaniReducer(state, { type: VANI_ACTIONS.SOCKET_DISCONNECT }),
      VANI_STATES.STATE_IDLE
    );
  }
});

test('ignores invalid state transitions', () => {
  assert.equal(
    vaniReducer(VANI_STATES.STATE_IDLE, { type: VANI_ACTIONS.SERVER_TTS_END }),
    VANI_STATES.STATE_IDLE
  );
  assert.equal(
    vaniReducer(VANI_STATES.STATE_IDLE, { type: VANI_ACTIONS.SERVER_STATE_UPDATE, state: 'SPEAKING' }),
    VANI_STATES.STATE_IDLE
  );
  assert.equal(
    vaniReducer(VANI_STATES.STATE_PROCESSING, { type: VANI_ACTIONS.USER_TAP_MIC }),
    VANI_STATES.STATE_PROCESSING
  );
});
