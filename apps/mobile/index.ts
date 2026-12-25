import { registerRootComponent } from 'expo';
import { registerGlobals } from '@livekit/react-native';
import App from './src/App';

// Register WebRTC globals safely so Expo Go / JS-only checks never crash at import time.
try {
  registerGlobals();
} catch {
  // Native WebRTC module requires a dev client or release build.
}

registerRootComponent(App);
