/* Drawn art for the employee dashboard's deep-tone tiles: the same pictures as the mobile Home bento
   (home_bento.dart): two tilted ticket stubs, and a laptop with a phone. Plain SVG, decorative only. */

export const TicketArt = ({ size = 150 }: { size?: number }) => (
  <svg width={size} height={size * 0.82} viewBox="0 0 150 123" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id="edxStubBack" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#FDE68A" />
        <stop offset="1" stopColor="#F59E0B" />
      </linearGradient>
      <linearGradient id="edxStubFront" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#FFFFFF" />
        <stop offset="1" stopColor="#DDF6EB" />
      </linearGradient>
      <linearGradient id="edxStubShine" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#FFFFFF" stopOpacity="0.55" />
        <stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
      </linearGradient>
      <mask id="edxStubMask">
        <rect x="0" y="0" width="112" height="64" rx="12" fill="#fff" />
        <circle cx="0" cy="32" r="9" fill="#000" />
        <circle cx="112" cy="32" r="9" fill="#000" />
      </mask>
      <filter id="edxStubShadow" x="-30%" y="-30%" width="160%" height="170%">
        <feDropShadow dx="0" dy="8" stdDeviation="7" floodColor="#052e25" floodOpacity="0.35" />
      </filter>
    </defs>
    {/* back stub */}
    <g transform="translate(34 10) rotate(14 56 32)" filter="url(#edxStubShadow)">
      <g mask="url(#edxStubMask)">
        <rect width="112" height="64" fill="url(#edxStubBack)" />
        <rect width="112" height="22" fill="url(#edxStubShine)" />
        <rect x="16" y="18" width="44" height="7" rx="3.5" fill="#92400E" opacity="0.32" />
        <rect x="16" y="32" width="30" height="7" rx="3.5" fill="#92400E" opacity="0.22" />
      </g>
      <line x1="78" y1="8" x2="78" y2="56" stroke="#92400E" strokeOpacity="0.35" strokeWidth="2" strokeDasharray="4 4" />
    </g>
    {/* front stub */}
    <g transform="translate(8 50) rotate(-7 56 32)" filter="url(#edxStubShadow)">
      <g mask="url(#edxStubMask)">
        <rect width="112" height="64" fill="url(#edxStubFront)" />
        <rect width="112" height="22" fill="url(#edxStubShine)" />
        <rect x="16" y="18" width="46" height="7" rx="3.5" fill="#065F46" opacity="0.3" />
        <rect x="16" y="32" width="32" height="7" rx="3.5" fill="#065F46" opacity="0.18" />
        <rect x="16" y="44" width="20" height="6" rx="3" fill="#065F46" opacity="0.12" />
      </g>
      <line x1="76" y1="8" x2="76" y2="56" stroke="#0A6553" strokeOpacity="0.28" strokeWidth="2" strokeDasharray="4 4" />
      <circle cx="94" cy="32" r="11" fill="#10B981" />
      <path d="M89 32.5l3.6 3.6 6.4-7" fill="none" stroke="#fff" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
    </g>
  </svg>
);

export const DevicesArt = ({ size = 140 }: { size?: number }) => (
  <svg width={size} height={size * 0.8} viewBox="0 0 140 112" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id="edxScreen" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#6366F1" />
        <stop offset="1" stopColor="#38BDF8" />
      </linearGradient>
      <linearGradient id="edxDeck" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#F8FAFC" />
        <stop offset="1" stopColor="#CBD5E1" />
      </linearGradient>
      <linearGradient id="edxPhone" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#F472B6" />
        <stop offset="1" stopColor="#FBBF24" />
      </linearGradient>
      <filter id="edxDevShadow" x="-30%" y="-30%" width="160%" height="170%">
        <feDropShadow dx="0" dy="8" stdDeviation="7" floodColor="#5a1e02" floodOpacity="0.35" />
      </filter>
    </defs>
    <g filter="url(#edxDevShadow)">
      {/* laptop */}
      <rect x="12" y="10" width="100" height="66" rx="7" fill="#1F2937" />
      <rect x="18" y="16" width="88" height="54" rx="3" fill="url(#edxScreen)" />
      <path d="M18 16h40L30 70H18z" fill="#fff" opacity="0.14" />
      <rect x="30" y="30" width="38" height="5" rx="2.5" fill="#fff" opacity="0.55" />
      <rect x="30" y="40" width="54" height="5" rx="2.5" fill="#fff" opacity="0.35" />
      <rect x="30" y="50" width="26" height="5" rx="2.5" fill="#fff" opacity="0.35" />
      <path d="M2 78h120l-8 10H10z" fill="url(#edxDeck)" />
      <rect x="50" y="78" width="24" height="3" rx="1.5" fill="#94A3B8" opacity="0.7" />
    </g>
    <g filter="url(#edxDevShadow)" transform="rotate(6 118 74)">
      {/* phone */}
      <rect x="98" y="38" width="38" height="68" rx="8" fill="#0F172A" />
      <rect x="101.5" y="41.5" width="31" height="61" rx="5.5" fill="url(#edxPhone)" />
      <rect x="111" y="44" width="12" height="3" rx="1.5" fill="#0F172A" />
      <rect x="106" y="56" width="21" height="4" rx="2" fill="#fff" opacity="0.6" />
      <rect x="106" y="64" width="15" height="4" rx="2" fill="#fff" opacity="0.4" />
    </g>
  </svg>
);
