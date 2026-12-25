import Feather from '@expo/vector-icons/Feather';
import { useEffect, useRef, useState } from 'react';
import {
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  AppState,
} from 'react-native';
import { SignupScreen } from './signup-screen';
import { restoreSession, saveSession, revokeSession } from './session';
import {
  groupsClient,
  identityClient,
  loginClient,
  notificationsClient,
  verificationClient,
} from './grpc';
import { WorkspaceHub, type PreloadedWorkspaceData } from '../workspace-hub';
import { mobileColors } from '../mobile-styles';
import { BrandMark, KeyboardSafeContainer } from '../../components/discord-ui';

async function preloadWorkspace(accessToken: string): Promise<PreloadedWorkspaceData> {
  const headers = { Authorization: `Bearer ${accessToken}` };
  const [meRes, groupsRes, socialRes, unreadRes] = await Promise.allSettled([
    identityClient.getMe({}, { headers }),
    groupsClient.listMyGroups({ page: { limit: 50 } }, { headers }),
    groupsClient.listSocialOverview({}, { headers }),
    notificationsClient.getUnreadCount({}, { headers }),
  ]);
  return {
    userId: meRes.status === 'fulfilled' ? meRes.value.userId : '',
    userName:
      meRes.status === 'fulfilled' && meRes.value.displayName?.trim()
        ? meRes.value.displayName.trim()
        : 'You',
    groups: groupsRes.status === 'fulfilled' ? [...groupsRes.value.groups] : [],
    social:
      socialRes.status === 'fulfilled'
        ? {
            friends: [...socialRes.value.friends],
            incoming: [...socialRes.value.incoming],
            outgoing: [...socialRes.value.outgoing],
          }
        : { friends: [], incoming: [], outgoing: [] },
    unreadCount: unreadRes.status === 'fulfilled' ? unreadRes.value.unreadCount : 0,
  };
}

