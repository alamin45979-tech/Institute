const LAST_SCREEN_PREFIX = 'ip_last_screen_v1_';
const SUPPORT_INST_KEY = 'ip_support_inst_v1';
const TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

interface TimedValue {
  value: string;
  ts: number;
}

function readTimedValue(key: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<TimedValue>;
    if (
      typeof parsed?.value !== 'string' ||
      !parsed.value.trim() ||
      typeof parsed?.ts !== 'number'
    ) {
      window.localStorage.removeItem(key);
      return null;
    }
    if (Date.now() - parsed.ts > TTL_MS) {
      window.localStorage.removeItem(key);
      return null;
    }
    return parsed.value;
  } catch {
    return null;
  }
}

function writeTimedValue(key: string, value: string): void {
  if (typeof window === 'undefined') return;
  try {
    const payload: TimedValue = { value, ts: Date.now() };
    window.localStorage.setItem(key, JSON.stringify(payload));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

function removeKey(key: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignore
  }
}

export function saveLastScreen(instituteId: string, screen: string): void {
  if (!instituteId || !screen) return;
  writeTimedValue(`${LAST_SCREEN_PREFIX}${instituteId}`, screen);
}

export function loadLastScreen(instituteId: string): string | null {
  if (!instituteId) return null;
  return readTimedValue(`${LAST_SCREEN_PREFIX}${instituteId}`);
}

export function clearLastScreen(instituteId: string): void {
  if (!instituteId) return;
  removeKey(`${LAST_SCREEN_PREFIX}${instituteId}`);
}

export function saveSupportInstituteId(instituteId: string | null): void {
  if (!instituteId) {
    removeKey(SUPPORT_INST_KEY);
    return;
  }
  writeTimedValue(SUPPORT_INST_KEY, instituteId);
}

export function loadSupportInstituteId(): string | null {
  return readTimedValue(SUPPORT_INST_KEY);
}

export function clearAllPortalSessionState(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(SUPPORT_INST_KEY);
    const toDelete: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(LAST_SCREEN_PREFIX)) {
        toDelete.push(k);
      }
    }
    for (const k of toDelete) {
      window.localStorage.removeItem(k);
    }
  } catch {
    // Ignore
  }
}
