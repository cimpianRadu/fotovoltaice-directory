// Badge pentru firmele de pe lista AFM a instalatorilor aprobați la Casa Verde Baterii
// (publicată pe 17 dec 2026). „Aprobat”, nu „validat”: validat e abia după contractul de participare.
export default function CasaVerdeBateriiBadge({ className = '' }: { className?: string }) {
  return (
    <span
      title="Pe lista AFM a instalatorilor aprobați la Casa Verde Baterii, publicată pe 17 decembrie 2026"
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200 ${className}`}
    >
      <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="7" width="16" height="10" rx="2" />
        <path d="M21 11v2" />
        <path d="m11 9-2 3h3l-2 3" />
      </svg>
      Casa Verde Baterii
    </span>
  );
}
