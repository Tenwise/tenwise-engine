// Plugins' parts of the reader (src/plugins/index.js, readerSections).

/** What each section adds to the kicker line, given [{ section, state }]: [{ id, node }], none for a section with nothing to say. */
export const kickerExtras = (sections) => sections
  .map(({ section, state }) => ({ id: section.id, node: section.kicker?.(state) ?? null }))
  .filter(({ node }) => node !== null && node !== false && node !== '');
