import Scheme from '../models/Scheme.js';

/**
 * Finds a single active scheme by its canonical schemeId.
 * @param {string} schemeId
 */
export async function findBySchemeId(schemeId) {
  if (!schemeId) return null;
  return Scheme.findOne({ schemeId, isActive: true }).lean();
}

/**
 * Lists all active schemes within a given category, ordered by schemeId.
 * @param {string} category
 */
export async function findByCategory(category) {
  if (!category) return [];
  return Scheme.find({ category, isActive: true }).sort({ schemeId: 1 }).lean();
}

/**
 * Lists all active schemes ordered by schemeId.
 */
export async function listActive() {
  return Scheme.find({ isActive: true }).sort({ schemeId: 1 }).lean();
}

export const schemeRepository = Object.freeze({
  findBySchemeId,
  findByCategory,
  listActive,
});
