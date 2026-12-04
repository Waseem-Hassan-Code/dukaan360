import * as Haptics from 'expo-haptics';
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';

/**
 * Haptic and sound feedback. Settings push their values here so feedback can
 * be called from anywhere without hooks.
 */
let hapticsOn = true;
let beepOn = true;
let player: AudioPlayer | null = null;

export function configureFeedback(opts: { haptics: boolean; beep: boolean }) {
  hapticsOn = opts.haptics;
  beepOn = opts.beep;
}

export function tapFeedback() {
  if (!hapticsOn) return;
  Haptics.selectionAsync().catch(() => undefined);
}

export function successFeedback() {
  if (!hapticsOn) return;
  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
}

export function warningFeedback() {
  if (!hapticsOn) return;
  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => undefined);
}

export function errorFeedback() {
  if (!hapticsOn) return;
  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => undefined);
}

/** Classic POS scan beep plus a firm tap. */
export function scanFeedback() {
  if (hapticsOn) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
  if (!beepOn) return;
  try {
    if (!player) player = createAudioPlayer(require('../../assets/sounds/beep.wav'));
    const p = player;
    Promise.resolve(p.seekTo(0))
      .catch(() => undefined)
      .finally(() => p.play());
  } catch {
    // Sound is a nicety; never break a sale over it.
  }
}
