import { SESSION_STATES } from '../constants/sessionStates.js';

const VALID_STATES = new Set(Object.values(SESSION_STATES));

/**
 * Emits a contract-compliant `state_update` event to a single socket.
 * @param {import('socket.io').Socket} socket
 * @param {string} state
 */
export function emitStateUpdate(socket, state) {
  if (!VALID_STATES.has(state)) {
    throw new Error(`Invalid session state: ${state}`);
  }
  socket.emit('state_update', {
    state,
    timestamp: Date.now(),
  });
}
