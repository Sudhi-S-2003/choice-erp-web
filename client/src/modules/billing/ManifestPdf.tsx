// Web 0.1.0 (26 Nov 2026): the trip manifest as a PDF file from logistics (GET /logistics/trips/:id/manifest/pdf,
// dispatch:manifest_assign or trip:driver_run_view), beside the screen's own printed manifest: a file to send to the driver
// or keep, with the stops in order, the cash to collect and the signature lines. The service's trip bundle PDF
// (/bundle/pdf) is not offered: its invoice pages are a simplified summary marked "original for recipient", not the
// statutory documents, which the Documents dialog already gives from compliance (tax invoice, e-Invoice, e-Way Bill).
import { Download } from 'lucide-react';
import { useState } from 'react';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { Button } from '../../components/ui';
import { useActor } from '../../hooks/useActor';
import { saveFile } from '../../lib/csv';
import { toast } from '../../store/toast';

const loadLogistics = () => import('../../api/logistics');

export function ManifestPdfButton({ tripId, tripNumber }: { tripId: string; tripNumber: string }) {
  const actor = useActor();
  const [busy, setBusy] = useState(false);
  if (!actor.can(DESK_ACCESS.tripManifestPdf)) return null;
  const save = async () => {
    setBusy(true);
    try {
      const { blob, fileName } = await (await loadLogistics()).downloadTripManifestPdf(tripId);
      const name = fileName ?? `MANIFEST-${tripNumber}.pdf`;
      saveFile(name, blob);
      toast.success(`${name} downloaded.`);
    } catch (e) {
      toast.error(e as Error);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button variant="secondary" offline="pause" busy={busy} busyLabel="Downloading…" onClick={() => void save()}>
      <Download className="h-4 w-4" /> Manifest PDF
    </Button>
  );
}
