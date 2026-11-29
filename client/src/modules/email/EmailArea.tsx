// Supervisor > E-mail (/admin/email): opens the area's first page the person may read (templates, layouts, the
// outbox, the settings), each by the permission of the route that fills it; nothing at all says so plainly.
import { Navigate } from 'react-router-dom';
import { PageHeader } from '../../components/ui';
import { NoAccess, useEmailAreaTabs } from './shared';

export default function EmailArea() {
  const tabs = useEmailAreaTabs();
  if (tabs.length) return <Navigate to={tabs[0].to} replace />;
  return (
    <div className="space-y-4">
      <PageHeader eyebrow="Supervisor" title="E-mail" />
      <NoAccess what="the e-mail templates, the outbox or the e-mail settings" />
    </div>
  );
}
