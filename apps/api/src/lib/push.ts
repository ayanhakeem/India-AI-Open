import webpush from 'web-push';
import type { DataStore } from './store.js';
import { logger } from './logger.js';

export class PushService {
  private readonly enabled: boolean;

  constructor(
    private readonly store: DataStore,
    vapidPublicKey: string,
    vapidPrivateKey: string,
    vapidSubject: string
  ) {
    this.enabled = Boolean(vapidPublicKey.trim() && vapidPrivateKey.trim());
    if (this.enabled) {
      webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);
    }
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  async sendWicketAlert(payload: { matchId: string; title: string; body: string }): Promise<void> {
    if (!this.enabled) return;
    const subs = await this.store.listPushSubscriptions();
    if (subs.length === 0) return;

    const json = JSON.stringify({
      title: payload.title,
      body: payload.body,
      url: `/match/${payload.matchId}`,
    });

    await Promise.allSettled(
      subs.map(async (sub) => {
        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: { p256dh: sub.p256dh, auth: sub.auth },
            },
            json
          );
        } catch (err) {
          const statusCode = (err as { statusCode?: number })?.statusCode;
          if (statusCode === 404 || statusCode === 410) {
            await this.store.deletePushSubscription(sub.endpoint);
          } else {
            logger.warn('Web push send failed', {
              statusCode,
              err: err instanceof Error ? err.message : String(err),
            });
          }
        }
      })
    );
  }
}
