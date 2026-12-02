import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { useCallback, useState } from 'react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { NotificationType } from '../types/crm';

export function usePushNotifications(userUid: string | null) {
  const [permission, setPermission] = useState<NotificationPermission>(
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'default'
  );

  const requestPermission = useCallback(async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'denied' as NotificationPermission;
    const result = await Notification.requestPermission();
    setPermission(result);
    return result;
  }, []);

  const dispatchNotification = useCallback(
    async (params: {
      title: string;
      message: string;
      type: NotificationType;
      entityId: string;
    }) => {
      if (!userUid) return;
      const notifId = `notif_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      try {
        await setDoc(doc(db, 'notifications', notifId), {
          id: notifId,
          recipientUid: userUid,
          title: params.title.slice(0, 140),
          message: params.message.slice(0, 400),
          type: params.type,
          entityId: params.entityId || 'all',
          read: false,
          ownerId: userUid,
          createdAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `notifications/${notifId}`);
      }

      if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
        try {
          new Notification(params.title, {
            body: params.message,
            icon: '/pwa-192x192.png',
          });
        } catch {
          // Ignore environments where ServiceWorker notifications are required
        }
      }
    },
    [userUid]
  );

  const markAsRead = useCallback(async (notifId: string) => {
    try {
      await updateDoc(doc(db, 'notifications', notifId), { read: true });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `notifications/${notifId}`);
    }
  }, []);

  return {
    permission,
    requestPermission,
    dispatchNotification,
    markAsRead,
  };
}
