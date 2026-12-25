import { Circles, type Kit } from '@circleup/circles';
import { Alert, View, Text, TextInput, Pressable, Image } from 'react-native';
import * as Picker from 'expo-image-picker';
import { randomUUID } from 'expo-crypto';
import { transport } from '../auth/grpc';
import { mobileColors } from '../mobile-styles';
import { DiscordAvatar } from '../../components/discord-ui';
const ui: Kit = {
  Avatar: ({ name, group }) => (
    <DiscordAvatar name={name} size={40} squircle={group} color={group ? mobileColors.primary : undefined} />
  ),
  DateBadge: ({ month, day }) => (
    <View
      style={{
        alignItems: 'center',
        padding: 9,
        borderRadius: 12,
        minWidth: 54,
        backgroundColor: mobileColors.primaryMuted,
      }}
    >
      <Text style={{ color: mobileColors.link, fontSize: 11, fontWeight: '700' }}>
        {month}
      </Text>
      <Text style={{ fontSize: 22, fontWeight: '600', color: mobileColors.ink }}>
        {day}
      </Text>
    </View>
  ),
  Choice: ({ label, percent, count, checked, disabled, on }) => (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked, disabled }}
      disabled={disabled}
      onPress={on}
      style={{ gap: 8, paddingVertical: 6 }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View
          style={{
            width: 20,
            height: 20,
            borderWidth: 2,
            borderColor: checked ? mobileColors.link : mobileColors.inputBorder,
            borderRadius: 10,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: checked ? mobileColors.primary : mobileColors.surface,
          }}
        >
          <Text style={{ color: 'white', fontSize: 12 }}>
            {checked ? '✓' : ''}
          </Text>
        </View>
        <Text style={{ color: mobileColors.ink, fontSize: 16, flex: 1 }}>{label}</Text>
        <Text style={{ color: mobileColors.secondary }}>
          {count} · {percent}%
        </Text>
      </View>
      <View
        style={{
          backgroundColor: mobileColors.primaryMuted,
          height: 7,
          marginLeft: 30,
          borderRadius: 4,
        }}
      >
        <View
          style={{
            width: (percent + '%') as `${number}%`,
            height: 7,
            borderRadius: 4,
            backgroundColor: mobileColors.primary,
          }}
        />
      </View>
    </Pressable>
  ),
  Section: ({ visible, children }) => (
    <View style={{ display: visible ? 'flex' : 'none', gap: 14 }}>
      {children}
    </View>
  ),
  Box: ({ kind, children }) => {
    const row = ['row', 'bar', 'entry', 'between', 'gallery'].includes(
      kind || '',
    );
    const card = kind === 'card' || kind === 'list';
    return (
      <View
        style={{
          flexDirection: row ? 'row' : 'column',
          alignItems: row ? 'center' : 'stretch',
          flexWrap:
            kind === 'row' || kind === 'between' || kind === 'gallery'
              ? 'wrap'
              : 'nowrap',
          justifyContent: kind === 'between' ? 'space-between' : undefined,
          gap:
            kind === 'bar'
              ? 0
              : kind === 'gallery' || kind === 'body'
                ? 3
                : row
                  ? 8
                  : 16,
          flex: kind === 'body' ? 1 : undefined,
          flexShrink: kind === 'entry' ? 1 : 0,
          padding: card ? 15 : 0,
          borderRadius: card ? 14 : 0,
          backgroundColor: card ? mobileColors.surface : 'transparent',
          borderWidth: card ? 1 : 0,
          borderColor: card ? mobileColors.divider : 'transparent',
          borderBottomWidth: kind === 'bar' ? 1 : card ? 1 : 0,
          borderBottomColor: mobileColors.divider,
        }}
      >
        {children}
      </View>
    );
  },
  Label: ({ children, kind }) => (
    <Text
      selectable
      accessibilityRole={
        kind === 'error'
          ? 'alert'
          : kind === 'heading' || kind === 'title'
            ? 'header'
            : undefined
      }
      style={{
        flexShrink: 1,
        color:
          kind === 'error'
            ? mobileColors.danger
            : kind === 'good'
              ? '#75dba1'
              : kind === 'muted'
                ? mobileColors.secondary
                : mobileColors.ink,
        fontSize:
          kind === 'value'
            ? 28
            : kind === 'title'
              ? 21
              : kind === 'heading'
                ? 18
                : 15,
        fontWeight: ['heading', 'title', 'value'].includes(kind || '')
          ? '700'
          : '400',
      }}
    >
      {children}
    </Text>
  ),
  Button: ({ label, on, disabled, selected, danger, tab, primary }) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled, selected }}
      disabled={disabled}
      onPress={on}
      style={{
        minHeight: 44,
        maxWidth: '100%',
        justifyContent: 'center',
        padding: tab ? 0 : 11,
        flex: tab ? 1 : undefined,
        borderBottomWidth: tab && selected ? 3 : 0,
        borderBottomColor: mobileColors.link,
        borderRadius: tab ? 0 : 6,
        opacity: disabled ? 0.6 : 1,
        backgroundColor: tab
          ? 'transparent'
          : primary
            ? mobileColors.primary
            : danger
              ? mobileColors.dangerSurface
              : selected
                ? mobileColors.primaryMuted
                : mobileColors.surface,
      }}
    >
      <Text
        style={{
          textAlign: 'center',
          fontWeight: '600',
          fontSize: tab ? 13 : 15,
          color: primary
            ? 'white'
            : danger
              ? mobileColors.danger
              : selected
                ? mobileColors.link
                : mobileColors.ink,
        }}
      >
        {label}
      </Text>
    </Pressable>
  ),
  Field: ({ name, value, set, type, hint }) => (
    <View style={{ gap: 6, minWidth: 125, flexGrow: 1, flexShrink: 1 }}>
      <Text style={{ color: mobileColors.secondary }}>{name}</Text>
      <TextInput
        accessibilityLabel={name}
        autoCapitalize="none"
        keyboardType={type === 'decimal' ? 'decimal-pad' : 'default'}
        value={value}
        placeholder={hint}
        placeholderTextColor={mobileColors.secondary}
        onChangeText={set}
        style={{
          backgroundColor: mobileColors.input,
          minHeight: 46,
          paddingHorizontal: 12,
          paddingVertical: 10,
          color: mobileColors.ink,
          borderRadius: 10,
          borderWidth: 1,
          borderColor: mobileColors.divider,
        }}
      />
      {type === 'date' && (
        <Text style={{ color: mobileColors.secondary }}>YYYY-MM-DDTHH:mm</Text>
      )}
    </View>
  ),
  Photo: ({ label, url, on, full }) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={on}
      style={{ width: full ? '100%' : '32.4%' }}
    >
      <Image
        source={{ uri: url }}
        resizeMode={full ? 'contain' : 'cover'}
        style={{ width: '100%', aspectRatio: full ? 0.9 : 1, borderRadius: 6 }}
      />
      {full ? (
        <Text style={{ color: mobileColors.ink }}>Close photo</Text>
      ) : label.startsWith('Album') ? (
        <Text
          style={{
            position: 'absolute',
            bottom: 3,
            left: 3,
            color: 'white',
            backgroundColor: '#000a',
            padding: 3,
          }}
        >
          Cover
        </Text>
      ) : null}
    </Pressable>
  ),
  confirm: (message) =>
    new Promise((resolve) =>
      Alert.alert(
        'CircleUp',
        message,
        [
          { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
          { text: 'Confirm', onPress: () => resolve(true) },
        ],
        { cancelable: true, onDismiss: () => resolve(false) },
      ),
    ),
  async pick(camera) {
    if (camera && !(await Picker.requestCameraPermissionsAsync()).granted)
      throw Error('Allow camera access or choose an existing photo or video.');
    const r = await (
      camera ? Picker.launchCameraAsync : Picker.launchImageLibraryAsync
    )({ mediaTypes: ['images', 'videos'], quality: 0.92 });
    if (r.canceled) return;
    const asset = r.assets[0]!;
    const body = await (await fetch(asset.uri)).blob();
    const isVideo = asset.type === 'video';
    const rawMime = asset.mimeType || body.type || (isVideo ? 'video/mp4' : 'image/jpeg');
    const mime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
    return {
      name: asset.fileName || (isVideo ? 'video.mp4' : 'photo.jpg'),
      size: body.size,
      mime,
      async put(url) {
        // Rewrite localhost/127.0.0.1 presigned URL to the gateway LAN IP so physical phones can reach Floci.
        const grpcUrl = process.env.EXPO_PUBLIC_GRPC_URL?.trim() ?? '';
        const host = grpcUrl.match(/^https?:\/\/([^/:]+)/i)?.[1];
        const targetUrl =
          host && /^http:\/\/(localhost|127\.0\.0\.1)(?::|\/|$)/i.test(url)
            ? url.replace(/^(http:\/\/)(localhost|127\.0\.0\.1)/i, `$1${host}`)
            : url;
        const result = await fetch(targetUrl, {
          method: 'PUT',
          body,
          headers: { 'Content-Type': mime },
        });
        if (!result.ok) throw Error('Upload failed. Please retry.');
      },
    };
  },
};
export function GroupActivity({ token, groupId, section }: { token: string; groupId?: string; section?: import('@circleup/circles').ActivitySection }) {
  return (
    <Circles key={groupId} transport={transport} token={token} ui={ui} uuid={randomUUID} groupId={groupId} section={section} />
  );
}
