import fs from 'fs';
import path from 'path';
import { describe, expect, test } from 'vitest';

const ROOT = path.resolve(__dirname, '..', '..');
const SW = path.join(ROOT, 'public/sw.js');

describe('mobile home-screen badge (sw.js)', () => {
  const sw = fs.readFileSync(SW, 'utf8');

  test('loads shared badge helper and awaits setAppBadge inside push waitUntil', () => {
    expect(sw).toContain("importScripts('/pwa-badge.js')");
    expect(sw).toContain('event.waitUntil');
    expect(sw).toContain('await applyHomeScreenBadge(unreadCount)');
    expect(sw).toContain('showPushNotification');
  });

  test('SET_BADGE message uses waitUntil for iOS service worker lifecycle', () => {
    expect(sw).toMatch(/addEventListener\('message'[\s\S]*event\.waitUntil\(applyHomeScreenBadge/);
  });

  test('each notification uses unique tag for Android launcher badge stacking', () => {
    expect(sw).toContain('buildIosSafeNotificationOptions');
    expect(sw).not.toMatch(/tag:\s*'bb-inventory'[^,]*,\s*\/\/ always same/);
  });

  test('persists unread count in IDB before showing notification', () => {
    expect(sw).toContain('prependNotification');
    expect(sw).toMatch(/resolveUnreadCount[\s\S]*prependNotification/);
  });

  test('inventory push shows OS banner from SW only when no visible client', () => {
    expect(sw).toContain('hasVisibleWindowClient');
    expect(sw).toContain('if (!appVisible)');
    expect(sw).toContain('systemNotificationShown = true');
    expect(sw).toContain('showPushNotification');
  });

  test('scheduled digest pushes always show OS banners even when a client is visible', () => {
    expect(sw).toContain('function shouldAlwaysShowOsBanner');
    expect(sw).toContain("payload.kind === 'daily_report'");
    expect(sw).toContain("payload.kind === 'proactive_insight'");
    expect(sw).toMatch(/if \(!appVisible \|\| shouldAlwaysShowOsBanner\(payload\)\)/);
  });

  test('scheduled digest pushes reuse stable notification tags to replace duplicates', () => {
    expect(sw).toContain('function resolvePushNotificationTag');
    expect(sw).toMatch(
      /resolvePushNotificationTag\(payload[\s\S]*payload\.kind === 'daily_report'/,
    );
  });

  test('bean order pushes reuse a stable tag so slip upload does not stack two banners', () => {
    expect(sw).toContain('function isBeanOrderPushPayload');
    expect(sw).toContain("payload.kind === 'bean_order_payment_confirmed'");
    expect(sw).toMatch(
      /if \([\s\S]*isBeanOrderPushPayload\(payload\)[\s\S]*\) \{\s*return baseTag;/,
    );
  });

  test('SW treats a visible PWA window as open even when it is not focused', () => {
    expect(sw).toMatch(
      /hasVisibleWindowClient[\s\S]*visibilityState === 'visible'/,
    );
    expect(sw).not.toMatch(
      /visibilityState === 'visible' && client\.focused/,
    );
  });

  test('warms notification icon assets into cache before showNotification', () => {
    expect(sw).toContain('function ensureNotificationAssetCached');
    expect(sw).toContain('function warmNotificationAssets');
    expect(sw).toMatch(/async function buildNotificationOptions/);
    expect(sw).toMatch(/ensureNotificationAssetCached\(iconPath\)/);
    expect(sw).toMatch(/ensureNotificationAssetCached\(badgePath\)/);
    expect(sw).toMatch(/activate[\s\S]*warmNotificationAssets/);
  });

  test('Android showNotification retry keeps icon and badge (no bell fallback)', () => {
    expect(sw).toContain('function buildAndroidRetryNotificationOptions');
    expect(sw).toMatch(
      /buildAndroidRetryNotificationOptions\(options\)[\s\S]*showNotification\(title, retry\)/,
    );
    expect(sw).not.toMatch(
      /!isIosPushClient\(\)[\s\S]*buildIosSafeNotificationOptions\(options\)/,
    );
  });
});
