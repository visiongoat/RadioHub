import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, expect, it, vi } from 'vitest';
import AdminMediaGroups from '../src/components/stations/admin-media-groups';

const mocks = vi.hoisted(() => ({ list: vi.fn(), request: vi.fn() }));
vi.mock('@/lib/api', () => ({ api: {
  getAdminStationFilterOptions: async () => ({ mediaGroups: ['TRT'] }),
  getAdminStations: mocks.list,
} }));
vi.mock('@/lib/queryClient', () => ({ apiRequest: mocks.request }));
vi.mock('@/components/ui/station-logo', () => ({ default: () => null }));

const current = { _id: 'a'.repeat(24), name: 'TRT FM', mediaGroupId: 'TRT' };
const candidate = { _id: 'b'.repeat(24), name: 'TRT Türkü' };
const other = { _id: 'c'.repeat(24), name: 'TRT Test', mediaGroupId: 'Other' };
beforeEach(() => {
  vi.resetAllMocks();
  mocks.list.mockImplementation(async ({search}) => search
    ? { stations: [candidate,other], total: 2, totalPages: 1 }
    : { stations: [current], total: 1, totalPages: 1 });
});
async function open() {
  const client = new QueryClient({defaultOptions:{ queries:{ retry:false, gcTime:0 } }});
  render(<QueryClientProvider client={client}><AdminMediaGroups /></QueryClientProvider>);
  fireEvent.click(screen.getByRole('button',{name:'Media groups'}));
  fireEvent.change(screen.getByRole('combobox'),{target:{value:' TRT '}});
  fireEvent.click(await screen.findByRole('checkbox',{name:current.name}));
}
it('reviews members, preserves edits across searches, and saves only the two reviewed changes',async()=>{
  await open();
  expect(mocks.list).toHaveBeenCalledWith(expect.objectContaining({mediaGroupId:'TRT'}),expect.anything());
  expect(screen.getByRole('combobox')).toBeDisabled();
  fireEvent.change(screen.getByRole('searchbox'),{target:{value:'TRT'}});
  fireEvent.click(await screen.findByRole('checkbox',{name:candidate.name}));
  expect(screen.getByRole('checkbox',{name:other.name})).toBeDisabled();
  expect(screen.getByRole('status')).toHaveTextContent('1 to add · 1 to remove');
  mocks.list.mockResolvedValue({ stations:[{...candidate,mediaGroupId:'TRT'}], total:1, totalPages:1 });
  fireEvent.click(screen.getByRole('button',{name:'Save group'}));
  await screen.findByText('Group saved.');
  expect(mocks.request).toHaveBeenCalledWith('PUT','/api/admin/stations/media-group',{
    body:{ mediaGroupId:'TRT', add:[candidate._id], remove:[current._id] },
  });
  await waitFor(()=>expect(screen.getByRole('checkbox',{name:candidate.name})).toBeChecked());
  expect(screen.getByRole('searchbox')).toHaveValue('');
});
it('keeps unsaved choices on a server conflict and lets the admin reload',async()=>{
  mocks.request.mockRejectedValue(new Error('409: stale'));
  await open();
  fireEvent.click(screen.getByRole('button',{name:'Save group'}));
  await screen.findByText(/Could not save/);
  expect(screen.getByRole('checkbox',{name:current.name})).not.toBeChecked();
  fireEvent.click(screen.getByRole('button',{name:'Reset'}));
  await waitFor(()=>expect(screen.getByRole('checkbox',{name:current.name})).toBeChecked());
  expect(screen.getByRole('button',{name:'Save group'})).toBeDisabled();
});
