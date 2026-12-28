// A small stable hash (FNV-1a, 32 bits) for choices that must come out the same every time: which template
// a post gets, which giver or board offers a quest. Nothing random, nothing that depends on the date or on
// which other posts exist, so a save written today still makes sense after the blog grows.

export function hashString(text: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** `hashString` with a salt, for a second independent choice about the same text. */
export const hashWith = (text: string, salt: string) => hashString(`${salt}:${text}`);
