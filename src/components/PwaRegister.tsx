'use client';

import { useEffect } from 'react';
import { useParams } from 'next/navigation';
import { installPwaClientShell } from '@/lib/pwa-offline-hub';

export default function PwaRegister() {
  const params = useParams();
  const locale = (params?.locale as string) || 'th';

  useEffect(() => installPwaClientShell(locale), [locale]);

  return null;
}