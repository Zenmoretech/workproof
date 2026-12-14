import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { RecordDetail } from '@/components/shared/RecordDetail';
import type { ActivityEvent } from '@/features/activity/types';
import type { Branch } from '@/features/company/types';
import { MemberEditor } from '@/features/team/components/MemberEditor';
import { MemberStatusBadge } from '@/features/team/components/MemberStatusBadge';
import { RoleName } from '@/features/team/components/RoleName';
import type { Member, Role } from '@/features/team/types';
import { TimeOffPanel, type TimeOff } from '@/features/portal/components/CompanyPortalParts';
import { canOpenFullLog } from '@/lib/viewer';
import { requireSession } from '@/lib/require-session';
import { serverGet } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Team member' };

/** One team member (spec F2: /app/team/[userId]). */
export default async function TeamMemberPage({ params }: { params: Promise<{ userId: string }> }) {
  const me = await requireSession();
  const t = await getTranslations('team.detail');
  const { userId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(userId)) notFound();

  const [member, events, timeOff] = await Promise.all([
    serverGet<Member>(`/users/${userId}`),
    serverGet<ActivityEvent[]>(`/users/${userId}/activity?limit=15`),
    serverGet<TimeOff[]>(
      `/scheduling/time-off?userId=${userId}&from=${new Date().toISOString().slice(0, 10)}`,
    ),
  ]);
  if (!member) notFound();

  const perms = me.membership?.permissions ?? [];
  const canEdit = perms.includes('user.update');
  const [roles, branches] = canEdit
    ? await Promise.all([
        serverGet<Role[]>('/roles').then((r) => r ?? []),
        serverGet<Branch[]>('/branches?limit=100').then((b) => b ?? []),
      ])
    : [[], []];

  return (
    <RecordDetail
      kind="teamMember"
      id={member.id}
      title={member.name}
      labels={{ owner: t('role'), nextAction: t('branch') }}
      status={<MemberStatusBadge status={member.status} />}
      owner={<RoleName role={member.role} />}
      nextAction={member.branch?.name ?? t('allBranches')}
      events={events ?? []}
      fullLogHref={
        canOpenFullLog(me)
          ? `/app/settings/activity?entityType=user&entityId=${member.id}`
          : undefined
      }
    >
      <div className="space-y-4">
        <dl className="grid gap-3 rounded-xl border bg-card shadow-card p-4 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-muted-foreground">{t('email')}</dt>
            <dd>{member.email}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">{t('jobTitle')}</dt>
            <dd>{member.jobTitle ?? '—'}</dd>
          </div>
          {member.statusReason && (
            <div className="sm:col-span-2">
              <dt className="text-muted-foreground">{t('statusReason')}</dt>
              <dd>{member.statusReason}</dd>
            </div>
          )}
        </dl>
        {timeOff && <TimeOffPanel userId={member.id} entries={timeOff} canEdit={canEdit} />}
        {canEdit && (
          <MemberEditor
            member={member}
            roles={roles}
            branches={branches}
            canAssignRole={perms.includes('role.assign')}
            isSelf={member.id === me.user.id}
          />
        )}
      </div>
    </RecordDetail>
  );
}
