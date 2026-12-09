export const defaults = {
  "group.min_size": 2,
  "group.max_size": 50,
  "age.min_register": 13,
  "age.max_register": 120,
  "age.min_join_group": 13,
  "age.max_join_group": 120,
  "feature.location_enabled": true,
  "feature.calls_enabled": true,
  "feature.images_enabled": true,
  "feature.expenses_enabled": true,
  "media.max_image_bytes": 10000000,
  "media.max_group_storage_bytes": 1000000000,
  "call.max_participants": 8,
  "call.max_duration_sec": 3600,
};
export function ageOn(dob, today = new Date().toISOString().slice(0, 10)) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) return NaN;
  const date = new Date(dob + "T00:00:00Z");
  if (
    !Number.isFinite(date.valueOf()) ||
    date.toISOString().slice(0, 10) !== dob ||
    dob > today
  )
    return NaN;
  return (
    Number(today.slice(0, 4)) -
    Number(dob.slice(0, 4)) -
    Number(today.slice(5) < dob.slice(5))
  );
}
