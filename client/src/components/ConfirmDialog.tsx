// The confirmation dialog behind `confirm()` (store/confirm.ts). Tally's keys: Y or Ctrl+A say yes, N or Esc say no; Enter
// presses the focused button, which for a destructive action starts on Cancel.
import { useConfirm } from '../store/confirm';
import { Dialog } from './Dialog';
import { Button } from './ui';

export function ConfirmDialog() {
  const request = useConfirm((s) => s.request);
  const settle = useConfirm((s) => s.settle);
  if (!request) return null;
  const danger = request.tone === 'danger';
  const touch = 'min-h-[48px] sm:min-h-0';

  return (
    <Dialog
      key={request.id}
      open
      size="sm"
      role={danger ? 'alertdialog' : 'dialog'}
      title={request.title}
      subtitle={request.message}
      onClose={() => settle(false)}
      onKeyDown={(e) => {
        if (e.altKey || e.shiftKey || e.metaKey) return;
        const yes = (!e.ctrlKey && e.code === 'KeyY') || (e.ctrlKey && e.code === 'KeyA');
        const no = !e.ctrlKey && e.code === 'KeyN';
        if (!yes && !no) return;
        e.preventDefault();
        e.stopPropagation();
        settle(yes);
      }}
      footer={
        <>
          <Button variant="secondary" className={touch} onClick={() => settle(false)} data-autofocus={danger ? true : undefined}>
            {request.cancelLabel ?? 'Cancel'}
          </Button>
          <Button variant={request.tone ?? 'primary'} className={touch} onClick={() => settle(true)} data-primary data-autofocus={danger ? undefined : true} offline="ok">
            {request.confirmLabel}
          </Button>
        </>
      }
    />
  );
}
