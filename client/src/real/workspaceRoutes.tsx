// Every route after sign-in, as one tree. The desktop pages are all children of one DesktopFrame route, which is what keeps the menu
// in place while they change: a page put beside it, or a frame of its own around a desk, would draw the menu again (the test holds it).
import { Navigate, Route } from 'react-router-dom';
import { deskRoutes, phoneDeskRoutes } from '../desks/deskRoutes';
import { DesktopFrame } from '../layouts/DesktopFrame';
import { mainRoutes } from './mainRoutes';

export function workspaceRoutes() {
  return (
    <>
      <Route element={<DesktopFrame />}>
        {mainRoutes()}
        {deskRoutes()}
      </Route>
      {phoneDeskRoutes()}
      <Route path="*" element={<Navigate to="/" replace />} />
    </>
  );
}
