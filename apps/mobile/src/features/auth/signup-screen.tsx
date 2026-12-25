import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { identityClient } from './grpc';
import { mobileColors } from '../mobile-styles';
import { BrandMark } from '../../components/discord-ui';

export function SignupScreen() {
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [password, setPassword] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState(false);

  async function submit() {
    if (pending) return;
    setError('');
    if (!displayName.trim() || !email.trim() || !dateOfBirth || password.length < 6) {
      setError('Complete each field and use a password with at least 6 characters.');
      return;
    }
    const regionId = process.env.EXPO_PUBLIC_REGISTRATION_REGION_ID;
    if (!regionId) {
      setError('Registration is unavailable. Contact the administrator.');
      return;
    }
    setPending(true);
    try {
      await identityClient.registerUser({ displayName, email, dateOfBirth, password, regionId });
      setPassword('');
      setCreated(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create your account. Try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        style={styles.safe}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.panel}>
            <View style={styles.brandRow}>
              <View style={styles.brandMarkWrap}>
                <BrandMark size={30} color="#FFFFFF" />
              </View>
              <Text style={styles.brand}>CircleUp</Text>
            </View>

            <Text accessibilityRole="header" style={styles.title}>
              {created ? 'Account created' : 'Create your account'}
            </Text>

            {created ? (
              <View style={styles.noticeBox}>
                <Text accessibilityLiveRegion="polite" style={styles.noticeText}>
                  Your account is pending email verification. Check your inbox to activate it.
                </Text>
              </View>
            ) : (
              <>
                <Text style={styles.description}>
                  Join your circles and stay connected with friends and family.
                </Text>

                <Text style={styles.label}>DISPLAY NAME</Text>
                <TextInput
                  accessibilityLabel="Display name"
                  style={styles.input}
                  value={displayName}
                  onChangeText={setDisplayName}
                  placeholder="How should circles see you?"
                  placeholderTextColor={mobileColors.secondary}
                  autoComplete="name"
                  maxLength={80}
                />

                <Text style={styles.label}>EMAIL</Text>
                <TextInput
                  accessibilityLabel="Email address"
                  style={styles.input}
                  value={email}
                  onChangeText={setEmail}
                  placeholder="you@example.com"
                  placeholderTextColor={mobileColors.secondary}
                  autoComplete="email"
                  keyboardType="email-address"
                  autoCapitalize="none"
                  maxLength={254}
                />

                <Text style={styles.label}>DATE OF BIRTH (YYYY-MM-DD)</Text>
                <TextInput
                  accessibilityLabel="Date of birth, YYYY-MM-DD"
                  style={styles.input}
                  value={dateOfBirth}
                  onChangeText={setDateOfBirth}
                  placeholder="1990-01-31"
                  placeholderTextColor={mobileColors.secondary}
                  maxLength={10}
                  autoComplete="birthdate-full"
                />

                <Text style={styles.label}>PASSWORD</Text>
                <TextInput
                  accessibilityLabel="Password, at least 6 characters"
                  style={styles.input}
                  value={password}
                  onChangeText={setPassword}
                  placeholder="At least 6 characters"
                  placeholderTextColor={mobileColors.secondary}
                  secureTextEntry
                  autoComplete="new-password"
                  maxLength={256}
                />
                <Text style={styles.help}>Use at least 6 characters.</Text>

                {!!error && (
                  <View style={styles.errorBox}>
                    <Text
                      accessibilityRole="alert"
                      accessibilityLiveRegion="polite"
                      style={styles.errorText}
                    >
                      {error}
                    </Text>
                  </View>
                )}

                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ disabled: pending, busy: pending }}
                  disabled={pending}
                  onPress={submit}
                  style={({ pressed }) => [
                    styles.button,
                    pending && styles.disabled,
                    pressed && !pending && { opacity: 0.85 },
                  ]}
                >
                  <Text style={styles.buttonText}>
                    {pending ? 'Creating account…' : 'Create account'}
                  </Text>
                </Pressable>
              </>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: mobileColors.rail },
  content: { flexGrow: 1, justifyContent: 'center', padding: 20 },
  panel: {
    alignSelf: 'center',
    width: '100%',
    maxWidth: 440,
    backgroundColor: mobileColors.surface,
    borderWidth: 1,
    borderColor: mobileColors.divider,
    borderRadius: 18,
    padding: 24,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 18,
  },
  brandMarkWrap: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: mobileColors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brand: { color: mobileColors.ink, fontSize: 20, fontWeight: '700' },
  title: { color: mobileColors.ink, fontSize: 26, fontWeight: '700', marginBottom: 6 },
  description: { color: mobileColors.secondary, fontSize: 14, lineHeight: 20, marginBottom: 20 },
  label: {
    color: mobileColors.body,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.7,
    marginBottom: 6,
  },
  input: {
    borderWidth: 1,
    borderColor: mobileColors.divider,
    borderRadius: 10,
    paddingHorizontal: 14,
    minHeight: 48,
    backgroundColor: mobileColors.input,
    color: mobileColors.ink,
    fontSize: 15,
    marginBottom: 14,
  },
  help: { color: mobileColors.secondary, fontSize: 12, marginTop: -8, marginBottom: 14 },
  errorBox: {
    padding: 10,
    borderRadius: 8,
    backgroundColor: mobileColors.dangerSurface,
    borderWidth: 1,
    borderColor: 'rgba(218, 55, 60, 0.5)',
    marginBottom: 14,
  },
  errorText: { color: mobileColors.danger, fontSize: 13 },
  noticeBox: {
    padding: 12,
    borderRadius: 10,
    backgroundColor: 'rgba(35, 165, 90, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(35, 165, 90, 0.45)',
    marginTop: 8,
  },
  noticeText: { color: mobileColors.ink, fontSize: 14, lineHeight: 20 },
  button: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 12,
    borderRadius: 10,
    backgroundColor: mobileColors.primary,
  },
  disabled: { opacity: 0.6 },
  buttonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
});
