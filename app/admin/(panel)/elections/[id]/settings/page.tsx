import { redirect } from 'next/navigation';
import { isSuper, requireElectionPage } from '@/lib/authz';
import { getDatabaseNow } from '@/lib/db/server-time';
import { SettingsSection } from '../_sections/SettingsSection';

export const metadata = { title: 'Settings' };

export default async function SettingsTab({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { user, election } = await requireElectionPage(id, 'election.update');
  if (election.status === 'draft') {
    redirect(`/admin/elections/${id}?step=1`);
  }
  const serverNow = await getDatabaseNow();
  return <SettingsSection election={election} superAdmin={isSuper(user)} serverNow={serverNow} />;
}
