import { useRef } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { useChat } from '@circleup/circles';
import { transport } from '../auth/grpc';
import { mobileColors as c } from '../mobile-styles';

export function CircleChat({ groupId, token }: { groupId: string; token: string }) {
  const chat = useChat(transport, groupId, randomUUID, token);
  const input = useRef<TextInput>(null);
  const list = useRef<FlatList>(null);
  const newest = chat.messages.slice().reverse();

  return (
    <View style={{ flex: 1 }}>
      {!newest.length && <View style={s.empty}>
        <Text style={s.author}>{chat.loading ? 'Loading messages…' : chat.problem || 'Start the conversation'}</Text>
      </View>}
      <FlatList ref={list} inverted data={newest} keyExtractor={item => item.messageId}
        style={newest.length ? { flex: 1 } : { flexGrow: 0 }}
        keyboardShouldPersistTaps="handled" maintainVisibleContentPosition={{ minIndexForVisible: 0, autoscrollToTopThreshold: 60 }}
        ListFooterComponent={chat.more ? (
          <Pressable accessibilityRole="button" disabled={chat.loading} onPress={chat.loadOlder}>
            <Text style={s.action}>{chat.loading ? 'Loading…' : 'Load earlier messages'}</Text>
          </Pressable>
        ) : null}
        renderItem={({ item: m }) => (
          <View style={s.message}>
            <Text style={s.avatar}>{m.author.slice(0, 1).toUpperCase()}</Text>
            <View style={{ flex: 1 }}>
              <Text style={s.author}>{m.author}{m.mine && ' · You'}</Text>
              <Text style={s.meta}>{new Date(m.createdAt).toLocaleString()}{m.edited && ' · edited'}</Text>
              {m.replyTo && <Text style={s.quote} numberOfLines={2}>{m.quote || 'Message unavailable'}</Text>}
              <Text style={s.body} selectable>{m.body}</Text>
              <View style={s.row}>
                <Pressable accessibilityRole="button" disabled={chat.busy} onPress={() => {
                  chat.start('reply', m);
                  input.current?.focus();
                }}><Text style={s.action}>Reply</Text></Pressable>
                {m.mine && <Pressable accessibilityRole="button" disabled={chat.busy} onPress={() => {
                  chat.start('edit', m);
                  input.current?.focus();
                }}><Text style={s.action}>Edit</Text></Pressable>}
                {m.canDelete && <Pressable accessibilityRole="button" disabled={chat.busy}
                  onPress={() => Alert.alert('Delete for everyone?', m.body.slice(0, 80), [
                    { text: 'Cancel', style: 'cancel' },
                    { text: 'Delete', style: 'destructive', onPress: () => void chat.submit(m) },
                  ])}><Text style={[s.action, { color: c.danger }]}>Delete</Text></Pressable>}
              </View>
            </View>
          </View>
        )} />
      {!!(chat.error || (chat.problem && newest.length)) && <Text accessibilityRole="alert" style={s.meta}>{chat.error || chat.problem}</Text>}
      {chat.target && <View style={s.row}>
        <Text style={[s.quote, { flex: 1 }]} numberOfLines={1}>
          {chat.target.kind === 'edit' ? 'Editing' : 'Reply to ' + chat.target.message.author} · {chat.target.message.body}
        </Text>
        <Pressable accessibilityRole="button" disabled={chat.busy} onPress={chat.cancel}><Text style={s.action}>Cancel</Text></Pressable>
      </View>}
      <View style={s.composer}>
        <TextInput ref={input} multiline maxLength={2000} style={s.input} placeholder="Message #chat"
          placeholderTextColor={c.secondary} accessibilityLabel="Message" editable={!chat.busy}
          value={chat.draft} onChangeText={chat.setDraft} />
        <Pressable accessibilityRole="button" disabled={chat.busy || !chat.draft.trim()}
          style={[s.send, (chat.busy || !chat.draft.trim()) && { opacity: .45 }]}
          onPress={() => {
            if (chat.target?.kind !== 'edit') list.current?.scrollToOffset({ offset: 0 });
            void chat.submit();
          }}>
          <Text style={s.author}>{chat.target?.kind === 'edit' ? 'Save' : 'Send'}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  message: { flexDirection: 'row', gap: 12, paddingHorizontal: 16, paddingTop: 12 },
  author: { color: c.ink, fontSize: 16, fontWeight: '700' },
  avatar: { color: c.ink, backgroundColor: c.primary, width: 38, height: 38, lineHeight: 38, textAlign: 'center', borderRadius: 14 },
  body: { color: c.ink, fontSize: 16, lineHeight: 22, marginTop: 4 },
  meta: { color: c.secondary, fontSize: 12 },
  quote: { color: c.secondary, borderLeftWidth: 3, borderColor: c.primary, paddingLeft: 8, marginVertical: 5 },
  action: { color: c.link, paddingVertical: 12, paddingHorizontal: 6 },
  composer: { flexDirection: 'row', alignItems: 'center', gap: 8, margin: 10 },
  input: { flex: 1, color: c.ink, backgroundColor: c.surface, borderRadius: 18, fontSize: 16, padding: 12, minHeight: 48, maxHeight: 132 },
  send: { padding: 13, borderRadius: 16, backgroundColor: c.primary },
});
