/** Decorative illustration of a request passing through three layers. */
export function Signal({task}: {task?:string}) {
  const symbol = task === 'Scan folder' ? 'M-11-6h8l3 3h11v12h-22zM-6 2H6'
    : task === 'Project setup' ? 'M-11-5h22M-11 6h22M-4-9v8m9 3v8'
    : task === 'GitHub' ? 'M-7-7v15m0-7Q7 1 7-7M-10-9h6v5h-6zM4-9h6v5H4zM-10 6h6v5h-6z'
    : 'M-6-6l-6 6 6 6M6-6l6 6-6 6M2-10l-4 20';
  return (
    <svg className="signal" viewBox="0 0 308 96" aria-hidden="true" fill="none"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path opacity=".23" d="M8 56H92C122 56 119 34 150 34H171C197 34 198 56 221 56H300"/>
      <path className="packet" pathLength="100" strokeWidth="4"
        d="M8 56H92C122 56 119 34 150 34H171C197 34 198 56 221 56H300"/>
      {['M-11-8h22V8h-22zM-11-3h22M-7-5.5h1',
        symbol,
        'M-10-7a10 4 0 1 0 20 0a10 4 0 1 0-20 0v14a10 4 0 0 0 20 0V-7M-10 0a10 4 0 0 0 20 0'
      ].map((d,i)=>(
        <g key={d} transform={['translate(53 56)','translate(154 34)','translate(255 56)'][i]}>
          <g className="station">
            <rect x="-26" y="-19" width="52" height="52" rx="16" stroke="none" fill="currentColor" opacity=".14"/>
            <rect x="-26" y="-26" width="52" height="52" rx="16" strokeOpacity=".5" fill="var(--surface)"/>
            <path d={d}/>
          </g>
        </g>
      ))}
    </svg>
  );
}
