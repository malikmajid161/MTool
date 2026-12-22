export function Globe() {
  return (
    <svg className="scan-globe" viewBox="0 0 360 136" aria-hidden="true" fill="none" stroke="currentColor">
      <defs>
        <pattern id="gridDots" width="10" height="10" patternUnits="userSpaceOnUse">
          <circle cx="5" cy="5" r=".8" fill="currentColor" stroke="none" />
        </pattern>
      </defs>
      <rect x="40" y="30" width="280" height="80" fill="url(#gridDots)" stroke="none" opacity=".25" />
      <g transform="translate(180 68) rotate(-18)">
        <circle r="54" fill="var(--surface)" strokeWidth="1.6" />
        <g opacity=".7">
          {[15, 30, 43, 51].map((rx) => (
            <ellipse key={rx} rx={rx} ry="54" />
          ))}
          {[-45, -30, -15, 0, 15, 30, 45].map((y) => {
            const x = Math.sqrt(54 ** 2 - y ** 2);
            return <path key={y} d={`M${-x} ${y} Q0 ${y + 12 * (1 - Math.abs(y) / 54)} ${x} ${y}`} />;
          })}
        </g>
      </g>
      <path d="M29 95 Q52 83 130 66 M229 42 Q290 30 330 34" strokeDasharray="3 5" />
      <path d="M100 106Q43 100 127 64M233 41C364 25 249 98 100 106" strokeWidth="1.6" />
      <circle className="satellite" r="6" fill="currentColor" stroke="var(--surface)" strokeWidth="2" />
    </svg>
  );
}
