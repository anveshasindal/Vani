import Conversation from '../models/Conversation.js';

/**
 * Persists a new Conversation audit document.
 * @param {object} conversationData
 */
export async function create(conversationData) {
  return Conversation.create(conversationData);
}

/**
 * Updates the resolved status of a Conversation document by ID.
 * @param {string} id
 * @param {boolean} [resolved=true]
 */
export async function markResolved(id, resolved = true) {
  if (!id) {
    throw new Error('Conversation id is required');
  }
  return Conversation.findByIdAndUpdate(
    id,
    { resolved: Boolean(resolved) },
    { new: true, runValidators: true }
  );
}

export const conversationRepository = Object.freeze({
  create,
  markResolved,
});
