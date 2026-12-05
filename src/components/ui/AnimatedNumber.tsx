import { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'react-native-reanimated';
import { emphasizedDecelerate } from '@/lib/bezier';
import { DURATION } from '@/theme';
import { Text, type TextProps } from './Text';

/**
 * Counts from the previous value to the new one with the Material
 * "emphasized decelerate" curve. Jumps straight to the value when the
 * system asks for reduced motion.
 */
export function AnimatedNumber({
  value,
  format,
  duration = DURATION.extraLong1,
  ...text
}: Omit<TextProps, 'children'> & { value: number; format: (v: number) => string; duration?: number }) {
  const reduced = useReducedMotion();
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  const raf = useRef<number | null>(null);

  useEffect(() => {
    if (reduced || from.current === value) {
      from.current = value;
      setShown(value);
      return;
    }
    const start = Date.now();
    const a = from.current;
    const tick = () => {
      const k = Math.min(1, (Date.now() - start) / duration);
      const v = a + (value - a) * emphasizedDecelerate(k);
      setShown(k >= 1 ? value : v);
      if (k < 1) raf.current = requestAnimationFrame(tick);
      else from.current = value;
    };
    raf.current = requestAnimationFrame(tick);
    return () => {
      if (raf.current != null) cancelAnimationFrame(raf.current);
      from.current = value;
    };
  }, [value, reduced, duration]);

  return (
    <Text {...text} accessibilityLabel={format(value)}>
      {format(Math.round(shown))}
    </Text>
  );
}
