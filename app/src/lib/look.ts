/** Soft background tints for recipes without a photo, picked from the id so each keeps its colour. */
const TINTS = ['#E4E9D7', '#F2E3D3', '#DDE6EE', '#EFE0E3', '#E6E1F0', '#F1EBD2', '#DCEBE5'];
export function tint(id: string): string {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) | 0;
  return TINTS[Math.abs(h) % TINTS.length]!;
}

/** "Good morning" etc. for the library greeting. */
export function greeting(d = new Date()): string {
  const h = d.getHours();
  return h < 5 ? 'Good evening' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}
