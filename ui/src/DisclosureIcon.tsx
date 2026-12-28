const paths = {
  home:'M3 10l9-7 9 7v11h-6v-7H9v7H3z',
  globe:'M2 12h20M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20M12 2q-9 10 0 20 9-10 0-20',
  inspect:'M17 17l5 5M10 2a8 8 0 1 0 0 16 8 8 0 1 0 0-16M7 10h6m-3-3v6',
  branch: 'M6 3v12a4 4 0 0 0 4 4h8M6 8h12M15 5l3 3-3 3M15 16l3 3-3 3',
  cleanup: 'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6',
  folder: 'M3 5h6l3 3h9v12H3zM3 11h18',
  list: 'M9 6h12M9 12h12M9 18h12M3 6h1M3 12h1M3 18h1',
  setup: 'M3 7h6m4 0h8M3 17h10m4 0h4M9 5h4v4H9zM13 15h4v4h-4z',
  shield: 'M12 2l8 3v6q0 7-8 11-8-4-8-11V5zM8 11l3 3 5-6',
  terminal: 'M4 5l7 7-7 7M13 19h7',
  watch: 'M2 12h5l3-8 4 16 3-8h5',
};

export function DisclosureIcon({name}: {name: keyof typeof paths}) {
  return (
    <svg className="disclosure-icon" aria-hidden="true" viewBox="0 0 24 24"
      stroke="currentColor" fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={paths[name]} />
    </svg>
  );
}
