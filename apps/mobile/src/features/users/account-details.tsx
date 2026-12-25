import Feather from '@expo/vector-icons/Feather';
import * as ImagePicker from 'expo-image-picker';
import { useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { identityClient } from '../auth/grpc';
import { NotificationPreferences } from './notification-preferences';
import { Safety } from './safety';
import {
  CUSTOM_SWATCHES,
  loadProfileCustomization,
  saveProfileCustomization,
  type ProfileCustomization,
} from '../customization-store';
import { mobileColors } from '../mobile-styles';
import { DiscordAvatar } from '../../components/discord-ui';

type Account = Awaited<ReturnType<typeof identityClient.getMe>>;

export function AccountDetails({
  accessToken,
  onProfileChange,
}: {
  accessToken: string;
  onProfileChange?: (name: string, custom: ProfileCustomization) => void;
}) {
  const [account, setAccount] = useState<Account>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [name, setName] = useState('');
  const [custom, setCustom] = useState<ProfileCustomization>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [saveMessage, setSaveMessage] = useState('');
  const [preferencesOpen, setPreferencesOpen] = useState(false);
  const [safetyOpen, setSafetyOpen] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setAccount(undefined);
    setError('');
    async function load() {
      try {
        const result = await identityClient.getMe({}, {
          headers: { Authorization: `Bearer ${accessToken}` },
          signal: controller.signal,
        });
        if (!controller.signal.aborted) {
          setAccount(result);
          setName(result.displayName);
          const saved = await loadProfileCustomization(result.userId);
          if (!controller.signal.aborted) setCustom(saved);
        }
      } catch (reason) {
        if (!controller.signal.aborted) {
          setError(reason instanceof Error ? reason.message : 'Unable to load account details.');
        }
      }
    }
    void load();
    return () => controller.abort();
  }, [accessToken, attempt]);

  async function pickAvatarPhoto() {
    try {
      const picked = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.85,
      });
      if (picked.canceled || !picked.assets[0]) return;
      const next: ProfileCustomization = { ...custom, avatarUri: picked.assets[0].uri };
      setCustom(next);
      if (account) {
        await saveProfileCustomization(account.userId, next);
        onProfileChange?.(name.trim() || account.displayName, next);
      }
      setSaveMessage('Profile icon updated.');
    } catch {
      setSaveError('Unable to pick profile image.');
    }
  }

  async function removeAvatarPhoto() {
    const next: ProfileCustomization = { ...custom, avatarUri: undefined };
    setCustom(next);
    if (account) {
      await saveProfileCustomization(account.userId, next);
      onProfileChange?.(name.trim() || account.displayName, next);
    }
    setSaveMessage('Profile icon removed.');
  }

  async function save() {
    if (!account) return;
    setSaving(true);
    setSaveError('');
    setSaveMessage('');
    try {
      let nextName = account.displayName;
      if (name.trim() && name.trim() !== account.displayName) {
        const result = await identityClient.updateProfile(
          { displayName: name.trim() },
          { headers: { Authorization: `Bearer ${accessToken}` } },
        );
        nextName = result.displayName;
        setAccount(prev => prev && { ...prev, displayName: result.displayName });
        setName(result.displayName);
      }
      await saveProfileCustomization(account.userId, custom);
      onProfileChange?.(nextName, custom);
      setSaveMessage('Profile saved!');
    } catch (reason) {
      setSaveError(reason instanceof Error ? reason.message : 'Unable to save profile.');
    } finally {
      setSaving(false);
    }
  }

  if (error) {
    return (
      <View style={styles.card}>
        <Text accessibilityRole="alert" style={styles.error}>{error}</Text>
        <Pressable accessibilityRole="button" onPress={() => setAttempt(previous => previous + 1)} style={styles.button}>
          <Text style={styles.buttonText}>Try again</Text>
        </Pressable>
      </View>
    );
  }
  if (!account) {
    return <Text accessibilityLiveRegion="polite" style={styles.muted}>Loading account details…</Text>;
  }

  return (
    <View style={styles.container}>
      {/* Live-Preview Discord Profile Hero Card */}
      <View style={styles.heroCard}>
        <View style={[styles.heroBanner, { backgroundColor: custom.bannerColor || mobileColors.primary }]} />
        <View style={styles.heroBody}>
          <View style={styles.heroAvatarWrap}>
            <DiscordAvatar
              name={name || account.displayName || 'CircleUp'}
              size={72}
              color={custom.avatarColor}
              imageUri={custom.avatarUri}
              online
              dotBorderColor={mobileColors.surface}
            />
          </View>
          <Text accessibilityRole="header" style={styles.name}>
            {name || account.displayName || 'Your account'}
          </Text>
          {custom.statusText?.trim() ? (
            <Text style={styles.statusText}>{custom.statusText.trim()}</Text>
          ) : null}
          <Text style={styles.email}>{account.email}</Text>
          {custom.bio?.trim() ? (
            <View style={styles.bioPreview}>
              <Text style={styles.sectionLabel}>ABOUT ME</Text>
              <Text style={styles.bioText}>{custom.bio.trim()}</Text>
            </View>
          ) : null}
          <View style={styles.statusChip}>
            <View style={styles.statusDot} />
            <Text style={styles.statusChipText}>{account.accountStatus}</Text>
          </View>
        </View>
      </View>

      {/* Profile Icon & Colors Customization Card */}
      <View style={styles.card}>
        <Text style={styles.sectionLabel}>PROFILE ICON &amp; THEME</Text>
        <View style={styles.iconActionRow}>
          <Pressable
            accessibilityRole="button"
            style={[styles.button, { flex: 1, flexDirection: 'row', gap: 8 }]}
            onPress={() => void pickAvatarPhoto()}
          >
            <Feather name="image" size={16} color="#FFFFFF" />
            <Text style={styles.buttonText}>
              {custom.avatarUri ? 'Change icon' : 'Upload icon'}
            </Text>
          </Pressable>
          {custom.avatarUri ? (
            <Pressable
              accessibilityRole="button"
              style={styles.removeBtn}
              onPress={() =>
                Alert.alert('Remove profile icon?', undefined, [
                  { text: 'Cancel', style: 'cancel' },
                  { text: 'Remove', style: 'destructive', onPress: () => void removeAvatarPhoto() },
                ])
              }
            >
              <Text style={styles.removeBtnText}>Remove</Text>
            </Pressable>
          ) : null}
        </View>

        <Text style={styles.fieldLabel}>Avatar color</Text>
        <View style={styles.swatchRow}>
          {CUSTOM_SWATCHES.map(hex => {
            const selected = (custom.avatarColor || '').toLowerCase() === hex.toLowerCase();
            return (
              <Pressable
                key={`av-${hex}`}
                accessibilityRole="button"
                accessibilityLabel={`Avatar color ${hex}`}
                onPress={() => setCustom(prev => ({ ...prev, avatarColor: hex }))}
                style={[styles.swatch, { backgroundColor: hex }, selected && styles.swatchSelected]}
              >
                {selected ? <Feather name="check" size={14} color="#FFFFFF" /> : null}
              </Pressable>
            );
          })}
        </View>

        <Text style={styles.fieldLabel}>Banner color</Text>
        <View style={styles.swatchRow}>
          {CUSTOM_SWATCHES.map(hex => {
            const selected =
              (custom.bannerColor || mobileColors.primary).toLowerCase() === hex.toLowerCase();
            return (
              <Pressable
                key={`bn-${hex}`}
                accessibilityRole="button"
                accessibilityLabel={`Banner color ${hex}`}
                onPress={() => setCustom(prev => ({ ...prev, bannerColor: hex }))}
                style={[styles.swatch, { backgroundColor: hex }, selected && styles.swatchSelected]}
              >
                {selected ? <Feather name="check" size={14} color="#FFFFFF" /> : null}
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* Edit Profile Text Fields */}
      <View style={styles.card}>
        <Text style={styles.sectionLabel}>EDIT PROFILE</Text>
        <Text style={styles.fieldLabel}>Display name</Text>
        <TextInput
          accessibilityLabel="Display name"
          style={styles.input}
          value={name}
          onChangeText={setName}
          placeholder="Your display name"
          placeholderTextColor={mobileColors.secondary}
          maxLength={80}
        />

        <Text style={styles.fieldLabel}>Custom status</Text>
        <TextInput
          accessibilityLabel="Custom status"
          style={styles.input}
          value={custom.statusText ?? ''}
          onChangeText={val => setCustom(prev => ({ ...prev, statusText: val }))}
          placeholder="Online, in class, gaming…"
          placeholderTextColor={mobileColors.secondary}
          maxLength={60}
        />

        <Text style={styles.fieldLabel}>About me (Bio)</Text>
        <TextInput
          accessibilityLabel="Bio"
          style={[styles.input, { minHeight: 80, textAlignVertical: 'top', paddingTop: 12 }]}
          value={custom.bio ?? ''}
          onChangeText={val => setCustom(prev => ({ ...prev, bio: val }))}
          placeholder="Tell your circles a bit about yourself"
          placeholderTextColor={mobileColors.secondary}
          multiline
          maxLength={240}
        />

        {saveError ? <Text accessibilityRole="alert" style={styles.error}>{saveError}</Text> : null}
        {saveMessage ? <Text accessibilityLiveRegion="polite" style={styles.success}>{saveMessage}</Text> : null}
        <Pressable
          accessibilityRole="button"
          disabled={saving}
          onPress={() => void save()}
          style={[styles.button, saving && { opacity: 0.45 }]}
        >
          <Text style={styles.buttonText}>{saving ? 'Saving…' : 'Save profile'}</Text>
        </Pressable>
      </View>

      {/* Account Info Card */}
      <View style={styles.card}>
        <Text style={styles.sectionLabel}>ACCOUNT ID</Text>
        <View style={styles.idBox}>
          <Text selectable style={styles.idText}>{account.userId}</Text>
        </View>
      </View>

      {/* Settings Toggles Card */}
      <View style={styles.menuCard}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: preferencesOpen }}
          onPress={() => setPreferencesOpen(value => !value)}
          style={styles.menuRow}
        >
          <Feather name="bell" size={18} color={mobileColors.body} />
          <Text style={styles.menuLabel}>
            {preferencesOpen ? 'Hide notification settings' : 'Notification settings'}
          </Text>
          <Feather
            name={preferencesOpen ? 'chevron-up' : 'chevron-right'}
            size={18}
            color={mobileColors.secondary}
          />
        </Pressable>
        {preferencesOpen ? (
          <View style={styles.expanded}>
            <NotificationPreferences accessToken={accessToken} />
          </View>
        ) : null}

        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: safetyOpen }}
          onPress={() => setSafetyOpen(value => !value)}
          style={[styles.menuRow, styles.menuRowBorder]}
        >
          <Feather name="shield" size={18} color={mobileColors.body} />
          <Text style={styles.menuLabel}>
            {safetyOpen ? 'Hide safety settings' : 'Safety and privacy'}
          </Text>
          <Feather
            name={safetyOpen ? 'chevron-up' : 'chevron-right'}
            size={18}
            color={mobileColors.secondary}
          />
        </Pressable>
        {safetyOpen ? (
          <View style={styles.expanded}>
            <Safety accessToken={accessToken} />
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 12 },
  heroCard: {
    backgroundColor: mobileColors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: mobileColors.divider,
    overflow: 'hidden',
  },
  heroBanner: { height: 74, backgroundColor: mobileColors.primary },
  heroBody: { paddingHorizontal: 16, paddingBottom: 16, gap: 4 },
  heroAvatarWrap: {
    marginTop: -36,
    marginBottom: 6,
    alignSelf: 'flex-start',
    padding: 4,
    borderRadius: 40,
    backgroundColor: mobileColors.surface,
  },
  name: { color: mobileColors.ink, fontSize: 22, fontWeight: '700' },
  statusText: { color: mobileColors.body, fontSize: 13 },
  email: { color: mobileColors.secondary, fontSize: 13 },
  bioPreview: {
    marginTop: 8,
    padding: 10,
    borderRadius: 10,
    backgroundColor: mobileColors.dock,
    gap: 4,
  },
  bioText: { color: mobileColors.body, fontSize: 13, lineHeight: 19 },
  statusChip: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    marginTop: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: mobileColors.dock,
  },
  statusDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: mobileColors.live },
  statusChipText: {
    color: mobileColors.body,
    fontSize: 12,
    fontWeight: '600',
    textTransform: 'capitalize',
  },
  card: {
    gap: 10,
    padding: 14,
    backgroundColor: mobileColors.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: mobileColors.divider,
  },
  sectionLabel: {
    color: mobileColors.secondary,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.7,
  },
  fieldLabel: { color: mobileColors.body, fontSize: 13, fontWeight: '600' },
  iconActionRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  removeBtn: {
    minHeight: 46,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: mobileColors.dangerSurface,
    justifyContent: 'center',
    alignItems: 'center',
  },
  removeBtnText: { color: mobileColors.danger, fontSize: 13, fontWeight: '700' },
  swatchRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingVertical: 2 },
  swatch: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatchSelected: { borderColor: '#FFFFFF' },
  muted: { color: mobileColors.secondary, fontSize: 14 },
  error: { color: mobileColors.danger, fontSize: 13 },
  success: { color: '#5FD18B', fontSize: 13, fontWeight: '600' },
  input: {
    borderWidth: 1,
    borderColor: mobileColors.divider,
    backgroundColor: mobileColors.input,
    borderRadius: 10,
    minHeight: 48,
    paddingHorizontal: 14,
    color: mobileColors.ink,
    fontSize: 15,
  },
  button: {
    backgroundColor: mobileColors.primary,
    borderRadius: 10,
    minHeight: 46,
    justifyContent: 'center',
    alignItems: 'center',
  },
  buttonText: { color: '#FFFFFF', fontWeight: '700', fontSize: 14 },
  idBox: { backgroundColor: mobileColors.rail, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10 },
  idText: { color: mobileColors.body, fontSize: 12, fontFamily: 'monospace' },
  menuCard: {
    backgroundColor: mobileColors.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: mobileColors.divider,
    overflow: 'hidden',
  },
  menuRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, minHeight: 52 },
  menuRowBorder: { borderTopWidth: 1, borderColor: mobileColors.divider },
  menuLabel: { flex: 1, color: mobileColors.ink, fontSize: 15, fontWeight: '600' },
  expanded: {
    paddingHorizontal: 14,
    paddingBottom: 14,
    borderTopWidth: 1,
    borderColor: mobileColors.divider,
  },
});
