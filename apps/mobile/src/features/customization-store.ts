import * as SecureStore from 'expo-secure-store';

export interface ProfileCustomization {
  avatarUri?: string;
  avatarColor?: string;
  bannerColor?: string;
  statusText?: string;
  bio?: string;
}

export interface GroupCustomization {
  iconUri?: string;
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

const PROFILE_PREFIX = 'circleup_profile_';
const GROUP_PREFIX = 'circleup_group_';

function safeKey(prefix: string, id: string): string {
  return prefix + id.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 64);
}

export async function loadProfileCustomization(userId: string): Promise<ProfileCustomization> {
  if (!userId) return {};
  try {
    const raw = await SecureStore.getItemAsync(safeKey(PROFILE_PREFIX, userId));
    return raw ? (JSON.parse(raw) as ProfileCustomization) : {};
  } catch {
    return {};
  }
}

export async function saveProfileCustomization(
  userId: string,
  data: ProfileCustomization,
): Promise<void> {
  if (!userId) return;
  try {
    await SecureStore.setItemAsync(safeKey(PROFILE_PREFIX, userId), JSON.stringify(data));
  } catch {
    // Ignore storage quota errors cleanly.
  }
}

export async function loadGroupCustomization(groupId: string): Promise<GroupCustomization> {
  if (!groupId) return {};
  try {
    const raw = await SecureStore.getItemAsync(safeKey(GROUP_PREFIX, groupId));
    return raw ? (JSON.parse(raw) as GroupCustomization) : {};
  } catch {
    return {};
  }
}

export async function saveGroupCustomization(
  groupId: string,
  data: GroupCustomization,
): Promise<void> {
  if (!groupId) return;
  try {
    await SecureStore.setItemAsync(safeKey(GROUP_PREFIX, groupId), JSON.stringify(data));
  } catch {
    // Ignore storage quota errors cleanly.
  }
}
