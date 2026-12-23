import { useEffect, useRef, useState } from 'react';
import { AppState, KeyboardAvoidingView, Platform, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { restoreSession, saveSession, revokeSession } from './session';
import { loginClient, verificationClient } from './grpc';
import { GroupActivity } from '../groups/activity';
import { AccountDetails } from '../users/account-details';

export function LoginScreen() {
  const [groups, showGroups] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [resetMessage, setResetMessage] = useState('');
  const [accessToken, setAccessToken] = useState<string>();
  const signedIn = Boolean(accessToken);
  const busy = useRef(false);
  useEffect(() => {
    let mounted = true;
    const restore = async (initial = false) => {
      if (busy.current && !initial) return;
      busy.current = true;
      setPending(true);
      try { const session = await restoreSession(); if (mounted) { setAccessToken(session?.accessToken); setError(''); } }
      catch { if (mounted) { setAccessToken(undefined); setError('Unable to restore your session. Sign in again.'); } }
      finally { busy.current = false; if (mounted) setPending(false); }
    };
    void restore(true);
    const listener = AppState.addEventListener('change', state => { if (state === 'active') void restore(); });
    return () => { mounted = false; listener.remove(); };
  }, []);
  async function submit() {
    if (busy.current) return;
    if (!email.trim() || !password) { setError('Enter your email and password.'); return; }
    busy.current = true; setPending(true); setError('');
    try {
      const result = await loginClient.login({ email, password });
      const session = await saveSession(result);
      setPassword(''); setAccessToken(session.accessToken);
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to sign in. Try again.'); }
    finally { busy.current = false; setPending(false); }
  }
  async function signOut() {
    if (busy.current) return;
    busy.current = true; setPending(true); setError('');
    try { await revokeSession(); setAccessToken(undefined); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to sign out. Try again.'); }
    finally { busy.current = false; setPending(false); }
  }
  async function requestReset() {
    if (busy.current) return;
    if (!email.trim()) { setError('Enter your email address first.'); return; }
    busy.current = true; setPending(true); setError(''); setResetMessage('');
    try { await verificationClient.requestPasswordReset({ email: email.trim() }); setResetMessage('If an account exists, a password reset link will be sent to your email.'); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to send reset link.'); }
    finally { busy.current = false; setPending(false); }
  }
  if(groups && accessToken) return <SafeAreaView style={styles.safe}><KeyboardAvoidingView style={styles.safe} behavior={Platform.OS==='ios'?'padding':undefined}>
    <Pressable accessibilityRole="button" onPress={()=>showGroups(false)} style={{padding:14}}><Text style={{color:'#12604b',fontSize:16,fontWeight:'600'}}>‹  My account</Text></Pressable>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{paddingHorizontal:14,paddingBottom:48,width:'100%',maxWidth:760,alignSelf:'center'}}><GroupActivity token={accessToken}/></ScrollView>
  </KeyboardAvoidingView></SafeAreaView>;
  return <SafeAreaView style={styles.safe}><KeyboardAvoidingView style={styles.safe} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled"><View style={styles.panel}>
      <Text style={styles.brand}>CircleUp</Text><Text accessibilityRole="header" style={styles.title}>{signedIn ? (groups ? 'My groups' : 'My account') : 'Sign in to CircleUp'}</Text>
      {accessToken ? <><Pressable accessibilityRole="button" style={[styles.button,{marginBottom:18}]} onPress={()=>showGroups(!groups)}><Text style={styles.buttonText}>{groups?'My account':'Group activity'}</Text></Pressable><AccountDetails accessToken={accessToken} />{!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}<Pressable accessibilityRole="button" disabled={pending} onPress={signOut} style={[styles.button, { marginTop: 24 }]}><Text style={styles.buttonText}>{pending ? 'Please wait…' : 'Sign out'}</Text></Pressable></> : <>
        <Text style={styles.label}>Email address</Text><TextInput accessibilityLabel="Email address" style={styles.input} autoComplete="email" keyboardType="email-address" autoCapitalize="none" maxLength={254} value={email} onChangeText={setEmail} />
        <Text style={styles.label}>Password</Text><TextInput accessibilityLabel="Password" style={styles.input} autoComplete="current-password" secureTextEntry maxLength={256} value={password} onChangeText={setPassword} />
        {!!error && <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>{error}</Text>}
        <Pressable accessibilityRole="button" accessibilityState={{ disabled: pending, busy: pending }} disabled={pending} onPress={submit} style={[styles.button, pending && { opacity: .7 }]}><Text style={styles.buttonText}>{pending ? 'Signing in…' : 'Sign in'}</Text></Pressable>
        <Pressable accessibilityRole="button" disabled={pending} onPress={requestReset} style={{ paddingVertical: 14 }}><Text style={{ color: '#17603e', fontWeight: '600' }}>Forgot your password?</Text></Pressable>
        {!!resetMessage && <Text accessibilityLiveRegion="polite" style={styles.description}>{resetMessage}</Text>}
      </>}
    </View></ScrollView>
  </KeyboardAvoidingView></SafeAreaView>;
}
const styles = StyleSheet.create({ safe: { flex: 1, backgroundColor: '#f4f7f5' }, content: { flexGrow: 1, justifyContent: 'center', padding: 24 }, panel: { alignSelf: 'center', width: '100%', maxWidth: 480, padding: 24, borderRadius: 20, borderWidth: 1, borderColor: '#d7e1da', backgroundColor: '#fff' }, brand: { color: '#17603e', fontSize: 20, fontWeight: '700', marginBottom: 24 }, title: { color: '#172b22', fontSize: 28, fontWeight: '700', marginBottom: 24 }, description: { color: '#4e6055', fontSize: 16 }, label: { color: '#172b22', fontSize: 14, fontWeight: '600', marginBottom: 6 }, input: { borderWidth: 1, borderColor: '#9caea3', borderRadius: 8, minHeight: 48, padding: 12, fontSize: 16, color: '#172b22', marginBottom: 16 }, error: { color: '#a01e28', marginBottom: 16 }, button: { backgroundColor: '#17603e', borderRadius: 8, minHeight: 48, justifyContent: 'center', alignItems: 'center', padding: 12 }, buttonText: { fontSize: 16, fontWeight: '700', color: '#fff' } });
