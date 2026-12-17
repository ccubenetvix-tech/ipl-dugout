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
