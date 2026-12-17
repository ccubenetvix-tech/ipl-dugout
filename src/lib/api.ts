export async function apiRequest<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('X-Requested-With', 'IPLDugout2027');
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, {
    ...init,
    headers,
    credentials: 'include',
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export function getCapturedUtmSource(): string {
  try {
    const params = new URLSearchParams(window.location.search);
    const utm = params.get('utm_source');
    if (utm) {
      sessionStorage.setItem('dugout_utm', utm.toLowerCase());
      return utm.toLowerCase();
    }
    return sessionStorage.getItem('dugout_utm') || 'direct';
  } catch {
    return 'direct';
  }
}

export function trackAnalyticsEvent(payload: {
  eventType: string;
  path: string;
  roomCode?: string;
  teamCode?: string;
}) {
  const utmSource = getCapturedUtmSource();
  fetch('/api/analytics/track', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'IPLDugout2027',
    },
    credentials: 'include',
    body: JSON.stringify({ ...payload, utmSource }),
  }).catch(() => {});
}

export function normalizeRoomCodeInput(raw: string): string {
  const cleaned = raw.replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
  if (!cleaned) return '';

  // Extract from pasted invite or room URL (e.g. https://.../join/IPLMSHKW or ?join=IPLMSHKW)
  const urlPathMatch = cleaned.match(/\/(?:join|invite|rooms?)\/([A-Za-z0-9-]{6,12})/i);
  if (urlPathMatch) {
    return urlPathMatch[1].replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  }
  const queryMatch = cleaned.match(/[?&](?:join|room|roomId|code)=([A-Za-z0-9-]{6,12})/i);
  if (queryMatch) {
    return queryMatch[1].replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  }

  // Extract IPL code if user pasted text like "Room ID: IPLMSHKW"
  const iplMatch = cleaned.match(/\b(IPL[A-Z0-9]{4,7})\b/i);
  if (iplMatch) {
    return iplMatch[1].toUpperCase();
  }

  return cleaned.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
}

export function buildInviteUrl(roomCode: string): string {
  return `${window.location.origin}/join/${roomCode.trim().toUpperCase()}`;
}

