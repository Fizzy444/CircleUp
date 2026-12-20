import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import * as SecureStore from 'expo-secure-store';

export function LoginScreen() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [signedIn, setSignedIn] = useState(false);
  async function submit() {
    if (pending) return;
    if (!email.trim() || !password) { setError('Enter your email and password.'); return; }
    setPending(true); setError('');
    try {
      const response = await fetch(`${process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000/api/v1'}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || 'Unable to sign in. Try again.');
      if (typeof result.accessToken !== 'string' || typeof result.refreshToken !== 'string' || !Number.isInteger(result.expiresIn)) throw new Error('Invalid login response. Try again.');
      await SecureStore.setItemAsync('circleup.session', JSON.stringify({ accessToken: result.accessToken, refreshToken: result.refreshToken, expiresAt: Date.now() + result.expiresIn * 1000 }));
      setPassword(''); setSignedIn(true);
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to sign in. Try again.'); }
    finally { setPending(false); }
  }
  return <SafeAreaView style={styles.safe}><KeyboardAvoidingView style={styles.safe} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled"><View style={styles.panel}>
      <Text style={styles.brand}>CircleUp</Text><Text accessibilityRole="header" style={styles.title}>{signedIn ? 'Signed in' : 'Sign in to CircleUp'}</Text>
      {signedIn ? <Text accessibilityLiveRegion="polite" style={styles.description}>Your session is active.</Text> : <>
        <Text style={styles.label}>Email address</Text><TextInput accessibilityLabel="Email address" style={styles.input} autoComplete="email" keyboardType="email-address" autoCapitalize="none" maxLength={254} value={email} onChangeText={setEmail} />
        <Text style={styles.label}>Password</Text><TextInput accessibilityLabel="Password" style={styles.input} autoComplete="current-password" secureTextEntry maxLength={256} value={password} onChangeText={setPassword} />
        {!!error && <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>{error}</Text>}
        <Pressable accessibilityRole="button" accessibilityState={{ disabled: pending, busy: pending }} disabled={pending} onPress={submit} style={[styles.button, pending && { opacity: .7 }]}><Text style={styles.buttonText}>{pending ? 'Signing in…' : 'Sign in'}</Text></Pressable>
      </>}
    </View></ScrollView>
  </KeyboardAvoidingView></SafeAreaView>;
}
const styles = StyleSheet.create({ safe: { flex: 1, backgroundColor: '#f4f7f5' }, content: { flexGrow: 1, justifyContent: 'center', padding: 24 }, panel: { alignSelf: 'center', width: '100%', maxWidth: 480, padding: 24, borderRadius: 20, borderWidth: 1, borderColor: '#d7e1da', backgroundColor: '#fff' }, brand: { color: '#17603e', fontSize: 20, fontWeight: '700', marginBottom: 24 }, title: { color: '#172b22', fontSize: 28, fontWeight: '700', marginBottom: 24 }, description: { color: '#4e6055', fontSize: 16 }, label: { color: '#172b22', fontSize: 14, fontWeight: '600', marginBottom: 6 }, input: { borderWidth: 1, borderColor: '#9caea3', borderRadius: 8, minHeight: 48, padding: 12, fontSize: 16, color: '#172b22', marginBottom: 16 }, error: { color: '#a01e28', marginBottom: 16 }, button: { backgroundColor: '#17603e', borderRadius: 8, minHeight: 48, justifyContent: 'center', alignItems: 'center', padding: 12 }, buttonText: { fontSize: 16, fontWeight: '700', color: '#fff' } });
