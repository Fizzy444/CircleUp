import { Platform, StatusBar, View } from 'react-native';
import { LoginScreen } from './features/auth/login-screen';
import { mobileColors } from './features/mobile-styles';

export default function App() {
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: mobileColors.rail,
        paddingTop: Platform.OS === 'android' ? StatusBar.currentHeight : 0,
      }}
    >
      <StatusBar barStyle="light-content" backgroundColor={mobileColors.rail} translucent={false} />
      <LoginScreen />
    </View>
  );
}
