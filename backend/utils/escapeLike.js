/**
 * Escape % and _ characters in ILIKE search terms
 * @param {string} term
 * @returns {string}
 */
export const escapeLike = (term) => {
  if (typeof term !== 'string') return '';
  return term.replace(/[\\%_]/g, (ch) => `\\${ch}`);
};

export default escapeLike;
