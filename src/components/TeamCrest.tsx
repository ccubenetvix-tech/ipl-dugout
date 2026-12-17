import { useState } from 'react';
import cskLogo from '../assets/logos/CSK.png';
import dcLogo from '../assets/logos/DC.png';
import gtLogo from '../assets/logos/GT.png';
import kkrLogo from '../assets/logos/KKR.png';
import lsgLogo from '../assets/logos/LSG.png';
import miLogo from '../assets/logos/MI.png';
import pbksLogo from '../assets/logos/PBKS.png';
import rcbLogo from '../assets/logos/RCB.png';
import rrLogo from '../assets/logos/RR.png';
import srhLogo from '../assets/logos/SRH.png';

interface TeamCrestProps {
  code: string;
  primaryColor?: string;
  secondaryColor?: string;
  size?: 'sm' | 'md' | 'lg';
}

const TEAM_LOGO_MAP: Record<string, string> = {
  CSK: cskLogo,
  MI: miLogo,
  RCB: rcbLogo,
  KKR: kkrLogo,
  DC: dcLogo,
  PBKS: pbksLogo,
  RR: rrLogo,
  SRH: srhLogo,
  GT: gtLogo,
  LSG: lsgLogo,
};

const TEAM_COLOR_MAP: Record<string, { primary: string; secondary: string }> = {
  CSK: { primary: '#FACC15', secondary: '#1D4ED8' },
  MI: { primary: '#005EB8', secondary: '#D4AF37' },
  RCB: { primary: '#DC2626', secondary: '#111827' },
  KKR: { primary: '#7E22CE', secondary: '#FACC15' },
  DC: { primary: '#2563EB', secondary: '#EF4444' },
  PBKS: { primary: '#E11D48', secondary: '#CBD5E1' },
  RR: { primary: '#EC4899', secondary: '#1E3A8A' },
  SRH: { primary: '#F97316', secondary: '#111827' },
  GT: { primary: '#0EA5E9', secondary: '#EAB308' },
  LSG: { primary: '#06B6D4', secondary: '#1E40AF' },
};

export function getTeamColors(code: string) {
  return TEAM_COLOR_MAP[code.toUpperCase()] ?? { primary: '#168BFF', secondary: '#192A43' };
}

export function TeamCrest({ code, primaryColor, secondaryColor, size = 'md' }: TeamCrestProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const upperCode = code.toUpperCase();
  const logoSrc = TEAM_LOGO_MAP[upperCode];
  const palette = getTeamColors(upperCode);
  const p = primaryColor || palette.primary;
  const s = secondaryColor || palette.secondary;

  const dims =
    size === 'sm' ? 'w-9 h-9 text-[10px]' : size === 'lg' ? 'w-16 h-16 text-sm' : 'w-12 h-12 text-xs';

  if (logoSrc && !imgFailed) {
    return (
      <div
        className={`relative inline-flex items-center justify-center shrink-0 select-none rounded-xl bg-white/95 p-1 shadow-sm ring-1 ring-white/15 overflow-hidden ${dims}`}
        aria-label={`${upperCode} official team logo`}
      >
        <img
          src={logoSrc}
          alt={`${upperCode} logo`}
          className="w-full h-full object-contain"
          loading="lazy"
          onError={() => setImgFailed(true)}
        />
      </div>
    );
  }

  return (
    <div
      className={`relative inline-flex items-center justify-center shrink-0 select-none ${dims}`}
      aria-label={`${upperCode} franchise crest`}
    >
      <svg viewBox="0 0 48 48" className="w-full h-full drop-shadow-sm" aria-hidden="true">
        <path
          d="M24 3L42 10V23C42 33.8 34.4 42.4 24 45C13.6 42.4 6 33.8 6 23V10L24 3Z"
          fill={s}
          stroke={p}
          strokeWidth="2.5"
        />
        <path
          d="M24 7.5L37.5 12.8V22.8C37.5 31.1 31.7 37.9 24 40.3V7.5Z"
          fill={p}
          fillOpacity="0.22"
        />
      </svg>
      <span
        className="absolute inset-0 flex items-center justify-center font-mono font-bold tracking-tight"
        style={{ color: '#F8FAFC' }}
      >
        {upperCode}
      </span>
    </div>
  );
}

