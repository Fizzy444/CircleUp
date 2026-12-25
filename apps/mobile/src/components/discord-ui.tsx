import Feather from '@expo/vector-icons/Feather';
import { Image } from 'expo-image';
import {
  Animated,
  Dimensions,
  Easing,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { mobileColors } from '../features/mobile-styles';

const AVATAR_SWATCHES = [
  '#5865F2',
  '#23A55A',
  '#E67E22',
  '#EB459E',
  '#00A8FC',
  '#9B59B6',
  '#ED4245',
  '#1ABC9C',
];

export function initials(name?: string): string {
  const cleaned = (name ?? '').trim();
  if (!cleaned) return 'C';
  const words = cleaned.match(/[\p{L}\p{N}]+/gu);
  if (!words?.length) return cleaned.slice(0, 2).toUpperCase();
  return words
    .slice(0, 2)
    .map(w => Array.from(w)[0] ?? '')
    .join('')
    .toUpperCase();
}

export function avatarColorFor(name?: string): string {
  const s = (name ?? '').trim();
  let hash = 0;
  for (let i = 0; i < s.length; i += 1) {
    hash = (hash * 31 + s.charCodeAt(i)) | 0;
  }
  return AVATAR_SWATCHES[Math.abs(hash) % AVATAR_SWATCHES.length] ?? mobileColors.primary;
}

export function DiscordIconButton({
  name,
  label,
  onPress,
  disabled,
  color = mobileColors.body,
  size = 20,
  badgeCount,
  expanded,
  backgroundColor,
}: {
  name: keyof typeof Feather.glyphMap;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  color?: string;
  size?: number;
  badgeCount?: number;
  expanded?: boolean;
  backgroundColor?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled, expanded }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.iconButton,
        backgroundColor ? { backgroundColor } : undefined,
        disabled && styles.disabled,
        pressed && !disabled && styles.iconButtonPressed,
      ]}
    >
      <Feather name={name} size={size} color={color} accessible={false} />
      {badgeCount != null && badgeCount > 0 ? (
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{badgeCount > 99 ? '99+' : badgeCount}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

export function DiscordAvatar({
  name,
  size = 40,
  selected,
  online,
  color,
  imageUri,
  dotBorderColor = mobileColors.dock,
  squircle = false,
}: {
  name?: string;
  size?: number;
  selected?: boolean;
  online?: boolean;
  color?: string;
  imageUri?: string;
  dotBorderColor?: string;
  squircle?: boolean;
}) {
  const radius = selected || squircle ? Math.max(12, Math.round(size * 0.34)) : Math.round(size / 2);
  const bg = color || (selected ? mobileColors.primary : avatarColorFor(name));
  const dotSize = Math.max(10, Math.round(size * 0.3));
  return (
    <View
      accessible={false}
      style={[
        styles.avatar,
        { width: size, height: size, borderRadius: radius, backgroundColor: bg },
      ]}
    >
      {imageUri ? (
        <Image
          source={{ uri: imageUri }}
          style={{ width: size, height: size, borderRadius: radius }}
          contentFit="cover"
        />
      ) : (
        <Text
          style={{
            color: mobileColors.text,
            fontSize: size < 30 ? 10 : size >= 56 ? 22 : size >= 44 ? 15 : 13,
            fontWeight: '700',
            letterSpacing: 0.2,
          }}
        >
          {initials(name)}
        </Text>
      )}
      {online ? (
        <View
          style={[
            styles.onlineDot,
            {
              width: dotSize,
              height: dotSize,
              borderRadius: dotSize / 2,
              borderColor: dotBorderColor,
            },
          ]}
        />
      ) : null}
    </View>
  );
}

// CircleUp double-arc + dot brand mark matching D:\Project\CircleUp\apps\mobile\loading-mark.jsx
const VIEWBOX_SIZE = 1024;
const OUTER_ARC = { cx: 490.74, cy: 512, radius: 242, strokeWidth: 64, x1: 672.14, y1: 672.14, x2: 672.14, y2: 351.86 };
const INNER_ARC = { cx: 496.45, cy: 514.2, radius: 144, strokeWidth: 34, x1: 556.07, y1: 645.28, x2: 603.3, y2: 417.66 };
const DOT = { cx: 611, cy: 611, r: 26 };

function arcMetrics(arc: typeof OUTER_ARC, scale: number) {
  const cx = arc.cx * scale;
  const cy = arc.cy * scale;
  const radius = arc.radius * scale;
  const stroke = arc.strokeWidth * scale;
  const diameter = 2 * radius + stroke;
  const startRad = Math.atan2(arc.y1 - arc.cy, arc.x1 - arc.cx);
  let endRad = Math.atan2(arc.y2 - arc.cy, arc.x2 - arc.cx);
  if (endRad < startRad) endRad += 2 * Math.PI;
  const startDeg = (startRad * 180) / Math.PI;
  const endDeg = (endRad * 180) / Math.PI;
  return {
    left: cx - diameter / 2,
    top: cy - diameter / 2,
    diameter,
    stroke,
    cap1Left: diameter / 2 + radius * Math.cos(startRad) - stroke / 2,
    cap1Top: diameter / 2 + radius * Math.sin(startRad) - stroke / 2,
    cap2Left: diameter / 2 + radius * Math.cos(endRad) - stroke / 2,
    cap2Top: diameter / 2 + radius * Math.sin(endRad) - stroke / 2,
    rot1: `${startDeg}deg`,
    rot2: `${endDeg - 180}deg`,
  };
}

function ArcRing({
  arc,
  scale,
  color,
  rotate,
  dot,
}: {
  arc: typeof OUTER_ARC;
  scale: number;
  color: string;
  rotate?: Animated.AnimatedInterpolation<string>;
  dot?: { cx: number; cy: number; r: number };
}) {
  const m = arcMetrics(arc, scale);
  const half = m.diameter / 2;
  const ringStyle = {
    width: m.diameter,
    height: m.diameter,
    borderRadius: half,
    borderWidth: m.stroke,
    borderColor: color,
  };
  const capBase = {
    position: 'absolute' as const,
    width: m.stroke,
    height: m.stroke,
    borderRadius: m.stroke / 2,
    backgroundColor: color,
  };
  const dotSize = dot ? dot.r * 2 * scale : 0;
  return (
    <Animated.View
      style={[
        {
          position: 'absolute',
          left: m.left,
          top: m.top,
          width: m.diameter,
          height: m.diameter,
        },
        rotate ? { transform: [{ rotate }] } : undefined,
      ]}
    >
      {[m.rot1, m.rot2].map((rotation, index) => (
        <View key={index} style={[StyleSheet.absoluteFill, { transform: [{ rotate: rotation }] }]}>
          <View style={{ position: 'absolute', top: half, left: 0, width: m.diameter, height: half, overflow: 'hidden' }}>
            <View style={[ringStyle, { position: 'absolute', top: -half, left: 0 }]} />
          </View>
        </View>
      ))}
      <View style={[capBase, { left: m.cap1Left, top: m.cap1Top }]} />
      <View style={[capBase, { left: m.cap2Left, top: m.cap2Top }]} />
      {dot ? (
        <View
          style={{
            position: 'absolute',
            left: (dot.cx - dot.r) * scale - m.left,
            top: (dot.cy - dot.r) * scale - m.top,
            width: dotSize,
            height: dotSize,
            borderRadius: dotSize / 2,
            backgroundColor: color,
          }}
        />
      ) : null}
    </Animated.View>
  );
}

export function BrandMark({
  size = 40,
  color = '#FFFFFF',
  animated = false,
}: {
  size?: number;
  color?: string;
  animated?: boolean;
}) {
  const spin = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!animated) return;
    const loop = Animated.loop(
      Animated.timing(spin, {
        toValue: 1,
        duration: 2400,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [animated, spin]);

  const outerRotate = animated
    ? spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '-360deg'] })
    : undefined;
  const innerRotate = animated
    ? spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] })
    : undefined;

  const scale = size / VIEWBOX_SIZE;
  return (
    <View accessible={false} style={{ width: size, height: size }}>
      <ArcRing arc={OUTER_ARC} scale={scale} color={color} rotate={outerRotate} />
      <ArcRing arc={INNER_ARC} scale={scale} color={color} rotate={innerRotate} dot={DOT} />
    </View>
  );
}

