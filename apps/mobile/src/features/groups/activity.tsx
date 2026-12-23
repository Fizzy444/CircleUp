import { Circles, type Kit } from '@circleup/circles';
import { Alert, View, Text, TextInput, Pressable, Image } from 'react-native';
import * as Picker from 'expo-image-picker';
import { randomUUID } from 'expo-crypto';
import { transport } from '../auth/grpc';
const ui: Kit = {
  Avatar: ({ name, group }) => (
    <View
      accessible={false}
      style={{
        width: 42,
        height: 42,
        borderRadius: 21,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: group
          ? '#12604b'
          : ['#ebdcfb', '#d8edf8', '#f9e6cd', '#dff4ee'][name.length % 4],
      }}
    >
      <Text
        style={{
          fontSize: 17,
          fontWeight: '700',
          color: group ? 'white' : '#263d36',
        }}
      >
        {name[0]?.toUpperCase()}
      </Text>
    </View>
  ),
  DateBadge: ({ month, day }) => (
    <View
      style={{
        alignItems: 'center',
        padding: 9,
        borderRadius: 12,
        minWidth: 54,
        backgroundColor: '#ddf4eb',
      }}
    >
      <Text style={{ color: '#166449', fontSize: 11, fontWeight: '700' }}>
        {month}
      </Text>
      <Text style={{ fontSize: 22, fontWeight: '600', color: '#174434' }}>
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
            borderColor: checked ? '#137956' : '#82948f',
            borderRadius: 10,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: checked ? '#137956' : 'white',
          }}
        >
          <Text style={{ color: 'white', fontSize: 12 }}>
            {checked ? '✓' : ''}
          </Text>
        </View>
        <Text style={{ color: '#192c26', fontSize: 16, flex: 1 }}>{label}</Text>
        <Text style={{ color: '#486256' }}>
          {count} · {percent}%
        </Text>
      </View>
      <View
        style={{
          backgroundColor: '#e3ece8',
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
            backgroundColor: '#13835f',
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
          borderRadius: card ? 16 : 0,
          backgroundColor: card ? 'white' : 'transparent',
          borderBottomWidth: kind === 'bar' ? 1 : 0,
          borderBottomColor: '#ccdad4',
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
            ? '#991b1b'
            : kind === 'good'
              ? '#17603e'
              : kind === 'muted'
                ? '#50635b'
                : '#172b22',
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
        borderBottomColor: '#117558',
        borderRadius: tab ? 0 : 24,
        opacity: disabled ? 0.6 : 1,
        backgroundColor: tab
          ? 'transparent'
          : primary
            ? '#13654d'
            : danger
              ? '#fff0ee'
              : selected
                ? '#c7efdf'
                : '#e8efec',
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
              ? '#912727'
              : selected
                ? '#085940'
                : '#405951',
        }}
      >
        {label}
      </Text>
    </Pressable>
  ),
  Field: ({ name, value, set, type, hint }) => (
    <View style={{ gap: 6, minWidth: 125, flexGrow: 1, flexShrink: 1 }}>
      <Text style={{ color: '#263e34' }}>{name}</Text>
      <TextInput
        accessibilityLabel={name}
        autoCapitalize="none"
        keyboardType={type === 'decimal' ? 'decimal-pad' : 'default'}
        value={value}
        placeholder={hint}
        placeholderTextColor="#61756a"
        onChangeText={set}
        style={{
          backgroundColor: 'white',
          minHeight: 46,
          padding: 10,
          color: '#172b22',
          borderRadius: 9,
          borderWidth: 1,
          borderColor: '#9caea3',
        }}
      />
      {type === 'date' && (
        <Text style={{ color: '#52665a' }}>YYYY-MM-DDTHH:mm</Text>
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
        <Text>Close photo</Text>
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
      throw Error('Allow camera access or choose an existing photo.');
    const r = await (
      camera ? Picker.launchCameraAsync : Picker.launchImageLibraryAsync
    )({ mediaTypes: ['images'], quality: 0.92 });
    if (r.canceled) return;
    const asset = r.assets[0],
      body = await (await fetch(asset.uri)).blob();
    const mime = asset.mimeType || body.type;
    return {
      name: asset.fileName || 'photo.jpg',
      size: body.size,
      mime,
      async put(url) {
        const result = await fetch(url, {
          method: 'PUT',
          body,
          headers: { 'Content-Type': mime },
        });
        if (!result.ok) throw Error('Upload failed. Please retry.');
      },
    };
  },
};
export function GroupActivity({ token }: { token: string }) {
  return (
    <Circles transport={transport} token={token} ui={ui} uuid={randomUUID} />
  );
}
