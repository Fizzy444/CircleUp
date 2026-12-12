import Feather from "@expo/vector-icons/Feather";
import { messageReactions } from "@circleup/shared/chat";
import { useCallback, useMemo } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  cancelAnimation,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";
import { SafeAreaView } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import { colors } from "./colors";
import { sheetEnter } from "./motion";
import { IconButton } from "./navigation";

const replyDistance = 52;

export function SwipeToReply({ children, enabled, message, onReply }) {
  const offset = useSharedValue(0);
  const start = useSharedValue(0);
  const reply = useCallback(() => onReply(message, true), [message, onReply]);
  const gesture = useMemo(
    () =>
      Gesture.Pan()
        .enabled(enabled)
        .maxPointers(1)
        .activeOffsetX(-12)
        .failOffsetX([-10000, 10])
        .failOffsetY([-12, 12])
        .onStart(() => {
          cancelAnimation(offset);
          start.set(offset.get());
        })
        .onUpdate(({ translationX }) => {
          const distance = Math.max(0, -(start.get() + translationX));
          offset.set(
            -Math.min(distance, 64) -
              Math.min(Math.max(0, distance - 64) * 0.2, 16),
          );
        })
        .onEnd(({ translationX, velocityX }, success) => {
          const reachedReply =
            offset.get() <= -replyDistance ||
            (translationX < -28 && velocityX < -650);
          offset.set(
            withSpring(0, {
              duration: 300,
              dampingRatio: 1,
              velocity: success ? Math.max(0, velocityX) : 0,
              reduceMotion: ReduceMotion.System,
            }),
          );
          if (success && reachedReply) scheduleOnRN(reply);
        }),
    [enabled, offset, reply, start],
  );

  const row = useAnimatedStyle(() => ({
    transform: [{ translateX: offset.get() }],
  }));
  const indicator = useAnimatedStyle(() => ({
    opacity: Math.min(
      1,
      Math.max(0, (-offset.get() - 12) / (replyDistance - 12)),
    ),
  }));

  return (
    <View>
      {enabled && (
        <Animated.View pointerEvents="none" style={[s.replyIcon, indicator]}>
          <Feather
            name="corner-up-left"
            color={colors.accentInk}
            size={18}
            accessible={false}
          />
        </Animated.View>
      )}
      <GestureDetector gesture={gesture}>
        <Animated.View style={row}>{children}</Animated.View>
      </GestureDetector>
    </View>
  );
}

export function MessageActions({
  message,
  actions,
  onClose,
  onDismiss,
  onAction,
  onReact,
}) {
  return (
    <Modal
      visible={Boolean(message)}
      transparent
      onRequestClose={onClose}
      onDismiss={onDismiss}
    >
      <SafeAreaView style={s.backdrop}>
        <Pressable
          style={StyleSheet.absoluteFill}
          accessible={false}
          importantForAccessibility="no"
          onPress={onClose}
        />
        {message && (
          <Animated.View
            entering={sheetEnter}
            style={s.sheet}
            accessibilityViewIsModal
          >
            <View style={s.preview}>
              <View style={s.previewText}>
                <Text accessibilityRole="header" numberOfLines={1} style={s.title}>{message.senderName}</Text>
                <Text style={s.excerpt} numberOfLines={2}>
                  {message.body || "Photo message"}
                </Text>
              </View>
              <IconButton
                name="x"
                label="Close message actions"
                onPress={onClose}
              />
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" style={s.options}>
              {onReact && (
                <View style={s.reactions} accessibilityRole="toolbar" accessibilityLabel="Reactions">
                  {messageReactions.map(({ emoji, label }) => {
                    const selected = message.reactions?.some((reaction) => reaction.emoji === emoji && reaction.mine);
                    return (
                      <Pressable key={emoji} accessibilityRole="button" accessibilityLabel={label}
                        accessibilityState={{ selected: Boolean(selected) }}
                        style={({ pressed }) => [s.reaction, selected && s.reactionSelected, pressed && s.pressed]}
                        onPress={() => onReact(emoji)}>
                        <Text style={s.emoji}>{emoji}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              )}
              {actions.map(({ key, label, icon, destructive }) => (
                <Pressable
                  key={key}
                  accessibilityRole="button"
                  style={({ pressed }) => [s.action, destructive && s.deleteAction, pressed && s.pressed]}
                  onPress={() => onAction(key)}
                >
                  <Feather
                    name={icon}
                    size={19}
                    color={destructive ? colors.dangerText : colors.body}
                    accessible={false}
                  />
                  <Text style={[s.label, destructive && s.danger]}>
                    {label}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          </Animated.View>
        )}
      </SafeAreaView>
    </Modal>
  );
}

const s = StyleSheet.create({
  replyIcon: {
    position: "absolute",
    right: 3,
    top: "50%",
    marginTop: -17,
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.accent,
  },
  backdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "#0009", paddingHorizontal: 12, paddingBottom: 8 },
  sheet: {
    width: "100%",
    maxWidth: 460,
    alignSelf: "center",
    maxHeight: "90%",
    padding: 8,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.divider,
    backgroundColor: colors.surface,
  },
  options: { flexGrow: 0 },
  preview: {
    flexDirection: "row",
    alignItems: "flex-start",
    backgroundColor: colors.dock,
    borderRadius: 12,
    paddingLeft: 12,
    paddingBottom: 8,
    marginBottom: 6,
  },
  previewText: { flex: 1, gap: 4, paddingTop: 6 },
  title: { color: colors.text, fontSize: 16, fontWeight: "700" },
  excerpt: { color: colors.mutedText, fontSize: 14 },
  reactions: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", paddingVertical: 4, marginBottom: 4, borderBottomWidth: 1, borderBottomColor: colors.divider },
  reaction: { flexGrow: 1, flexBasis: 44, minHeight: 44, borderWidth: 1, borderColor: "transparent", borderRadius: 12, alignItems: "center", justifyContent: "center" },
  reactionSelected: { borderColor: colors.link, backgroundColor: colors.selected },
  emoji: { fontSize: 23 },
  action: {
    minHeight: 48,
    paddingHorizontal: 12,
    gap: 12,
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 10,
  },
  deleteAction: { marginTop: 4 },
  pressed: { backgroundColor: colors.selected },
  label: { color: colors.text, fontSize: 16 },
  danger: { color: colors.dangerText },
});
