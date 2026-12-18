export type MediaKind = 'audio' | 'video' | 'screen';

export interface MediaFailureInfo {
  code: string;
  message: string;
  blockedByIframe: boolean;
}

interface PermissionsPolicyLike {
  allowsFeature?: (feature: string) => boolean;
}

export function isRunningInIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function isFeatureBlockedByPolicy(
  feature: 'camera' | 'microphone' | 'display-capture',
): boolean {
  if (typeof document === 'undefined') return false;
  const doc = document as Document & {
    permissionsPolicy?: PermissionsPolicyLike;
    featurePolicy?: PermissionsPolicyLike;
  };
  const policy = doc.permissionsPolicy || doc.featurePolicy;
  if (!policy || typeof policy.allowsFeature !== 'function') {
    return false;
  }
  try {
    return !policy.allowsFeature(feature);
  } catch {
    return false;
  }
}

export function describeMediaError(kind: MediaKind, err: unknown): MediaFailureInfo {
  const name = err instanceof DOMException ? err.name : err instanceof Error ? err.name : '';
  const rawMsg = err instanceof Error ? err.message : String(err ?? '');
  const lower = rawMsg.toLowerCase();
  const inIframe = isRunningInIframe();
  const policyName =
    kind === 'audio' ? 'microphone' : kind === 'video' ? 'camera' : 'display-capture';
  const label =
    kind === 'audio' ? 'Microphone' : kind === 'video' ? 'Camera' : 'Screen sharing';

  const looksPolicyBlocked =
    lower.includes('permissions policy') ||
    lower.includes('permission policy') ||
    lower.includes('feature policy') ||
    lower.includes('disallowed by') ||
    isFeatureBlockedByPolicy(policyName);

  if (looksPolicyBlocked || (inIframe && kind === 'screen' && (name === 'NotAllowedError' || name === 'SecurityError'))) {
    return {
      code: 'IFRAME_POLICY_BLOCKED',
      blockedByIframe: true,
      message: `${label} is blocked inside the embedded preview window. Click "Open Full Tab" to launch WICKETVERSE directly in a browser tab where camera, microphone, and screen sharing work normally.`,
    };
  }

  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    if (inIframe) {
      return {
        code: 'PERMISSION_DENIED_IFRAME',
        blockedByIframe: true,
        message: `${label} permission was denied inside this preview frame. Allow ${label.toLowerCase()} in your browser lock icon or click "Open Full Tab" to grant permission directly.`,
      };
    }
    return {
      code: 'PERMISSION_DENIED',
      blockedByIframe: false,
      message: `${label} permission is blocked. Click the lock/site-settings icon in your browser address bar, set ${label} to "Allow", and retry.`,
    };
  }

  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return {
      code: 'DEVICE_NOT_FOUND',
      blockedByIframe: false,
      message:
        kind === 'audio'
          ? 'No microphone detected on this device. Connect a mic or headset and try again.'
          : kind === 'video'
            ? 'No camera detected on this device. You can still use audio and screen sharing.'
            : 'No screen or browser tab source was found to share.',
    };
  }

  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return {
      code: 'DEVICE_BUSY',
      blockedByIframe: false,
      message:
        kind === 'audio'
          ? 'Microphone is busy in another app (Zoom, Meet, Discord, or another tab). Close it and try again.'
          : kind === 'video'
            ? 'Camera is busy in another app (Zoom, Meet, OBS, or another tab). Close it and click Cam On again.'
            : 'Unable to capture the selected screen source.',
    };
  }

  if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError') {
    return {
      code: 'OVERCONSTRAINED',
      blockedByIframe: false,
      message: `Selected ${label.toLowerCase()} device is unavailable. Switch to "Default" in Device Settings and retry.`,
    };
  }

  if (name === 'SecurityError') {
    return {
      code: 'SECURITY_ERROR',
      blockedByIframe: inIframe,
      message: `${label} requires HTTPS (secure context). Open WICKETVERSE over https:// in a full browser tab.`,
    };
  }

  if (name === 'AbortError' && kind === 'screen') {
    return {
      code: 'SCREEN_CANCELED',
      blockedByIframe: false,
      message: 'Screen sharing picker was closed before selecting a tab.',
    };
  }

  return {
    code: name || 'UNKNOWN',
    blockedByIframe: inIframe && kind !== 'audio',
    message: rawMsg
      ? `${label} failed (${rawMsg}).`
      : `Unable to start ${label.toLowerCase()}. Please check browser permissions.`,
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function getUserMediaWithFallback(
  kind: 'audio' | 'video',
  deviceId?: string,
): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new DOMException('Media devices API is unavailable in this browser.', 'NotSupportedError');
  }

  const attempts: MediaStreamConstraints[] = [];
  if (kind === 'audio') {
    if (deviceId) {
      attempts.push({
        audio: {
          deviceId: { ideal: deviceId },
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
    }
    attempts.push({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
      video: false,
    });
    attempts.push({ audio: true, video: false });
  } else {
    if (deviceId) {
      attempts.push({
        audio: false,
        video: {
          deviceId: { ideal: deviceId },
          width: { ideal: 640 },
          height: { ideal: 480 },
        },
      });
    }
    attempts.push({
      audio: false,
      video: { width: { ideal: 640 }, height: { ideal: 480 } },
    });
    attempts.push({ audio: false, video: true });
  }

  let lastError: unknown;
  for (let i = 0; i < attempts.length; i++) {
    try {
      return await navigator.mediaDevices.getUserMedia(attempts[i]);
    } catch (err) {
      lastError = err;
      const errName = err instanceof DOMException ? err.name : '';
      // Do not retry permission denials or missing hardware
      if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError' || errName === 'SecurityError') {
        throw err;
      }
      if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
        throw err;
      }
      // If hardware is momentarily releasing from lobby preview, wait and retry once
      if (errName === 'NotReadableError' || errName === 'TrackStartError' || errName === 'AbortError') {
        await sleep(350);
      }
    }
  }
  throw lastError;
}

