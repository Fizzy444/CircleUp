import { useEffect, useState } from 'react';
import { mobileColors } from '../mobile-styles';
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import type { UserBlock } from '@circleup/generated/web/admin/v1/moderation_pb';
import { blockClient, reportClient } from '../auth/grpc';

const types = ['user', 'group', 'message', 'media', 'event', 'call', 'expense'];

export function Safety({ accessToken }: { accessToken: string }) {
  const [mode, setMode] = useState<'report' | 'block'>('report');
  const [type, setType] = useState('user');
  const [id, setId] = useState('');
  const [reason, setReason] = useState('');
  const [blocks, setBlocks] = useState<UserBlock[]>();
  const [cursors, setCursors] = useState(['']);
  const [next, setNext] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [listError, setListError] = useState('');
  const [message, setMessage] = useState('');
  const cursor = cursors[cursors.length - 1];
  const headers = { Authorization: `Bearer ${accessToken}` };

  useEffect(() => {
    const controller = new AbortController();
    setBlocks(undefined); setListError('');
    blockClient.listBlocks({ page: { limit: 20, cursor } }, { headers: { Authorization: `Bearer ${accessToken}` }, signal: controller.signal }).then(response => {
      if (!controller.signal.aborted) { setBlocks(response.blocks); setNext(response.page?.nextCursor || ''); }
    }).catch(reason => { if (!controller.signal.aborted) setListError(reason instanceof Error ? reason.message : 'Unable to load blocked users.'); });
    return () => controller.abort();
  }, [accessToken, cursor, attempt]);

  async function submit() {
    if (!id.trim() || (mode === 'report' && reason.trim().length < 5)) { setError('Enter an ID and a valid reason.'); return; }
    setBusy(true); setError(''); setMessage('');
    try {
      if (mode === 'report') {
        const result = await reportClient.submitReport({ targetType: type, targetId: id.trim(), reason: reason.trim() }, { headers });
        setMessage(`Report submitted. Reference: ${result.reportId}`);
      } else {
        await blockClient.createBlock({ blockedUserId: id.trim(), reason: reason.trim() || undefined }, { headers });
        setMessage('User blocked.'); setCursors(['']); setAttempt(previous => previous + 1);
      }
      setId(''); setReason('');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to complete the action.'); }
    finally { setBusy(false); }
  }

  async function unblock(userId: string) {
    setBusy(true); setError(''); setMessage('');
    try { await blockClient.removeBlock({ blockedUserId: userId }, { headers }); setMessage('User unblocked.'); setCursors(['']); setAttempt(previous => previous + 1); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to unblock user.'); }
    finally { setBusy(false); }
  }

  return <View style={styles.section}>
    <Text accessibilityRole="header" style={styles.heading}>Safety and privacy</Text>
    <View style={styles.choices}>{(['report', 'block'] as const).map(value => <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: mode === value }} onPress={() => { setMode(value); setId(''); setReason(''); setError(''); setMessage(''); }} style={[styles.choice, mode === value && styles.selected]}><Text style={styles.label}>{value === 'report' ? 'Report activity' : 'Block user'}</Text></Pressable>)}</View>
    {mode === 'report' && <><Text style={styles.label}>Report type</Text><View style={styles.choices}>{types.map(value => <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: type === value }} onPress={() => setType(value)} style={[styles.choice, type === value && styles.selected]}><Text style={styles.label}>{value}</Text></Pressable>)}</View></>}
    <TextInput accessibilityLabel={mode === 'report' ? 'Reported item ID' : 'User account ID'} placeholder={mode === 'report' ? 'Reported item ID' : 'User account ID'} placeholderTextColor={mobileColors.secondary} autoCapitalize="none" maxLength={36} value={id} onChangeText={setId} style={styles.input} />
    <TextInput accessibilityLabel="Reason" placeholder={mode === 'block' ? 'Reason (optional)' : 'Reason'} placeholderTextColor={mobileColors.secondary} multiline maxLength={mode === 'block' ? 500 : 1000} value={reason} onChangeText={setReason} style={[styles.input, { minHeight: 76 }]} />
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}{message ? <Text accessibilityLiveRegion="polite" style={styles.label}>{message}</Text> : null}
    <Pressable accessibilityRole="button" disabled={busy} onPress={() => void submit()} style={[styles.button, busy && { opacity: .5 }]}><Text style={styles.buttonText}>{busy ? 'Please wait…' : mode === 'report' ? 'Submit report' : 'Block user'}</Text></Pressable>
    <Text accessibilityRole="header" style={styles.heading}>Blocked users</Text>
    {listError ? <><Text accessibilityRole="alert" style={styles.error}>{listError}</Text><Pressable accessibilityRole="button" onPress={() => setAttempt(value => value + 1)} style={styles.choice}><Text style={styles.label}>Try again</Text></Pressable></> : !blocks ? <Text>Loading blocked users…</Text> : blocks.length ? blocks.map(block => <View key={block.blockId} style={styles.block}><Text selectable style={styles.label}>{block.blockedUserId}</Text>{block.reason && <Text style={styles.label}>{block.reason}</Text>}<Pressable accessibilityRole="button" disabled={busy} onPress={() => Alert.alert('Unblock user?', 'This will remove the block.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Unblock', onPress: () => void unblock(block.blockedUserId) }])} style={styles.choice}><Text style={styles.label}>Unblock</Text></Pressable></View>) : <Text style={styles.label}>No blocked users.</Text>}
    {blocks && (cursors.length > 1 || next) ? <View style={styles.choices}><Pressable accessibilityRole="button" disabled={cursors.length === 1} onPress={() => setCursors(previous => previous.slice(0, -1))} style={styles.choice}><Text style={styles.label}>Previous</Text></Pressable><Pressable accessibilityRole="button" disabled={!next} onPress={() => setCursors(previous => [...previous, next])} style={styles.choice}><Text style={styles.label}>Next</Text></Pressable></View> : null}
  </View>;
}

const styles = StyleSheet.create({
  section: { gap: 14, marginTop: 10 }, heading: { color: mobileColors.ink, fontSize: 19, fontWeight: '700' }, label: { color: mobileColors.secondary, fontSize: 14 }, error: { color: mobileColors.danger },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, choice: { borderWidth: 1, borderColor: mobileColors.inputBorder, borderRadius: 6, minHeight: 44, padding: 10, justifyContent: 'center' }, selected: { backgroundColor: mobileColors.primaryMuted, borderColor: mobileColors.primary },
  input: { color: mobileColors.ink, backgroundColor: mobileColors.input, borderWidth: 1, borderColor: mobileColors.divider, borderRadius: 10, minHeight: 48, padding: 12, fontSize: 15 },
  button: { backgroundColor: mobileColors.primary, minHeight: 48, justifyContent: 'center', alignItems: 'center', borderRadius: 8 }, buttonText: { color: '#fff', fontWeight: '700' },
  block: { gap: 8, borderTopWidth: 1, borderColor: mobileColors.border, paddingTop: 12 },
});
