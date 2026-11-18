'use client';
import { useSession } from '@/components/app/session-provider';
import { useApplyAccess, refreshApplyAccess } from '@/lib/one-click-apply';
import { ApplyAuthorizationPanel } from './apply-authorization';

/** Profile setup: one-click apply standing permissions, shown only to accounts the beta is enabled for. */
export function ProfileApplyAuthorization() {
  const { userId } = useSession();
  const access = useApplyAccess();
  if (!userId || !access?.allowed) return null;
  return <div className="mx-auto mt-6 max-w-4xl"><ApplyAuthorizationPanel userId={userId} aiAvailable={access.aiAnswersAvailable === true} onSaved={() => refreshApplyAccess()} /></div>;
}