export async function acquireAudioStream(deviceId?: string): Promise<MediaStream> {
  return getUserMediaWithFallback('audio', deviceId);
}

export async function acquireVideoStream(deviceId?: string): Promise<MediaStream> {
  return getUserMediaWithFallback('video', deviceId);
}

export interface ScreenShareCaptureResult {
  stream: MediaStream;
  track: MediaStreamTrack;
}

export async function captureBrowserTabStream(): Promise<ScreenShareCaptureResult> {
  if (!navigator.mediaDevices?.getDisplayMedia) {
    throw new DOMException(
      'Screen sharing is not supported on this browser or device.',
      'NotSupportedError',
    );
  }

  if (isFeatureBlockedByPolicy('display-capture')) {
    throw new DOMException(
      'Disallowed by permissions policy: display-capture is blocked inside this embedded frame.',
      'SecurityError',
    );
  }

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({
      video: { displaySurface: 'browser' } as MediaTrackConstraints,
      audio: false,
      preferCurrentTab: true,
      selfBrowserSurface: 'include',
      systemAudio: 'exclude',
      surfaceSwitching: 'exclude',
      monitorTypeSurfaces: 'exclude',
    } as DisplayMediaStreamOptions);
  } catch (err) {
    const errName = err instanceof DOMException ? err.name : '';
    // Retry with plain spec options for Firefox / Safari / older Chrome compatibility
    if (errName === 'TypeError' || errName === 'OverconstrainedError') {
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false,
      });
    } else {
      throw err;
    }
  }

  const track = stream.getVideoTracks()[0];
  if (!track) {
    for (const t of stream.getTracks()) t.stop();
    throw new DOMException('No screen video track was selected.', 'AbortError');
  }

  const settings = track.getSettings() as MediaTrackSettings & { displaySurface?: string };
  if (settings.displaySurface && settings.displaySurface !== 'browser') {
    for (const t of stream.getTracks()) t.stop();
    throw new DOMException(
      'Please select a browser tab instead of an entire screen or application window.',
      'InvalidStateError',
    );
  }

  return { stream, track };
}
