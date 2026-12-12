import { useLayoutEffect, useMemo, useRef } from "react";
import { Gesture } from "react-native-gesture-handler";
import {
  cancelAnimation,
  Easing,
  FadeInDown,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN, scheduleOnUI } from "react-native-worklets";

const easeOut = Easing.bezier(0.23, 1, 0.32, 1);

export const sheetEnter = FadeInDown.duration(220)
  .easing(easeOut)
  .withInitialValues({ opacity: 0, transform: [{ translateY: 16 }] })
  .reduceMotion(ReduceMotion.System);

export function useSectionTransition(section) {
  const previousSection = useRef(section);
  const progress = useSharedValue(1);
  const reduceMotion = useReducedMotion();

  useLayoutEffect(() => {
    if (previousSection.current === section) return;
    previousSection.current = section;
    if (!section || reduceMotion) {
      progress.set(1);
      return;
    }

    progress.set(0);
    progress.set(withTiming(1, { duration: 200, easing: easeOut }));
  }, [section, progress, reduceMotion]);

  return useAnimatedStyle(() => {
    const remaining = 1 - progress.get();
    return {
      opacity: 1 - 0.28 * remaining,
      transform: [{ translateY: 6 * remaining }],
    };
  });
}

export function useConversationSlide({ active, menuOpen, width, openMenu }) {
  const initialTarget = active && !menuOpen ? 0 : 1;
  const progress = useSharedValue(initialTarget);
  const destination = useSharedValue(initialTarget);
  const lastTarget = useRef(initialTarget);
  const dragStart = useSharedValue(0);
  const dragging = useSharedValue(false);

  useLayoutEffect(() => {
    const next = active && !menuOpen ? 0 : 1;
    if (lastTarget.current === next) return;
    lastTarget.current = next;
    scheduleOnUI(() => {
      "worklet";
      if (destination.get() !== next) {
        destination.set(next);
        progress.set(
          active
            ? withTiming(next, {
                duration: 240,
                easing: easeOut,
                reduceMotion: ReduceMotion.System,
              })
            : next,
        );
      }
    });
  }, [active, menuOpen, destination, progress]);

  const slide = useAnimatedStyle(() => ({
    transform: [{ translateX: active ? progress.get() * width : 0 }],
  }));
  const gesture = useMemo(
    () =>
      Gesture.Pan()
        .enabled(active && !menuOpen)
        .maxPointers(1)
        .hitSlop({ left: 0, width: 44 })
        .activeOffsetX(14)
        .failOffsetX([-10, 10000])
        .failOffsetY([-14, 14])
        .onStart(() => {
          cancelAnimation(progress);
          dragStart.set(progress.get());
          dragging.set(true);
        })
        .onUpdate(({ translationX }) => {
          progress.set(
            Math.max(0, Math.min(1, dragStart.get() + translationX / width)),
          );
        })
        .onEnd(({ translationX, velocityX }, success) => {
          if (!success) return;
          const open =
            progress.get() > 0.33 || (translationX > 32 && velocityX > 650);
          const target = open ? 1 : 0;
          destination.set(target);
          progress.set(
            withSpring(target, {
              duration: 300,
              dampingRatio: 1,
              velocity: velocityX / width,
              reduceMotion: ReduceMotion.System,
            }),
          );
          if (open) scheduleOnRN(openMenu);
        })
        .onFinalize((_event, success) => {
          if (!success && dragging.get()) {
            progress.set(
              withTiming(destination.get(), {
                duration: 180,
                easing: easeOut,
                reduceMotion: ReduceMotion.System,
              }),
            );
          }
          dragging.set(false);
        }),
    [
      active,
      menuOpen,
      width,
      openMenu,
      progress,
      destination,
      dragStart,
      dragging,
    ],
  );

  return { slide, gesture };
}