const styles = StyleSheet.create({
  iconButton: {
    width: 42,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    position: 'relative',
  },
  iconButtonPressed: {
    backgroundColor: mobileColors.hover,
    opacity: 0.85,
    transform: [{ scale: 0.96 }],
  },
  disabled: { opacity: 0.45 },
  avatar: {
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  onlineDot: {
    borderWidth: 2,
    backgroundColor: mobileColors.live,
    position: 'absolute',
    bottom: -1,
    right: -1,
  },
  badge: {
    position: 'absolute',
    top: 3,
    right: 3,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    paddingHorizontal: 3,
    backgroundColor: mobileColors.dangerSolid,
    borderWidth: 1.5,
    borderColor: mobileColors.rail,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: '700',
  },
});

/**
 * Returns the bottom inset (px) needed to lift input boxes cleanly above the
 * on-screen keyboard on Android (including edge-to-edge / API 35+) with a
 * small cushion so the focused input is never partially hidden by the keyboard.
 */
export function useKeyboardOffset(cushion = 20): number {
  const [offset, setOffset] = useState(0);
  const restingWindowHeight = useRef(Dimensions.get('window').height);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const showSub = Keyboard.addListener('keyboardDidShow', event => {
      const screenH = Dimensions.get('screen').height;
      const winH = Dimensions.get('window').height;
      const kbHeight = Math.max(
        event.endCoordinates.height || 0,
        event.endCoordinates.screenY > 0 ? screenH - event.endCoordinates.screenY : 0,
      );
      const osResized = restingWindowHeight.current - winH > Math.max(100, kbHeight * 0.5);
      if (osResized) {
        // OS already resized the view; add just the cushion so the box sits clearly above the keyboard.
        setOffset(cushion);
      } else {
        // Edge-to-edge: OS did not resize the view. Lift by keyboard height + status bar + cushion.
        const statusBar = StatusBar.currentHeight ?? 0;
        setOffset(kbHeight + Math.min(statusBar, 24) + cushion);
      }
    });
    const hideSub = Keyboard.addListener('keyboardDidHide', () => {
      restingWindowHeight.current = Dimensions.get('window').height;
      setOffset(0);
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, [cushion]);

  return offset;
}

/**
 * Lifts content cleanly above the on-screen keyboard on both iOS and Android
 * (including Android 15+ edge-to-edge where windowSoftInputMode="adjustResize"
 * no longer shrinks the React Native root view automatically).
 */
export function KeyboardSafeContainer({
  children,
  backgroundColor = mobileColors.rail,
}: {
  children: ReactNode;
  backgroundColor?: string;
}) {
  const bottomPad = useKeyboardOffset(20);
  const onLayout = (_e: LayoutChangeEvent) => undefined;

  if (Platform.OS === 'ios') {
    return (
      <KeyboardAvoidingView
        style={{ flex: 1, backgroundColor }}
        behavior="padding"
        keyboardVerticalOffset={16}
      >
        {children}
      </KeyboardAvoidingView>
    );
  }

  return (
    <View
      onLayout={onLayout}
      style={{ flex: 1, backgroundColor, paddingBottom: bottomPad }}
    >
      {children}
    </View>
  );
}
