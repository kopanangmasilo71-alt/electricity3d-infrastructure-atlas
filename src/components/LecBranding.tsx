export function LecLogoMark({ className = 'h-8' }: { className?: string }) {
  return (
    <div className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <svg
        viewBox="0 0 120 42"
        className="h-full w-auto shrink-0"
        aria-label="Lesotho Electricity Company"
      >
        {/* LEC bold navy wordmark */}
        <text
          x="2"
          y="31"
          fill="#0A2E7A"
          fontFamily="Plus Jakarta Sans, sans-serif"
          fontWeight="800"
          fontSize="30"
          letterSpacing="-1.5"
        >
          LE
        </text>
        {/* Stylized C with electric amber/red lightning arc */}
        <path
          d="M 67 11 C 59 11 54 17 54 24 C 54 31 59 36 67 36 C 72 36 76 34 78 30"
          fill="none"
          stroke="#0A2E7A"
          strokeWidth="5.5"
          strokeLinecap="round"
        />
        {/* Lightning bolt cutting across */}
        <polygon points="73,6 63,21 71,21 66,35 81,18 72,18" fill="#F59E0B" />
        <polygon points="73,6 66,18 72,18" fill="#DC2626" />
      </svg>
    </div>
  );
}

export function LesothoFlagMark({ className = 'h-5 w-8' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 36 24"
      className={`rounded-[3px] border border-slate-300/70 shrink-0 ${className}`}
      aria-label="Flag of Lesotho"
    >
      <rect width="36" height="8" y="0" fill="#00209F" />
      <rect width="36" height="8" y="8" fill="#FFFFFF" />
      <rect width="36" height="8" y="16" fill="#009543" />
      {/* Simplified Mokorotlo (Basotho hat) silhouette in center */}
      <path
        d="M18 8.8 L19.4 11.4 L21.6 15.1 L14.4 15.1 L16.6 11.4 Z"
        fill="#0F172A"
      />
      <circle cx="18" cy="8.5" r="0.9" fill="#0F172A" />
    </svg>
  );
}
