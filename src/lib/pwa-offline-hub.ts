/**
 * PWA + offline client shell: single seam for bootstrap and teardown.
 *
 * Layers:
 * - `installOfflineMutationListeners` / `queueOfflineMutation` (offline queue)
 * - `installServiceWorkerUpdateListener` / `ensurePushServiceWorkerReady` (SW + push)
 * - `pwa-notification-bridge` (OS banners, badge)
 */

import { readNotificationState } from '@/lib/notification-sync';
import { ensureFullNotificationPreferencesOnAuth, loadNotificationPreferences } from '@/lib/notification-preferences';
import {
  canRegisterServiceWorker,
  isBenignPushRegistrationError,
  requestNotificationPermission,
  syncAppBadge,
} from '@/lib/pwa-notification-bridge';
import {
  schedulePushSubscriptionMaintenance,
  warmPushRegistrationStack,
  wantsPushRegistration,
} from '@/lib/push-subscription-client';
import { installOfflineMutationListeners } from '@/lib/offline-mutation-client';
import {
  checkForServiceWorkerUpdate,
  ensurePushServiceWorkerReady,
  installServiceWorkerUpdateListener,
  unregisterOrphanedServiceWorkersInDev,
} from '@/lib/pwa-update';
import { scheduleIdleWork } from '@/lib/schedule-idle-work';

export type PwaClientShellCleanup = () => void;

/** Mount once from `PwaRegister` (or tests). Returns teardown for listeners and idle work. */
export function installPwaClientShell(locale: string): PwaClientShellCleanup {
  if (typeof navigator === 'undefined') {
    return () => {};
  }

  const removeOfflineListeners = installOfflineMutationListeners();
  let cancelIdle: (() => void) | null = null;
  let removeSwUpdateListener: (() => void) | null = null;
  let onNotificationClick: ((event: MessageEvent) => void) | null = null;
  let onResume: (() => void) | null = null;
  let onPrefsChanged: (() => void) | null = null;

  if (!canRegisterServiceWorker()) {
    void unregisterOrphanedServiceWorkersInDev();
  } else if ('serviceWorker' in navigator) {
    if (wantsPushRegistration(loadNotificationPreferences())) {
      warmPushRegistrationStack();
    }

    const syncBadgeFromStorage = () => {
      void readNotificationState().then(({ unreadCount }) => {
        void syncAppBadge(unreadCount);
      });
    };

    onNotificationClick = (event: MessageEvent) => {
      const data = event.data as { type?: string } | undefined;
      if (data?.type !== 'NOTIFICATION_CLICK') return;
      syncBadgeFromStorage();
    };

    onResume = () => {
      if (document.visibilityState !== 'visible') return;
      ensureFullNotificationPreferencesOnAuth();
      syncBadgeFromStorage();
      void checkForServiceWorkerUpdate();
      schedulePushSubscriptionMaintenance(locale, { immediate: true });
    };

    onPrefsChanged = () => {
      warmPushRegistrationStack();
      syncBadgeFromStorage();
      schedulePushSubscriptionMaintenance(locale, { immediate: true });
    };

    navigator.serviceWorker.addEventListener('message', onNotificationClick);
    document.addEventListener('visibilitychange', onResume);
    window.addEventListener('focus', onResume);
    window.addEventListener('pageshow', onResume);
    window.addEventListener('bb-pin-authenticated', onResume);
    window.addEventListener('bb-notification-prefs-changed', onPrefsChanged);

    removeSwUpdateListener = installServiceWorkerUpdateListener();

    cancelIdle = scheduleIdleWork(
      () => {
        void ensurePushServiceWorkerReady()
          .then(() => {
            syncBadgeFromStorage();
            const prefs = loadNotificationPreferences();
            if (wantsPushRegistration(prefs)) {
              void requestNotificationPermission();
              schedulePushSubscriptionMaintenance(locale, { immediate: true });
            }
          })
          .catch((registrationError) => {
            if (isBenignPushRegistrationError(registrationError)) {
              console.warn(
                'SW registration skipped:',
                registrationError instanceof Error ? registrationError.message : registrationError,
              );
              return;
            }
            console.error('SW registration failed:', registrationError);
          });
      },
      { timeout: 150 },
    );
  }

  return () => {
    cancelIdle?.();
    if (onNotificationClick) {
      navigator.serviceWorker.removeEventListener('message', onNotificationClick);
    }
    if (onResume) {
      document.removeEventListener('visibilitychange', onResume);
      window.removeEventListener('focus', onResume);
      window.removeEventListener('pageshow', onResume);
      window.removeEventListener('bb-pin-authenticated', onResume);
    }
    if (onPrefsChanged) {
      window.removeEventListener('bb-notification-prefs-changed', onPrefsChanged);
    }
    removeOfflineListeners();
    removeSwUpdateListener?.();
  };
}

export { installOfflineMutationListeners, queueOfflineMutation } from '@/lib/offline-mutation-client';
export { isClientOnline, FLUSH_OFFLINE_MUTATIONS_EVENT } from '@/lib/offline-mutation-client';
export {
  checkForServiceWorkerUpdate,
  installServiceWorkerUpdateListener,
} from '@/lib/pwa-update';