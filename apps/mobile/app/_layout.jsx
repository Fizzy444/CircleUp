import { colors } from "../colors";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";
export default function Layout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <KeyboardProvider>
        <StatusBar style="light" backgroundColor={colors.rail} />
        <Stack
          screenOptions={{
            title: "CircleUp",
            headerTintColor: colors.text,
            headerStyle: { backgroundColor: colors.surface },
            contentStyle: { backgroundColor: colors.conversation },
          }}
        />
      </KeyboardProvider>
    </GestureHandlerRootView>
  );
}
