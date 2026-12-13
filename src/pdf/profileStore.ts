export interface LocalUserProfile {
  fullName: string;
  email: string;
  phone: string;
}

const PROFILE_KEY = 'pdocedit-local-profile';

export function loadLocalProfile(): LocalUserProfile {
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    if (!raw) return { fullName: '', email: '', phone: '' };
    const parsed = JSON.parse(raw) as Partial<LocalUserProfile>;
    return {
      fullName: parsed.fullName ?? '',
      email: parsed.email ?? '',
      phone: parsed.phone ?? '',
    };
  } catch {
    return { fullName: '', email: '', phone: '' };
  }
}

export function saveLocalProfile(profile: LocalUserProfile): void {
  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
  } catch {
    // ignore storage quota errors
  }
}

export function clearLocalProfile(): LocalUserProfile {
  try {
    localStorage.removeItem(PROFILE_KEY);
  } catch {
    // ignore
  }
  return { fullName: '', email: '', phone: '' };
}
