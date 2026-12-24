// Lists of extra email recipients on partner contracts.
export const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;

/** Adds one or many typed or pasted emails (split on spaces, commas or semicolons), skipping duplicates and `exclude`. */
export function addEmails(current: string[], raw: string, exclude = ''): { list: string[]; invalid: string[] } {
  const parts = raw.split(/[\s,;]+/).map((e) => e.toLowerCase()).filter(Boolean);
  const invalid = parts.filter((e) => !EMAIL.test(e));
  const skip = exclude.trim().toLowerCase();
  const list = [...new Set([...current, ...parts.filter((e) => EMAIL.test(e) && e !== skip)])];
  return { list, invalid };
}

export const sameList = (a: string[], b: string[]) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