export function LoginScreen() {
  const [signup, setSignup] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [booting, setBooting] = useState(true);
  const [bootStatus, setBootStatus] = useState('Checking session…');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [resetMessage, setResetMessage] = useState('');
  const [accessToken, setAccessToken] = useState<string>();
  const [initialData, setInitialData] = useState<PreloadedWorkspaceData>();
  const busy = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    const restore = async (initial = false) => {
      if (busy.current && !initial) return;
      busy.current = true;
      if (!initial) setPending(true);
      try {
        const session = await restoreSession();
        if (!mountedRef.current) return;
        if (session?.accessToken) {
          if (initial) setBootStatus('Loading your circles…');
          const preloaded = initial ? await preloadWorkspace(session.accessToken) : undefined;
          if (!mountedRef.current) return;
          if (preloaded) setInitialData(preloaded);
          setAccessToken(session.accessToken);
          setError('');
        } else {
          setAccessToken(undefined);
          setInitialData(undefined);
          setError('');
        }
      } catch {
        if (mountedRef.current) {
          setAccessToken(undefined);
          setInitialData(undefined);
          if (!initial) setError('Unable to restore your session. Sign in again.');
        }
      } finally {
        busy.current = false;
        if (mountedRef.current) {
          setPending(false);
          if (initial) setBooting(false);
        }
      }
    };
    void restore(true);
    const listener = AppState.addEventListener('change', state => {
      if (state === 'active') void restore(false);
    });
    return () => {
      mountedRef.current = false;
      listener.remove();
    };
  }, []);

  async function submit() {
    if (busy.current) return;
    if (!email.trim() || !password) {
      setError('Enter your email and password.');
      return;
    }
    busy.current = true;
    setPending(true);
    setError('');
    try {
      const result = await loginClient.login({ email, password });
      const session = await saveSession(result);
      setPassword('');
      setBootStatus('Loading your circles…');
      setBooting(true);
      const preloaded = await preloadWorkspace(session.accessToken);
      if (mountedRef.current) {
        setInitialData(preloaded);
        setAccessToken(session.accessToken);
      }
    } catch (err) {
      if (mountedRef.current) {
        setError(err instanceof Error ? err.message : 'Unable to sign in. Try again.');
      }
    } finally {
      busy.current = false;
      if (mountedRef.current) {
        setPending(false);
        setBooting(false);
      }
    }
  }

  async function signOut() {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError('');
    try {
      await revokeSession();
      setAccessToken(undefined);
      setInitialData(undefined);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to sign out. Try again.');
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  async function requestReset() {
    if (busy.current) return;
    if (!email.trim()) {
      setError('Enter your email address first.');
      return;
    }
    busy.current = true;
    setPending(true);
    setError('');
    setResetMessage('');
    try {
      await verificationClient.requestPasswordReset({ email: email.trim() });
      setResetMessage('If an account exists, a password reset link will be sent to your email.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to send reset link.');
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  if (booting) {
    return (
      <SafeAreaView style={styles.splash}>
        <BrandMark size={118} color={mobileColors.ink} animated />
        <Text style={styles.splashTitle}>CircleUp</Text>
        <Text style={styles.splashStatus}>{bootStatus}</Text>
      </SafeAreaView>
    );
  }

  if (accessToken) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: mobileColors.rail }}>
        <KeyboardSafeContainer backgroundColor={mobileColors.rail}>
          {!!error && (
            <View style={styles.topAlert}>
              <Text accessibilityRole="alert" style={styles.errorText}>
                {error}
              </Text>
            </View>
          )}
          <WorkspaceHub
            accessToken={accessToken}
            pending={pending}
            initialData={initialData}
            onSignOut={() => void signOut()}
          />
        </KeyboardSafeContainer>
      </SafeAreaView>
    );
  }

  if (signup) {
    return (
      <SafeAreaView style={styles.safe}>
        <Pressable
          accessibilityRole="button"
          style={styles.backRow}
          onPress={() => setSignup(false)}
        >
          <Feather name="arrow-left" size={18} color={mobileColors.link} />
          <Text style={styles.backText}>Back to sign in</Text>
        </Pressable>
        <SignupScreen />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardSafeContainer backgroundColor={mobileColors.rail}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.panel}>
            <View style={styles.brandRow}>
              <View style={styles.brandMarkWrap}>
                <BrandMark size={30} color="#FFFFFF" />
              </View>
              <Text style={styles.brand}>CircleUp</Text>
            </View>

            <Text accessibilityRole="header" style={styles.title}>
              Welcome back!
            </Text>
            <Text style={styles.subtitle}>
              We are excited to see you again in your circles.
            </Text>

            <Text style={styles.label}>EMAIL</Text>
            <TextInput
              accessibilityLabel="Email address"
              style={styles.input}
              autoComplete="email"
              keyboardType="email-address"
              autoCapitalize="none"
              placeholder="you@example.com"
              placeholderTextColor={mobileColors.secondary}
              maxLength={254}
              value={email}
              onChangeText={setEmail}
            />

            <Text style={styles.label}>PASSWORD</Text>
            <TextInput
              accessibilityLabel="Password"
              style={styles.input}
              autoComplete="current-password"
              secureTextEntry
              placeholder="Enter your password"
              placeholderTextColor={mobileColors.secondary}
              maxLength={256}
              value={password}
              onChangeText={setPassword}
            />

            <Pressable
              accessibilityRole="button"
              disabled={pending}
              onPress={requestReset}
              style={styles.forgotBtn}
            >
              <Text style={styles.linkText}>Forgot your password?</Text>
            </Pressable>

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

            {!!resetMessage && (
              <View style={styles.noticeBox}>
                <Text accessibilityLiveRegion="polite" style={styles.noticeText}>
                  {resetMessage}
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
                pending && { opacity: 0.6 },
                pressed && !pending && { opacity: 0.85 },
              ]}
            >
              <Text style={styles.buttonText}>{pending ? 'Signing in…' : 'Sign in'}</Text>
            </Pressable>

            <View style={styles.signupFooter}>
              <Text style={styles.footerHint}>Need an account?</Text>
              <Pressable accessibilityRole="button" onPress={() => setSignup(true)}>
                <Text style={styles.linkText}>Create account</Text>
              </Pressable>
            </View>
          </View>
        </ScrollView>
      </KeyboardSafeContainer>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: mobileColors.rail },
  splash: {
    flex: 1,
    backgroundColor: mobileColors.rail,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
  },
  splashTitle: {
    color: mobileColors.ink,
    fontSize: 26,
    fontWeight: '700',
    letterSpacing: 0.3,
    marginTop: 6,
  },
  splashStatus: {
    color: mobileColors.secondary,
    fontSize: 13,
    fontWeight: '500',
  },
  content: { flexGrow: 1, justifyContent: 'center', padding: 20 },
  topAlert: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: mobileColors.dangerSurface,
  },
  backRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 18,
    paddingVertical: 14,
  },
  backText: { color: mobileColors.link, fontSize: 15, fontWeight: '600' },
  panel: {
    alignSelf: 'center',
    width: '100%',
    maxWidth: 440,
    padding: 24,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: mobileColors.divider,
    backgroundColor: mobileColors.surface,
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
  subtitle: { color: mobileColors.secondary, fontSize: 14, lineHeight: 20, marginBottom: 20 },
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
    minHeight: 48,
    paddingHorizontal: 14,
    fontSize: 15,
    color: mobileColors.ink,
    backgroundColor: mobileColors.input,
    marginBottom: 14,
  },
  forgotBtn: { alignSelf: 'flex-start', marginTop: -6, marginBottom: 14, paddingVertical: 4 },
  linkText: { color: mobileColors.link, fontSize: 13, fontWeight: '600' },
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
    padding: 10,
    borderRadius: 8,
    backgroundColor: 'rgba(88, 101, 242, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(88, 101, 242, 0.45)',
    marginBottom: 14,
  },
  noticeText: { color: mobileColors.ink, fontSize: 13 },
  button: {
    backgroundColor: mobileColors.primary,
    borderRadius: 10,
    minHeight: 48,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 12,
  },
  buttonText: { fontSize: 15, fontWeight: '700', color: '#FFFFFF' },
  signupFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 18,
  },
  footerHint: { color: mobileColors.secondary, fontSize: 13 },
});
