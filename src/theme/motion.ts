import { Easing, FadeIn, FadeInDown, FadeInUp, FadeOut, LinearTransition, ZoomIn } from 'react-native-reanimated';

/**
 * Motion tokens follow the Material Design 3 motion spec (durations and
 * easing curves), which matches Apple HIG guidance: short (100–200 ms) for
 * small state changes, medium (250–400 ms) for elements entering or moving,
 * spring physics for direct manipulation. Reanimated honours the system
 * "Reduce motion" setting by default (ReduceMotion.System).
 */
export const DURATION = {
  short1: 50,
  short2: 100,
  short3: 150,
  short4: 200,
  medium1: 250,
  medium2: 300,
  medium3: 350,
  medium4: 400,
  long1: 450,
  long2: 500,
  extraLong1: 700,
} as const;

export const EASING = {
  standard: Easing.bezier(0.2, 0, 0, 1),
  standardDecelerate: Easing.bezier(0, 0, 0, 1),
  standardAccelerate: Easing.bezier(0.3, 0, 1, 1),
  emphasizedDecelerate: Easing.bezier(0.05, 0.7, 0.1, 1),
  emphasizedAccelerate: Easing.bezier(0.3, 0, 0.8, 0.15),
} as const;

/** Spring presets (critically damped-ish, no long wobble). */
export const SPRING = {
  /** Press feedback on buttons and tiles. */
  press: { damping: 16, stiffness: 340, mass: 0.6 },
  /** Thumbs, indicators, sheets. */
  snappy: { damping: 22, stiffness: 260, mass: 0.9 },
  /** Playful pop for success moments (badges, cart count). */
  pop: { damping: 10, stiffness: 220, mass: 0.7 },
} as const;

/** Stagger between list items; capped so long lists never feel slow. */
export const STAGGER = 35;
const MAX_STAGGERED = 10;

/** Entering animation for the i-th item in a list or grid. */
export function enterItem(i = 0) {
  return FadeInDown.duration(DURATION.medium2)
    .delay(Math.min(i, MAX_STAGGERED) * STAGGER)
    .easing(Easing.out(Easing.cubic));
}

export function enterUp(delay = 0) {
  return FadeInUp.duration(DURATION.medium3).delay(delay).easing(Easing.out(Easing.cubic));
}

export function fadeIn(delay = 0) {
  return FadeIn.duration(DURATION.medium1).delay(delay);
}

export function fadeOut() {
  return FadeOut.duration(DURATION.short3);
}

export function popIn(delay = 0) {
  return ZoomIn.springify().damping(SPRING.pop.damping).stiffness(SPRING.pop.stiffness).delay(delay);
}

/** Smooth re-layout when items are added, removed or reordered. */
export const layoutTransition = LinearTransition.duration(DURATION.medium1).easing(Easing.out(Easing.cubic));
