'use client';

import { useEffect } from 'react';
import { supabase } from '@/lib/supabase';
import { toast } from 'sonner';
import { useRouter, usePathname } from 'next/navigation';

// Notification label by type
function getNotifLabel(type: string, fromName: string): { title: string; body: string } {
  switch (type) {
    case 'like':
      return { title: 'Sharable', body: `${fromName} liked your post` };
    case 'comment':
      return { title: 'Sharable', body: `${fromName} commented on your post` };
    case 'follow':
      return { title: 'Sharable', body: `${fromName} started following you` };
    case 'repost':
      return { title: 'Sharable', body: `${fromName} reposted your post` };
    case 'mention':
      return { title: 'Sharable', body: `${fromName} mentioned you` };
    default:
      return { title: 'Sharable', body: `${fromName} interacted with you` };
  }
}

// Register service worker and subscribe to Web Push
async function registerPushSubscription() {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator) || !('PushManager' in window)) {
    return;
  }

  try {
    // Register (or get existing) service worker
    const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });

    // Ask for permission only if not already granted/denied
    if (Notification.permission === 'default') {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') return;
    }
    if (Notification.permission !== 'granted') return;

    const vapidPublicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    if (!vapidPublicKey) return; // VAPID not configured — skip

    // Convert VAPID public key to Uint8Array
    const urlBase64ToUint8Array = (base64String: string) => {
      const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
      const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
      const rawData = window.atob(base64);
      return new Uint8Array([...rawData].map((c) => c.charCodeAt(0)));
    };

    const applicationServerKey = urlBase64ToUint8Array(vapidPublicKey);

    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey,
      });
    }

    // Save subscription to backend
    await fetch('/api/push-subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subscription }),
      credentials: 'include',
    });
  } catch (err) {
    // Push setup is best-effort — don't block app
    console.warn('Push subscription setup failed:', err);
  }
}

export default function RealtimeNotifications() {
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    let cleanup: (() => void) | undefined;

    const setup = async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.user) return;
      const user_id = session.user.id;

      // Register service worker + request push permission
      registerPushSubscription();

      // ── Realtime: notifications table ───────────────────────────────
      const notificationsChannel = supabase
        .channel(`global-notifications:${user_id}`)
        .on('postgres_changes', {
          event: 'INSERT',
          schema: 'public',
          table: 'notifications',
          filter: `user_id=eq.${user_id}`,
        }, async (payload) => {
          const notification = payload.new as any;

          // Fetch sender name for toast label
          let fromName = 'Someone';
          if (notification.from_user_id) {
            const { data: profile } = await supabase
              .from('profiles')
              .select('full_name')
              .eq('id', notification.from_user_id)
              .maybeSingle();
            if (profile?.full_name) fromName = profile.full_name;
          }

          const { body } = getNotifLabel(notification.type, fromName);

          // Determine deep-link URL for this notification
          let targetUrl = '/alerts';
          if (notification.type === 'follow') {
            // Will be handled on alerts page click
            targetUrl = '/alerts';
          } else if (notification.post_id) {
            targetUrl = `/post/${notification.post_id}`;
          }

          // Send push notification via server route (best-effort)
          fetch('/api/push-notify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({
              user_id,
              title: 'Sharable',
              body,
              url: targetUrl,
            }),
          }).catch(() => {});

          // In-app toast — only when not already on alerts page
          if (pathname !== '/alerts') {
            toast(body, {
              action: {
                label: 'View',
                onClick: () => router.push('/alerts'),
              },
            });
          }
        })
        .subscribe();

      cleanup = () => {
        supabase.removeChannel(notificationsChannel);
      };
    };

    setup();

    return () => {
      if (cleanup) cleanup();
    };
  }, [pathname, router]);

  return null;
}
