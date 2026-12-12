import { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import { colors } from "./colors";

const VIEWBOX_SIZE = 1024;

const OUTER_ARC = {
  cx: 490.74,
  cy: 512,
  radius: 242,
  strokeWidth: 64,
  x1: 672.14,
  y1: 672.14,
  x2: 672.14,
  y2: 351.86,
};

const INNER_ARC = {
  cx: 496.45,
  cy: 514.2,
  radius: 144,
  strokeWidth: 34,
  x1: 556.07,
  y1: 645.28,
  x2: 603.3,
  y2: 417.66,
};

const DOT = { cx: 611, cy: 611, r: 26 };

function arcMetrics(arc, scale) {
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

function ArcRing({ arc, scale, color, animatedStyle }) {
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
    position: "absolute",
    width: m.stroke,
    height: m.stroke,
    borderRadius: m.stroke / 2,
    backgroundColor: color,
  };

  return (
    <Animated.View
      style={[
        {
          position: "absolute",
          left: m.left,
          top: m.top,
          width: m.diameter,
          height: m.diameter,
        },
        animatedStyle,
      ]}
    >
      {[m.rot1, m.rot2].map((rotation, index) => (
        <View
          key={index}
          style={[
            StyleSheet.absoluteFill,
            { transform: [{ rotate: rotation }] },
          ]}
        >
          <View
            style={{
              position: "absolute",
              top: half,
              left: 0,
              width: m.diameter,
              height: half,
              overflow: "hidden",
            }}
          >
            <View
              style={[
                ringStyle,
                { position: "absolute", top: -half, left: 0 },
              ]}
            />
          </View>
        </View>
      ))}
      <View style={[capBase, { left: m.cap1Left, top: m.cap1Top }]} />
      <View style={[capBase, { left: m.cap2Left, top: m.cap2Top }]} />
    </Animated.View>
  );
}

/**
 * Counter-rotating CircleUp brand loading mark using the SVG's exact arc geometry.
 * @param {{ size?: number, color?: string, duration?: number }} [props]
 */
export default function LoadingMark({
  size = 160,
  color = colors.text,
  duration = 2400,
}) {
  const progress = useSharedValue(0);
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    if (reduceMotion) {
      cancelAnimation(progress);
      progress.set(0);
      return;
    }
    progress.set(0);
    progress.set(
      withRepeat(
        withTiming(1, {
          duration,
          easing: Easing.linear,
          reduceMotion: ReduceMotion.Never,
        }),
        -1,
        false,
      ),
    );
    return () => cancelAnimation(progress);
  }, [duration, progress, reduceMotion]);

  const outerStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${-360 * progress.get()}deg` }],
  }));
  const innerStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${360 * progress.get()}deg` }],
  }));

  const scale = size / VIEWBOX_SIZE;
  const dotSize = DOT.r * 2 * scale;

  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Loading CircleUp"
      style={{ width: size, height: size }}
    >
      <ArcRing
        arc={OUTER_ARC}
        scale={scale}
        color={color}
        animatedStyle={outerStyle}
      />
      <ArcRing
        arc={INNER_ARC}
        scale={scale}
        color={color}
        animatedStyle={innerStyle}
      />
      <View
        style={{
          position: "absolute",
          left: (DOT.cx - DOT.r) * scale,
          top: (DOT.cy - DOT.r) * scale,
          width: dotSize,
          height: dotSize,
          borderRadius: dotSize / 2,
          backgroundColor: color,
        }}
      />
    </View>
  );
}
