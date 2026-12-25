'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Code, ConnectError } from '@connectrpc/connect';
import {
  browserSessionClient,
  groupsClient,
  identityClient,
  notificationsClient,
} from './grpc';
import { AuthLayout } from './auth-layout';
import styles from './signup-form.module.css';
import brandStyles from '../../components/brand.module.css';
import { LoadingMark } from '../../components/brand';
import {
  MemberWorkspace,
  type PreloadedWebWorkspaceData,
} from '../../components/member-workspace';

let renewal: Promise<boolean> | undefined;
function renewSession(): Promise<boolean> {
  if (!renewal) {
    const refresh = async () => {
      try {
        return (await browserSessionClient.renew({})).signedIn;
      } catch (error) {
        if (ConnectError.from(error).code === Code.Unauthenticated) return false;
        throw new Error('Unable to restore your session. Sign in again.');
      }
    };
    const run = async () =>
      navigator.locks
        ? await navigator.locks.request('circleup-session-renewal', refresh)
        : await refresh();
    renewal = run().finally(() => {
      renewal = undefined;
    });
  }
  return renewal;
}

async function preloadWorkspace(): Promise<PreloadedWebWorkspaceData> {
  const [meRes, groupsRes, socialRes, unreadRes] = await Promise.allSettled([
    identityClient.getMe({}),
    groupsClient.listMyGroups({ page: { limit: 50 } }),
    groupsClient.listSocialOverview({}),
    notificationsClient.getUnreadCount({}),
  ]);
  return {
    userId: meRes.status === 'fulfilled' ? meRes.value.userId : '',
    userName:
      meRes.status === 'fulfilled' && (meRes.value.displayName?.trim() || meRes.value.email)
        ? meRes.value.displayName?.trim() || meRes.value.email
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

export function LoginForm() {
  const [booting, setBooting] = useState(true);
  const [bootStatus, setBootStatus] = useState('Checking session…');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [signedIn, setSignedIn] = useState(false);
  const [email, setEmail] = useState('');
  const [initialData, setInitialData] = useState<PreloadedWebWorkspaceData>();

  useEffect(() => {
    let mounted = true;
    renewSession()
      .then(async active => {
        if (!mounted) return;
        if (active) {
          setBootStatus('Loading your circles…');
          const data = await preloadWorkspace();
          if (!mounted) return;
          setInitialData(data);
          setSignedIn(true);
        } else {
          setSignedIn(false);
        }
      })
      .catch(err => {
        if (mounted) {
          setError(err instanceof Error ? err.message : 'Unable to restore your session.');
        }
      })
      .finally(() => {
        if (mounted) setBooting(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError('');
    const form = event.currentTarget;
    try {
      const data = new FormData(form);
      const address = String(data.get('email') ?? '');
      await browserSessionClient.signIn({
        email: address,
        password: String(data.get('password') ?? ''),
      });
      setEmail(address);
      form.reset();
      setBootStatus('Loading your circles…');
      setBooting(true);
      const preloaded = await preloadWorkspace();
      setInitialData(preloaded);
      setSignedIn(true);
    } catch (err) {
      setError(
        err instanceof ConnectError
          ? err.rawMessage
          : err instanceof Error
            ? err.message
            : 'Unable to sign in. Try again.',
      );
    } finally {
      setPending(false);
      setBooting(false);
    }
  }

  if (booting) {
    return (
      <div className={brandStyles.splashScreen}>
        <LoadingMark size={118} />
        <div className={brandStyles.splashTitle}>CircleUp</div>
        <div className={brandStyles.splashStatus}>{bootStatus}</div>
      </div>
    );
  }

  if (signedIn) {
    return (
      <MemberWorkspace
        email={email}
        initialData={initialData}
        onSignOut={() => {
          setSignedIn(false);
          setInitialData(undefined);
          setEmail('');
        }}
      />
    );
  }

  return (
    <AuthLayout title="Welcome back!">
      <form onSubmit={submit} className={styles.form}>
        <label>
          Email address
          <input type="email" name="email" autoComplete="email" required maxLength={254} />
        </label>
        <label>
          Password
          <input type="password" name="password" autoComplete="current-password" required maxLength={256} />
        </label>
        {error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
        <button className={styles.button} type="submit" disabled={pending}>
          {pending ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
      <p className={styles.footer}>
        <a href="/sign-up">Create an account</a>
      </p>
      <p className={styles.footer}>
        <a href="/verify-email">Verify your email</a>
      </p>
      <p className={styles.footer}>
        <a href="/reset-password">Forgot your password?</a>
      </p>
    </AuthLayout>
  );
}
