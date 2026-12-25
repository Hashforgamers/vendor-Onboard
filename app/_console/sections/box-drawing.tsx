/* Drawing of a parcel in the proportions typed. Sides without a value show their name, so it is clear
   which side is which. The partner console (hash-medusa portal.html, boxDrawing) draws the same box. */

type Point = [number, number];
const NAMES = ['Length', 'Width', 'Height'];

export function BoxDrawing({ sides }: { sides: [number, number, number] }) {
  const typed = sides.map((n) => (n > 0 ? n : 0));
  const known = Math.max(...typed) || 30;
  const raw = typed.map((n, i) => n || known * [1, 0.7, 0.5][i]);
  const longest = Math.max(...raw);
  // Very thin sides are drawn a little thicker so they stay visible.
  const [l, w, h] = raw.map((n) => Math.max(n, longest * 0.12));
  const scale = Math.min(150 / (0.866 * (l + w)), 140 / (0.5 * (l + w) + h));
  const [L, W, H] = [l * scale, w * scale, h * scale];
  const front: Point = [65 + (150 - 0.866 * (L + W)) / 2 + 0.866 * L, 12 + (140 - 0.5 * (L + W) - H) / 2 + 0.5 * (L + W) + H];
  const at = (a: number, b: number, c: number): Point => [front[0] + 0.866 * (b - a), front[1] - 0.5 * (a + b) - c];
  const pts = (list: Point[]) => list.map((p) => p.map((n) => n.toFixed(1)).join(',')).join(' ');
  const edge = { stroke: '#9a6a3a', strokeWidth: 0.8, strokeLinejoin: 'round' as const };
  const [t0, t1, drop] = [L * 0.44, L * 0.56, Math.min(H * 0.35, 26)];
  const measures: Array<{ from: Point; to: Point; dx: number; dy: number; anchor: 'start' | 'end' }> = [
    { from: at(0, 0, 0), to: at(L, 0, 0), dx: -0.5, dy: 0.866, anchor: 'end' },
    { from: at(0, 0, 0), to: at(0, W, 0), dx: 0.5, dy: 0.866, anchor: 'start' },
    { from: at(0, W, 0), to: at(0, W, H), dx: 1, dy: 0, anchor: 'start' },
  ];
  return (
    <svg viewBox="0 0 290 205" className="mr-box" role="img" aria-label={`Box: ${NAMES.map((n, i) => `${n} ${typed[i] ? `${typed[i]} cm` : 'not entered'}`).join(', ')}`}>
      <polygon {...edge} fill="#c98f56" points={pts([at(0, 0, 0), at(L, 0, 0), at(L, 0, H), at(0, 0, H)])} />
      <polygon {...edge} fill="#d9a46c" points={pts([at(0, 0, 0), at(0, W, 0), at(0, W, H), at(0, 0, H)])} />
      <polygon {...edge} fill="#ecc695" points={pts([at(0, 0, H), at(L, 0, H), at(L, W, H), at(0, W, H)])} />
      <polygon fill="#f7e6cd" opacity={0.85} points={pts([at(t0, 0, H), at(t1, 0, H), at(t1, W, H), at(t0, W, H)])} />
      <polygon fill="#e6cfae" opacity={0.85} points={pts([at(t0, 0, H), at(t1, 0, H), at(t1, 0, H - drop), at(t0, 0, H - drop)])} />
      {measures.map(({ from, to, dx, dy, anchor }, i) => {
        const [ax, ay, bx, by] = [from[0] + dx * 10, from[1] + dy * 10, to[0] + dx * 10, to[1] + dy * 10];
        const length = Math.hypot(bx - ax, by - ay), nx = ((by - ay) / length) * 4, ny = (-(bx - ax) / length) * 4;
        return (
          <g key={NAMES[i]}>
            <path className="mr-box-line" d={`M${ax} ${ay}L${bx} ${by}M${ax - nx} ${ay - ny}L${ax + nx} ${ay + ny}M${bx - nx} ${by - ny}L${bx + nx} ${by + ny}`} />
            <text className="mr-box-text" x={(ax + bx) / 2 + dx * 8} y={(ay + by) / 2 + dy * 10 + 4} textAnchor={anchor}>{typed[i] ? `${typed[i]} cm` : NAMES[i]}</text>
          </g>
        );
      })}
    </svg>
  );
}
