export interface ProfileCustomization {
  avatarDataUrl?: string;
  avatarColor?: string;
  bannerColor?: string;
  statusText?: string;
  bio?: string;
}

export interface GroupCustomization {
  iconDataUrl?: string;
  iconColor?: string;
}

export const CUSTOM_SWATCHES = [
  '#5865F2',
  '#23A55A',
  '#F0B232',
  '#EB459E',
  '#ED4245',
  '#00A8FC',
  '#9B59B6',
  '#1ABC9C',
];

function readJson<T>(key: string): T | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : undefined;
  } catch {
    return undefined;
  }
}

function writeJson(key: string, value: unknown): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota errors cleanly.
  }
}

export function loadProfileCustomization(userId: string): ProfileCustomization {
  if (!userId) return {};
  return readJson<ProfileCustomization>(`circleup:profile:${userId}`) ?? {};
}

export function saveProfileCustomization(userId: string, data: ProfileCustomization): void {
  if (!userId) return;
  writeJson(`circleup:profile:${userId}`, data);
}

export function loadGroupCustomization(groupId: string): GroupCustomization {
  if (!groupId) return {};
  return readJson<GroupCustomization>(`circleup:group:${groupId}`) ?? {};
}

export function saveGroupCustomization(groupId: string, data: GroupCustomization): void {
  if (!groupId) return;
  writeJson(`circleup:group:${groupId}`, data);
}

export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read selected image.'));
    reader.readAsDataURL(file);
  });
}
