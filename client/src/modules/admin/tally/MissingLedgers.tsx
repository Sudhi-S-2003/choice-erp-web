// Tally sync → Names: the customers and suppliers Tally has no ledger for (0.3.0 part E), seen before their first bill stops on it.
// Each is settled with the name Tally holds, or with a new ledger made in Tally. GET /tally/missing-ledgers.
import { FilePlus2, Pencil } from 'lucide-react';
import { useState } from 'react';
import { PARTY_KINDS, type ApiMissingLedger, type PartyKind } from '../../../api/tallyAdmin';
import { LoadFailed } from '../../../components/messages';
import { Button, ErrorBox, ResultsRegion, Segmented, SkeletonTable, Table, TableScroll, TBody, TD, TH, THead, TR } from '../../../components/ui';
import { useAction } from '../../../hooks/useApi';
import { useKeysetPages } from '../../../hooks/useKeysetPages';
import { useMissingLedgers } from '../../../hooks/useTally';
import { useTallyActions } from '../../../hooks/useTallyActions';
import { confirmFinal } from '../../../store/confirm';
import { askNote } from '../../../store/noteDialog';
import { toast } from '../../../store/toast';
import { CursorBar, pageOf, Panel, useCursorList } from './parts';

const KIND: Record<PartyKind, { one: string; many: string }> = {
  CUSTOMER: { one: 'Customer', many: 'Customers' },
  SUPPLIER: { one: 'Supplier', many: 'Suppliers' },
};

export function MissingLedgers() {
  const [kind, setKind] = useState<PartyKind>('CUSTOMER');
  const pages = useKeysetPages(kind);
  const answer = useMissingLedgers(kind, pageOf(pages));
  const list = useCursorList(pages, answer);
  return (
    <Panel title="Not in Tally yet">
      <p className="mb-2 text-xs text-slate-600">
        Customers and suppliers Tally has no ledger for, by this name. Their first bill would stop and wait for a person, so settle them here first: say what Tally calls them, or make the ledger in Tally.
      </p>
      <Segmented<PartyKind> ariaLabel="Customers or suppliers" value={kind} onChange={setKind} options={PARTY_KINDS.map((k) => ({ value: k, label: KIND[k].many }))} />
      <ResultsRegion className="mt-3" aria-busy={list.isFetching || undefined}>
        {list.error && !list.data ? (
          <LoadFailed error={list.error} onRetry={list.refetch} what="the ledgers Tally lacks" />
        ) : list.isLoading ? (
          <SkeletonTable columns={3} rows={3} tableOnly label="Comparing with Tally’s ledgers…" />
        ) : (
          <MissingLedgerRows kind={kind} rows={list.rows} read={answer.data?.read ?? false} more={!!list.nextCursor} />
        )}
        <CursorBar pages={pages} rows={list.rows.length} nextCursor={list.nextCursor} noun={KIND[kind].many.toLowerCase()} loading={list.isFetching} keyboard={false} />
      </ResultsRegion>
    </Panel>
  );
}

/** The rows, or why there are none. */
export function MissingLedgerRows({ kind, rows, read, more }: { kind: PartyKind; rows: ApiMissingLedger[]; read: boolean; more: boolean }) {
  const tally = useTallyActions();
  const name = useAction((p: { row: ApiMissingLedger; tallyName: string }) => tally.nameMissingLedger(p.row.kind, p.row.id, p.tallyName));
  const make = useAction((row: ApiMissingLedger) => tally.makeMissingLedger(row.kind, row.id));
  if (!read) return <p className="text-sm text-slate-500">Tally’s ledger list has not been read yet. This list fills once the connector has read it.</p>;
  if (!rows.length) return <p className="text-sm text-slate-500">{more ? 'None on this page.' : `Tally has a ledger for every ${KIND[kind].one.toLowerCase()}.`}</p>;

  const giveName = async (row: ApiMissingLedger, tallyName: string | null) => {
    if (tallyName) name.mutate({ row, tallyName }, { onSuccess: () => toast.success(`${row.name} is ${tallyName} in Tally from now on.`) });
  };
  const ask = (row: ApiMissingLedger) =>
    askNote({ title: `What does Tally call ${row.name}?`, message: 'Type the name of the ledger as Tally shows it. Nothing is changed in Tally.', label: 'Ledger in Tally', initial: row.nowInTally ?? '', confirmLabel: 'Use this name' });
  const makeIt = async (row: ApiMissingLedger) => {
    const ok = await confirmFinal({
      title: `Make a ledger for ${row.name} in Tally?`,
      document: row.name,
      lines: [{ label: 'New ledger in Tally', value: row.ledger, detail: 'If Tally has it under another name, press Cancel and give that name, or it will be there twice.' }],
      confirmLabel: 'Make the ledger',
    });
    if (ok) make.mutate(row, { onSuccess: () => toast.success(`The ledger of ${row.name} is on its way to Tally.`) });
  };

  return (
    <>
      <ErrorBox error={name.error ?? make.error} />
      <TableScroll label="Not in Tally yet">
        <Table className="min-w-[36rem]">
          <THead>
            <TH>{KIND[kind].one}</TH>
            <TH>Looked for in Tally as</TH>
            <TH width="19rem" />
          </THead>
          <TBody>
            {rows.map((row) => {
              const naming = name.isPending && name.variables?.row.id === row.id;
              return (
                <TR key={row.id} hover={false}>
                  <TD>
                    <span className="block break-words font-medium text-slate-900">{row.name}</span>
                    {row.code && <span className="block break-words font-mono text-xs text-slate-500">{row.code}</span>}
                  </TD>
                  <TD className="break-words">
                    {row.ledger}
                    {row.nowInTally ? (
                      <span className="mt-1 block text-sm text-amber-800">
                        Renamed in Tally. Now: <span className="font-medium">{row.nowInTally}</span>
                      </span>
                    ) : (
                      row.madeBefore && <span className="mt-1 block text-xs text-amber-800">The ERP made this ledger before; it is gone from Tally. Say what Tally calls it now.</span>
                    )}
                  </TD>
                  <TD align="right">
                    <span className="inline-flex flex-wrap justify-end gap-1">
                      <Button size="sm" variant="secondary" offline="pause" busy={naming} busyLabel="Saving…" onClick={async () => giveName(row, await ask(row))}>
                        <Pencil className="h-3.5 w-3.5" /> It has another name<span className="sr-only">: {row.name}</span>
                      </Button>
                      {!row.madeBefore && (
                        <Button size="sm" variant="ghost" offline="pause" busy={make.isPending && make.variables?.id === row.id} busyLabel="Sending…" onClick={() => void makeIt(row)}>
                          <FilePlus2 className="h-3.5 w-3.5" /> Make it<span className="sr-only">: {row.name}</span>
                        </Button>
                      )}
                    </span>
                  </TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
      </TableScroll>
    </>
  );
}
