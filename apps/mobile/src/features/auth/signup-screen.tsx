import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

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
    if (!displayName.trim() || !email.trim() || !dateOfBirth || password.length < 12) {
      setError('Complete each field and use a password with at least 12 characters.');
      return;
    }
    const regionId = process.env.EXPO_PUBLIC_REGISTRATION_REGION_ID;
    if (!regionId) { setError('Registration is unavailable. Contact the administrator.'); return; }
    setPending(true);
    try {
      const response = await fetch(`${process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000/api/v1'}/auth/register`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ displayName, email, dateOfBirth, password, regionId }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || 'Unable to create your account. Try again.');
      setPassword('');
      setCreated(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create your account. Try again.');
    } finally { setPending(false); }
  }

  return <SafeAreaView style={styles.safe}>
    <KeyboardAvoidingView style={styles.safe} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.panel}>
          <Text style={styles.brand}>CircleUp</Text>
          <Text accessibilityRole="header" style={styles.title}>{created ? 'Account created' : 'Create your account'}</Text>
          {created ? <Text accessibilityLiveRegion="polite" style={styles.description}>Your account is pending email verification.</Text> : <>
            <Text style={styles.description}>Join your circles and stay connected.</Text>
            <Text style={styles.label}>Display name</Text>
            <TextInput accessibilityLabel="Display name" style={styles.input} value={displayName} onChangeText={setDisplayName} autoComplete="name" maxLength={80} />
            <Text style={styles.label}>Email address</Text>
            <TextInput accessibilityLabel="Email address" style={styles.input} value={email} onChangeText={setEmail} autoComplete="email" keyboardType="email-address" autoCapitalize="none" maxLength={254} />
            <Text style={styles.label}>Date of birth (YYYY-MM-DD)</Text>
            <TextInput accessibilityLabel="Date of birth, YYYY-MM-DD" style={styles.input} value={dateOfBirth} onChangeText={setDateOfBirth} placeholder="1990-01-31" placeholderTextColor="#65756b" maxLength={10} autoComplete="birthdate-full" />
            <Text style={styles.label}>Password</Text>
            <TextInput accessibilityLabel="Password, at least 12 characters" style={styles.input} value={password} onChangeText={setPassword} secureTextEntry autoComplete="new-password" maxLength={256} />
            <Text style={styles.help}>Use at least 12 characters.</Text>
            {!!error && <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>{error}</Text>}
            <Pressable accessibilityRole="button" accessibilityState={{ disabled: pending, busy: pending }} disabled={pending} onPress={submit} style={[styles.button, pending && styles.disabled]}>
              <Text style={styles.buttonText}>{pending ? 'Creating account…' : 'Create account'}</Text>
            </Pressable>
          </>}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#f4f7f5' },
  content: { flexGrow: 1, justifyContent: 'center', padding: 24 },
  panel: { alignSelf: 'center', width: '100%', maxWidth: 480, backgroundColor: '#fff', borderWidth: 1, borderColor: '#d7e1da', borderRadius: 20, padding: 24 },
  brand: { color: '#17603e', fontSize: 20, fontWeight: '700', marginBottom: 24 },
  title: { color: '#172b22', fontSize: 28, fontWeight: '700', marginBottom: 8 },
  description: { color: '#4e6055', fontSize: 15, lineHeight: 22, marginBottom: 24 },
  label: { color: '#172b22', fontSize: 14, fontWeight: '600', marginBottom: 6 },
  input: { borderWidth: 1, borderColor: '#9caea3', borderRadius: 8, padding: 12, minHeight: 48, color: '#172b22', fontSize: 16, marginBottom: 16 },
  help: { color: '#4e6055', fontSize: 13, marginTop: -8, marginBottom: 16 },
  error: { color: '#a01e28', marginBottom: 16, fontSize: 14 },
  button: { minHeight: 48, alignItems: 'center', justifyContent: 'center', padding: 12, borderRadius: 8, backgroundColor: '#17603e' },
  disabled: { opacity: 0.7 },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '700' },
});
