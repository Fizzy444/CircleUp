import { useState } from 'react';
import { Pressable, SafeAreaView, Text, View } from 'react-native';
import { SignupScreen } from './features/auth/signup-screen';
import { LoginScreen } from './features/auth/login-screen';

export default function App() {
  const [screen, setScreen] = useState<'login' | 'signup'>('login');
  return <SafeAreaView style={{ flex: 1, backgroundColor: '#f4f7f5' }}>
    <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 16, padding: 12 }}>
      <Pressable accessibilityRole="button" accessibilityState={{ selected: screen === 'login' }} onPress={() => setScreen('login')} style={{ padding: 12 }}>
        <Text style={{ color: '#17603e', fontWeight: screen === 'login' ? '700' : '400' }}>Sign in</Text>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityState={{ selected: screen === 'signup' }} onPress={() => setScreen('signup')} style={{ padding: 12 }}>
        <Text style={{ color: '#17603e', fontWeight: screen === 'signup' ? '700' : '400' }}>Create account</Text>
      </Pressable>
    </View>
    {screen === 'login' ? <LoginScreen /> : <SignupScreen />}
  </SafeAreaView>;
}
