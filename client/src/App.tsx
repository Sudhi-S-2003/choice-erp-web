import { Navigate, Route, Routes } from 'react-router-dom';
import { RoleSwitcherBar } from './components/RoleSwitcherBar';
import { SignIn } from './components/SignIn';
import { DialogHost } from './components/DialogHost';
import { OfflineBanner, UpdatePrompt } from './components/Offline';
import { Toaster } from './components/ui';
import { deskRoutes, useScrollReset } from './desks/deskRoutes';
import { useLiveData } from './hooks/useApi';
import { useBook } from './store/book';
import { useSession } from './store/session';
import { useTallyWorker } from './hooks/useTallyWorker';

export default function App() {
  useLiveData();
  useScrollReset();
  // The page of the desk the persona bar last chose. Each layout checks permissions; this only says where to land.
  const home = useSession((s) => s.home);
  // A1: signed out → the company tiles. Each book remounts the screens, so nothing of one company lingers in another.
  const { company, mode } = useBook();
  useTallyWorker(!!company);
  if (!company)
    return (
      <>
        <SignIn />
        <Toaster />
      </>
    );
  return (
    <div className="min-h-screen">
      <RoleSwitcherBar />
      <OfflineBanner />
      {/* The desks and their layouts are shared with the real app (desks/deskRoutes.tsx) */}
      <Routes key={`${company}-${mode}`}>
        <Route path="/" element={<Navigate to={home} replace />} />
        {deskRoutes()}
        <Route path="*" element={<Navigate to={home} replace />} />
      </Routes>
      <Toaster />
      <DialogHost />
      <UpdatePrompt />
    </div>
  );
}
