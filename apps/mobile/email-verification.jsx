import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useResendCountdown } from "../../packages/shared/email-verification";
import { colors } from "./colors";

export function MobileEmailVerification({
  api,
  pending,
  setPending,
  busy,
  run,
  done,
}) {
  const [code, setCode] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [changing, setChanging] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const seconds = useResendCountdown(pending.resendAvailableAt);

  function task(action) {
    run(async () => {
      setNotice("");
      setError("");
      try {
        await action();
      } catch (e) {
        if (e.retryAt)
          setPending((current) => ({
            ...current,
            resendAvailableAt: e.retryAt,
          }));
        setError(e.message);
      }
    });
  }

  function button(label, onPress, { primary = false, disabled = busy } = {}) {
    return (
      <Pressable
        accessibilityRole="button"
        disabled={disabled}
        accessibilityState={{ disabled }}
        style={[s.button, primary && s.primary, disabled && s.disabled]}
        onPress={onPress}
      >
        <Text style={primary ? s.primaryText : s.link}>{label}</Text>
      </Pressable>
    );
  }

  function verify() {
    if (code.length !== 6) return setError("Enter all six digits.");
    task(async () => {
      await api.emailVerification("verify-otp", pending, { otp: code });
      setNotice("Email verified.");
      await done();
    });
  }

  return (
    <View style={s.content}>
      <Text accessibilityRole="header" style={s.title}>
        Verify your email
      </Text>
      <Text style={s.text}>
        Enter the six-digit code for {pending.maskedEmail}.
      </Text>
      {pending.deliveryFailed && !notice && (
        <Text accessibilityLiveRegion="polite" style={s.text}>
          Email delivery failed. Request another code below.
        </Text>
      )}
      {Boolean(notice) && (
        <Text accessibilityLiveRegion="polite" style={s.text}>
          {notice}
        </Text>
      )}
      {Boolean(error) && (
        <Text
          accessibilityRole="alert"
          accessibilityLiveRegion="assertive"
          style={s.error}
        >
          {error}
        </Text>
      )}
      {changing ? (
        <>
          <Text style={s.text}>New email</Text>
          <TextInput
            autoFocus
            accessibilityLabel="New email"
            autoComplete="email"
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            value={newEmail}
            onChangeText={setNewEmail}
            style={s.input}
          />
          {button(
            busy ? "Sending…" : "Change email and send code",
            () =>
              task(async () => {
                const next = await api.emailVerification(
                  "change-email",
                  pending,
                  { newEmail },
                );
                setPending(next);
                setChanging(false);
                setCode("");
                setNewEmail("");
                if (!next.deliveryFailed)
                  setNotice("A code was sent to the new address.");
              }),
            { primary: true },
          )}
          {button("Cancel", () => {
            setChanging(false);
            setError("");
          })}
        </>
      ) : (
        <>
          <Text style={s.text}>Verification code</Text>
          <TextInput
            autoFocus
            accessibilityLabel="Verification code"
            autoComplete="one-time-code"
            keyboardType="number-pad"
            returnKeyType="done"
            value={code}
            onChangeText={(value) => {
              setCode(value.replace(/\D/g, "").slice(0, 6));
              setError("");
            }}
            onSubmitEditing={verify}
            style={[s.input, s.code]}
          />
          {button(busy ? "Please wait…" : "Verify email", verify, {
            primary: true,
          })}
          {button(
            seconds ? `Resend in ${seconds}s` : "Resend code",
            () =>
              task(async () => {
                const result = await api.emailVerification(
                  "resend-otp",
                  pending,
                );
                setPending({ ...pending, ...result, deliveryFailed: false });
                setCode("");
                setNotice("A new code was sent.");
              }),
            { disabled: busy || seconds > 0 },
          )}
          {button("Change email", () => {
            setChanging(true);
            setError("");
            setNotice("");
          })}
        </>
      )}
      {button("Back to sign in", () => setPending(null))}
    </View>
  );
}

const s = StyleSheet.create({
  content: { gap: 8 },
  title: { color: colors.text, fontSize: 24, fontWeight: "700" },
  text: { color: colors.body, fontSize: 15 },
  error: { color: colors.dangerText, fontSize: 15 },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: colors.inputBorder,
    borderRadius: 10,
    paddingHorizontal: 12,
    color: colors.text,
    fontSize: 16,
    backgroundColor: colors.input,
  },
  code: {
    textAlign: "center",
    fontSize: 26,
    letterSpacing: 8,
    fontVariant: ["tabular-nums"],
  },
  button: {
    minHeight: 44,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 8,
    borderRadius: 10,
  },
  primary: { backgroundColor: colors.accent },
  primaryText: {
    color: colors.accentInk,
    fontSize: 16,
    fontWeight: "600",
    textAlign: "center",
  },
  link: { color: colors.link, fontSize: 15, textAlign: "center" },
  disabled: { opacity: 0.6 },
});
