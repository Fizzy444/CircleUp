export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const ANIMATED_AND_VIDEO_TYPES = ['image/gif', 'video/mp4', 'video/webm', 'video/quicktime'];
export const ALLOWED_MEDIA_TYPES = [...IMAGE_TYPES, ...ANIMATED_AND_VIDEO_TYPES];

const MAX_IMAGE_BYTES = 10_485_760n; // 10 MB
const MAX_VIDEO_BYTES = 52_428_800n; // 50 MB

export function accepts(type: string, size: bigint, used: bigint, quota: bigint) {
  if (!ALLOWED_MEDIA_TYPES.includes(type) || size <= 0n || used + size > quota) return false;
  const max = IMAGE_TYPES.includes(type) ? MAX_IMAGE_BYTES : MAX_VIDEO_BYTES;
  return size <= max;
}
export function manages(role: string) {
  return role === 'OWNER' || role === 'ADMIN';
}
