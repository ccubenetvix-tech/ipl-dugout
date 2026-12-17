import { useState } from 'react';

interface PlayerAvatarProps {
  name: string;
  imageUrl?: string | null;
  size?: 'sm' | 'md' | 'lg';
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'PL';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function PlayerAvatar({ name, imageUrl, size = 'sm' }: PlayerAvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);

  const dims =
    size === 'lg'
      ? 'h-14 w-14 text-base rounded-xl'
      : size === 'md'
      ? 'h-10 w-10 text-xs rounded-lg'
      : 'h-8 w-8 text-[11px] rounded-full';

  if (imageUrl && !imgFailed) {
    return (
      <img
        src={imageUrl}
        alt={name}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className={`${dims} shrink-0 border border-[#23314F] bg-[#192A43] object-cover`}
      />
    );
  }

  return (
    <div
      className={`${dims} flex shrink-0 items-center justify-center border border-[#23314F] bg-[#192A43] font-mono font-bold text-[#20D9FF]`}
      aria-hidden="true"
    >
      {getInitials(name)}
    </div>
  );
}
