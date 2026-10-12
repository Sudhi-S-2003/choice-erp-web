import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { api } from '../services/api';
import { subscribe } from '../services/db';
import { toast } from '../store/toast';
import type { OrderStatus } from '../types';

/** Any committed write (this tab or another) refreshes every query. */
export function useLiveData() {
  const qc = useQueryClient();
  useEffect(() => {
    const off = subscribe(() => void qc.invalidateQueries());
    return () => {
      off();
    };
  }, [qc]);
}

export const useCustomers = (search: string) => useQuery({ queryKey: ['customers', search], queryFn: () => api.customers(search) });
export const useItems = (search: string) => useQuery({ queryKey: ['items', search], queryFn: () => api.items(search) });
export const useGodowns = () => useQuery({ queryKey: ['godowns'], queryFn: api.godowns });
export const useCompanies = () => useQuery({ queryKey: ['companies'], queryFn: api.companies });
export const useUsers = () => useQuery({ queryKey: ['users'], queryFn: api.users });
export const useOrders = (statuses?: OrderStatus[]) =>
  useQuery({ queryKey: ['orders', statuses?.join(',') ?? 'all'], queryFn: () => api.orders(statuses) });
export const useOrder = (id: string | undefined) =>
  useQuery({ queryKey: ['order', id], queryFn: () => api.order(id!), enabled: !!id });
export const useOrderAudit = (id: string | undefined) =>
  useQuery({ queryKey: ['audit', id], queryFn: () => api.orderAudit(id!), enabled: !!id });
export const usePickingQueue = () => useQuery({ queryKey: ['picking-queue'], queryFn: api.pickingQueue });
export const useDamageLogs = () => useQuery({ queryKey: ['damage-logs'], queryFn: api.damageLogs });
export const useStock = () => useQuery({ queryKey: ['stock'], queryFn: api.stock });
export const useDispatchStaging = () => useQuery({ queryKey: ['dispatch-staging'], queryFn: api.dispatchStaging });
export const useCounterPickups = () => useQuery({ queryKey: ['counter-pickups'], queryFn: api.counterPickups });
export const useFleet = () => useQuery({ queryKey: ['fleet'], queryFn: api.fleet });
export const useTrips = () => useQuery({ queryKey: ['trips'], queryFn: api.trips });
export const useReceipts = () => useQuery({ queryKey: ['receipts'], queryFn: api.receipts });
export const useOverview = () => useQuery({ queryKey: ['overview'], queryFn: api.overview });
export const useSettings = () => useQuery({ queryKey: ['settings'], queryFn: api.settings });
export const useDriverTrips = (driverId: string) =>
  useQuery({ queryKey: ['driver-trips', driverId], queryFn: () => api.driverTrips(driverId) });

/** Mutation with error toasts; success handling stays with the caller. */
export function useAction<TArgs, TResult>(fn: (args: TArgs) => Promise<TResult>) {
  return useMutation({
    mutationFn: fn,
    onError: (e: Error) => toast.error(e.message),
  });
}
