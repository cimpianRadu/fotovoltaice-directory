// Iconițele din admin, desenate aici ca să nu tragem o bibliotecă pentru câteva.

const PATHS = {
  plic: 'M3 6.5h18v11H3zM3 7l9 6.5L21 7',
  plicDeschis: 'M3 10l9-6 9 6v9.5H3zM3 10l9 6 9-6',
  click: 'M9 9l11 4-5 2-2 5zM5 3v3M3 5h3M9.5 4l-1.5 2M4 9.5l2-1.5',
  intrebare: 'M7 8.2a5 5 0 1 1 7.2 4.4c-1.5.8-2.2 1.7-2.2 3.4M12 20.4v.2',
  firma: 'M4 21V4h10v17M14 9h6v12M2 21h20M7.5 8h3M7.5 12h3M7.5 16h3',
  client: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5c.8-4 3.8-6 7.5-6s6.7 2 7.5 6',
  mesaj: 'M4 5h16v11H10l-4.5 4v-4H4z',
  ochi: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 14.7a2.7 2.7 0 1 0 0-5.4 2.7 2.7 0 0 0 0 5.4z',
  loc: 'M12 21s7-6.2 7-11.3A7 7 0 0 0 5 9.7C5 14.8 12 21 12 21zM12 12.2a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, className = 'size-3.5' }: { name: IconName; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={`inline-block shrink-0 ${className}`}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
