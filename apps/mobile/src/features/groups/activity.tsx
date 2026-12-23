import { Circles, type Kit } from '@circleup/circles';
import { Alert, View, Text, TextInput, Pressable, Image } from 'react-native';
import * as Picker from 'expo-image-picker';
import { randomUUID } from 'expo-crypto';
import { transport } from '../auth/grpc';
const ui: Kit = {
  Section: ({ visible, children }) => (
    <View style={{ display: visible ? 'flex' : 'none', gap: 14 }}>
      {children}
    </View>
  ),
  Box: ({ kind, children }) => {
    const row = kind === 'row' || kind === 'bar',
      card = kind === 'card' || kind === 'hero';
    return (
      <View
        style={{
          gap: row ? 8 : 14,
          flexDirection: row ? 'row' : 'column',
          flexWrap: row ? 'wrap' : 'nowrap',
          alignItems: row ? 'center' : 'stretch',
          borderRadius: 16,
          padding: card ? 12 : 0,
          backgroundColor:
            kind === 'hero' ? '#dff5e8' : card ? '#f3f6f4' : 'transparent',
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
  Button: ({ label, on, disabled, selected, danger }) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled, selected }}
      disabled={disabled}
      onPress={on}
      style={{
        minHeight: 44,
        maxWidth: '100%',
        justifyContent: 'center',
        padding: 10,
        borderRadius: 10,
        opacity: disabled ? 0.6 : 1,
        backgroundColor: danger ? '#fce3e1' : selected ? '#17603e' : '#e3ebe6',
      }}
    >
      <Text
        style={{
          textAlign: 'center',
          fontWeight: '600',
          color: danger ? '#912727' : selected ? 'white' : '#194233',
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
  Photo: ({ label, url, on }) => (
    <Pressable accessibilityRole="button" onPress={on}>
      <Image
        source={{ uri: url }}
        resizeMode="contain"
        style={{ height: 240, width: '100%', borderRadius: 12 }}
      />
      <Text>{label}</Text>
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
