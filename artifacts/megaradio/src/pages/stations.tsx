import { aboutFilters } from '@/lib/admin-station-list';
import { useState, useEffect, useMemo, useRef } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { api, type StationFilters } from "@/lib/api";
import { apiFetch, queryClient, apiRequest } from "@/lib/queryClient";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { Plus, RefreshCw, Users, Merge, ChevronDown, ChevronUp, Trash2, Crown } from "lucide-react";
import StationTable from "@/components/stations/station-table";
import AdminMediaGroups from "@/components/stations/admin-media-groups";
import AdminStationPagination from '@/components/stations/admin-station-pagination';
import AdminDuplicateMergePanel from '@/components/stations/admin-duplicate-merge-panel';
import ManualStationMergeDialog from '@/components/stations/manual-station-merge-dialog';
import { confirmedManualMergeBody, parseManualMergePreview, requestManualMerge, type ManualMergePreview } from '@/lib/admin-station-merge';
import StationForm from "@/components/stations/station-form";
import { saveAdminStationEdit } from '@/lib/admin-station-description';
import Filters from "@/components/stations/filters";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
// import { type StationWithCountry } from '@workspace/db-shared/schema';
import { useDebounce } from "@/hooks/use-debounce";
import { useGlobalPlayer } from "@/hooks/useGlobalPlayer";
import { ADMIN_STATION_DEFAULTS } from '@/lib/admin-station-list';
export default function Stations() {
  const { toast, dismiss } = useToast();
  const { playStation, currentStation, isPlaying, isLoading: isPlayerLoading, pause } = useGlobalPlayer();
  const [filters, setFilters] = useState<StationFilters>(() => ({
    ...ADMIN_STATION_DEFAULTS,
    aboutEn: aboutFilters.find(([key]) => key === new URLSearchParams(window.location.search).get('aboutEn'))?.[0] ?? 'all',
    search: new URLSearchParams(window.location.search).get('search')?.slice(0, 160) ?? ADMIN_STATION_DEFAULTS.search,
  }));
  
  const [editingStation, setEditingStation] = useState<any | undefined>();
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [showDuplicates, setShowDuplicates] = useState(false);
  const [showBlacklisted, setShowBlacklisted] = useState(false);
  const [selectedDuplicates, setSelectedDuplicates] = useState<Record<string, string[]>>({});
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const [recheckingTagsStationId, setRecheckingTagsStationId] = useState<string | null>(null);
  // Debounce search to avoid too many API calls
  const debouncedSearch = useDebounce(filters.search, 300);
  
  const finalFilters = useMemo(() => ({
    ...filters,
    search: debouncedSearch,
  }), [filters, debouncedSearch]);

  const { data: stationsData, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: showBlacklisted ? ['/api/admin/blacklisted-stations', finalFilters] : 
              showDuplicates ? ['/api/admin/stations/duplicates', finalFilters] : 
              ['/api/admin/stations', finalFilters],
    queryFn: ({ signal }) => {
      if (showBlacklisted) {
        // Fetching blacklisted stations with filters
        const params = new URLSearchParams();
        if (finalFilters.search) params.set('search', finalFilters.search);
        if (finalFilters.page) params.set('page', finalFilters.page.toString());
        if (finalFilters.limit) params.set('limit', finalFilters.limit.toString());
        
        const url = `/api/admin/blacklisted-stations${params.toString() ? '?' + params.toString() : ''}`;
        return apiRequest('GET', url, { signal }).then(res => res.json());
      } else if (showDuplicates) {
        // Fetching duplicate stations with filters
        // Pass filters as query parameters to the duplicates endpoint
        const params = new URLSearchParams();
        if (finalFilters.search) params.set('search', finalFilters.search);
        if (finalFilters.country) params.set('country', finalFilters.country);
        if (finalFilters.language) params.set('language', finalFilters.language);
        if (finalFilters.genre) params.set('genre', finalFilters.genre);
        
        const url = `/api/admin/stations/duplicates${params.toString() ? '?' + params.toString() : ''}`;
        return apiRequest('GET', url, { signal }).then(res => res.json());
      } else {
        // Calling api.getAdminStations with filters
        return api.getAdminStations(finalFilters, signal);
      }
    },
    staleTime: 30_000,
    // Keep status and filter totals in sync only while the catalogue is open.
    refetchInterval: showBlacklisted || showDuplicates || isFormOpen ? false : 30_000,
    refetchIntervalInBackground: false,
    gcTime: 300_000,
  });

  // Debug the query result
  // Query result logged

  const createMutation = useMutation({
    mutationFn: api.createStation,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/admin/stations/filter-options'] });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/stations'] });
      queryClient.invalidateQueries({ queryKey: ['/api/dashboard/stats'] });
      toast({
        title: "Station Created",
        description: "The station has been created successfully.",
      });
      setIsFormOpen(false);
      setEditingStation(undefined);
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error.message || "Failed to create station.",
        variant: "destructive",
      });
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string | number; data: any }) => saveAdminStationEdit(id, data),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ['/api/admin/stations/filter-options'] });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/stations'] });
      queryClient.invalidateQueries({ queryKey: ['/api/dashboard/stats'] });
      toast({
        title: "Station Updated",
        description: result?.cacheInvalidated === false ? "Saved. The website cache may take a moment to refresh." : "The station has been updated successfully.",
      });
      setIsFormOpen(false);
      setEditingStation(undefined);
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error.message || "Failed to update station.",
        variant: "destructive",
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: api.deleteStation,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/admin/stations'] });
      queryClient.invalidateQueries({ queryKey: ['/api/dashboard/stats'] });
      toast({
        title: "Station Deleted",
        description: "The station has been deleted successfully.",
      });
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error.message || "Failed to delete station.",
        variant: "destructive",
      });
    },
  });

  const [manualMergeReview, setManualMergeReview] = useState<ManualMergePreview | null>(null);
  const [manualMergeBusy, setManualMergeBusy] = useState(false);
  const [manualMergeError, setManualMergeError] = useState<string | null>(null);
  const [manualIdentityConfirmed, setManualIdentityConfirmed] = useState(false);
  const manualMergeLock = useRef(false);
  const manualMergeController = useRef<AbortController | null>(null);
  useEffect(() => () => manualMergeController.current?.abort(), []);

  const boundedManualMergeRequest = async (path: 'merge-preview' | 'merge', body: unknown) => {
    const controller = new AbortController();
    manualMergeController.current = controller;
    const timer = setTimeout(() => controller.abort(), 20_000);
    try { return await requestManualMerge(path, body, controller.signal); }
    finally {
      clearTimeout(timer);
      if (manualMergeController.current === controller) manualMergeController.current = null;
    }
  };

  const applyManualMerge = async () => {
    if (manualMergeLock.current || !manualMergeReview || manualMergeError ||
      (manualMergeReview.requiresIdentityConfirmation && !manualIdentityConfirmed)) return;
    manualMergeLock.current = true;
    setManualMergeBusy(true);
    try {
      const result = await boundedManualMergeRequest('merge', confirmedManualMergeBody(manualMergeReview, manualIdentityConfirmed));
      setManualMergeReview(null);
      setSelectedDuplicates({});
      void Promise.allSettled([
        ['/api/admin/stations/duplicates'], ['/api/admin/stations'], ['/api/dashboard/stats'],
      ].map(queryKey => Promise.resolve().then(() => queryClient.invalidateQueries({ queryKey }))));
      toast({ title: 'Stations Merged', description: `${result.deletedCount} duplicate record(s) merged.${result.cacheInvalidated === false ? ' Some cached responses may remain briefly.' : ''}` });
    } catch (error) {
      setManualMergeError(`${error instanceof Error ? error.message : 'Request failed'}. Close and refresh the records before a new preview; do not retry this review.`);
    } finally { manualMergeLock.current = false; setManualMergeBusy(false); }
  };

  // Manual blacklist add form (Task #260)
  const [blacklistForm, setBlacklistForm] = useState({
    name: '',
    url: '',
    stationUuid: '',
    reason: '',
  });
  const addBlacklistMutation = useMutation({
    mutationFn: async (payload: { name: string; url: string; stationUuid?: string; reason?: string }) => {
      const response = await apiFetch('/api/admin/blacklisted-stations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data?.error || 'Failed to add station to blacklist');
      }
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/admin/blacklisted-stations'] });
      toast({
        title: 'Station Blacklisted',
        description: 'The station has been added to the blacklist.',
      });
      setBlacklistForm({ name: '', url: '', stationUuid: '', reason: '' });
    },
    onError: (error: any) => {
      toast({
        title: 'Blacklist Failed',
        description: error?.message || 'Failed to add station to blacklist.',
        variant: 'destructive',
      });
    },
  });

  // Restore blacklisted station mutation
  const restoreMutation = useMutation({
    mutationFn: async (blacklistId: string) => {
      const response = await apiFetch(`/api/admin/blacklisted-stations/${blacklistId}/restore`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      });
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Failed to restore station');
      }
      return response.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['/api/admin/blacklisted-stations'] });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/stations'] });
      queryClient.invalidateQueries({ queryKey: ['/api/dashboard/stats'] });
      
      toast({
        title: "Station Restored",
        description: data.warning ? `${data.message}. ${data.warning}` : data.message,
        variant: data.warning ? "default" : "default"
      });
    },
    onError: (error: any) => {
      toast({
        title: "Restore Failed",
        description: error.message || "Failed to restore station.",
        variant: "destructive",
      });
    },
  });

  const handleFilterChange = (key: keyof StationFilters, value: string) => {
    setFilters(prev => ({
      ...prev,
      [key]: key === 'limit' ? parseInt(value) : value,
      page: 1, // Reset to first page when filters change
    }));
  };

  const handleSort = (field: string) => {
    setFilters(prev => ({
      ...prev,
      sortBy: field,
      sortOrder: prev.sortBy === field && prev.sortOrder === 'asc' ? 'desc' : 'asc',
      page: 1,
    }));
  };

  const handlePageChange = (page: number) => {
    setFilters(prev => ({ ...prev, page: Math.max(1, page) }));
  };

  const handleViewChange = (view: 'stations' | 'duplicates' | 'blacklist') => {
    setShowDuplicates(view === 'duplicates');
    setShowBlacklisted(view === 'blacklist');
    setFilters(prev => ({ ...prev, page: 1 }));
  };

  const handleAddStation = () => {
    setEditingStation(undefined);
    setIsFormOpen(true);
  };

  const handleEditStation = (station: any) => {
    // StationForm fetches a fresh, admin-only snapshot when the dialog opens.
    setEditingStation(station);
    setIsFormOpen(true);
  };

  const handleDeleteStation = (station: any) => {
    if (confirm(`Are you sure you want to delete "${station.name}"?`)) {
      deleteMutation.mutate(station._id || station.id);
    }
  };

  const handleRecheckStationTags = async (station: any) => {
    const stationId = station._id || station.id;
    if (!stationId) return;
    setRecheckingTagsStationId(stationId);
    try {
      const response = await apiFetch(
        `/api/admin/stations/${stationId}/recheck-tags`,
        {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
        },
      );
      const data = await response.json().catch(() => ({}));
      if (!response.ok || data?.success === false) {
        throw new Error(data?.error || 'Failed to re-check tags');
      }
      if (data.hydrated) {
        toast({
          title: 'Tags refreshed',
          description: `"${station.name}" → ${data.tags || ''}`,
        });
      } else if (data.emptyUpstream) {
        toast({
          title: 'Still empty upstream',
          description: `Radio-Browser returned no tags for "${station.name}".`,
        });
      } else {
        toast({ title: 'Tags re-checked', description: station.name });
      }
      queryClient.invalidateQueries({ queryKey: ['/api/admin/stations'] });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/stations/tags-status-summary'] });
      refetch();
    } catch (error: any) {
      toast({
        title: 'Re-check failed',
        description: error?.message || 'Failed to re-check tags',
        variant: 'destructive',
      });
    } finally {
      setRecheckingTagsStationId(null);
    }
  };

  const handleRestoreStation = (blacklistedStation: any) => {
    if (confirm(`Are you sure you want to restore "${blacklistedStation.name}"?`)) {
      restoreMutation.mutate(blacklistedStation._id);
    }
  };

  const handlePlayStation = async (station: any) => {
    if (currentStation?._id === station._id && isPlaying) {
      pause();
      return;
    }
    // One shared player owns playback; the table must not create a second Audio.
    const stationsArray = Array.isArray(stationsData?.stations) ? stationsData.stations : [];
    await playStation(station, stationsArray);
  };


  const handleFormSubmit = (data: any) => {
    if (editingStation) {
      updateMutation.mutate({ id: editingStation._id || editingStation.id, data });
    } else {
      createMutation.mutate(data);
    }
  };

  // Handle duplicate selection
  const handleDuplicateSelection = (groupId: string, stationId: string, checked: boolean) => {
    setSelectedDuplicates(prev => {
      const groupSelections = prev[groupId] || [];
      if (checked) {
        return { ...prev, [groupId]: [...groupSelections, stationId] };
      } else {
        return { ...prev, [groupId]: groupSelections.filter(id => id !== stationId) };
      }
    });
  };

  const handleMergeDuplicates = async (groupId: string, stations: any[]) => {
    if (manualMergeLock.current) return;
    const selectedIds = [...new Set(selectedDuplicates[groupId] || [])].filter(id => stations.some(station => station._id === id));
    if (selectedIds.length < 2) {
      toast({ title: 'Selection Error', description: 'Please select at least 2 stations to merge.', variant: 'destructive' });
      return;
    }
    const selection = { primaryStationId: selectedIds[0], duplicateStationIds: selectedIds.slice(1) };
    manualMergeLock.current = true;
    setManualMergeBusy(true);
    setManualMergeError(null);
    setManualIdentityConfirmed(false);
    dismiss?.();
    try {
      const data = await boundedManualMergeRequest('merge-preview', selection);
      setManualMergeReview(parseManualMergePreview(data.preview, selection));
    } catch (error) {
      toast({ title: 'Merge Preview Failed', description: error instanceof Error ? error.message : 'Refresh candidates and try again.', variant: 'destructive' });
    } finally { manualMergeLock.current = false; setManualMergeBusy(false); }
  };

  // Handle delete selected duplicates
  const handleDeleteSelectedDuplicates = async (groupId: string, groupStations: any[]) => {
    if (manualMergeLock.current) return;
    const selectedIds = (selectedDuplicates[groupId] || []).filter(id => groupStations.some(station => station._id === id));
    if (selectedIds.length === 0) {
      toast({
        title: "Selection Error",
        description: "Please select at least 1 station to delete.",
        variant: "destructive",
      });
      return;
    }

    if (!confirm(`Delete ${selectedIds.length} selected duplicate station(s)? Review the selection before continuing.`)) return;
    try {
      // SMART FAVICON COPYING: Find highest-voted station that's NOT being deleted
      const remainingStations = groupStations
        .filter(s => !selectedIds.includes(s._id))
        .sort((a, b) => (b.votes || 0) - (a.votes || 0));
      
      const highestVotedRemaining = remainingStations[0];
      
      // Helper function to check if a URL is valid (not null, empty, or string 'null'/'undefined')
      const isValidUrl = (url: string | null | undefined): boolean => {
        if (!url) return false;
        const trimmed = url.trim();
        return trimmed !== '' && trimmed !== 'null' && trimmed !== 'undefined';
      };
      
      // Check if highest-voted remaining station lacks BOTH favicon and localImagePath
      const remainingHasIcon = isValidUrl(highestVotedRemaining?.favicon) || isValidUrl(highestVotedRemaining?.localImagePath);
      
      // If highest-voted station exists and has NO icon (neither favicon nor localImagePath), try to copy one
      if (highestVotedRemaining && !remainingHasIcon) {
        // Find a favicon from stations being deleted (check BOTH favicon and localImagePath)
        const stationsBeingDeleted = groupStations.filter(s => selectedIds.includes(s._id));
        const faviconSource = stationsBeingDeleted.find(s => 
          isValidUrl(s.favicon) || isValidUrl(s.localImagePath)
        );
        
        // Get the actual icon URL (prefer favicon, fallback to localImagePath)
        const sourceFaviconUrl = isValidUrl(faviconSource?.favicon) 
          ? faviconSource.favicon 
          : isValidUrl(faviconSource?.localImagePath) 
            ? faviconSource.localImagePath 
            : '';
        
        if (sourceFaviconUrl) {
          // Copy favicon to highest-voted station before deletion
          try {
            const updateResponse = await apiFetch(`/api/admin/stations/${highestVotedRemaining._id}`, {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ favicon: sourceFaviconUrl })
            });
            
            if (updateResponse.ok) {
              toast({
                title: 'Favicon preserved',
                description: `Copied favicon from "${faviconSource.name}" to "${highestVotedRemaining.name}"`,
              });
            } else {
              const errorData = await updateResponse.json();
              console.error('Failed to update favicon:', errorData);
            }
          } catch (error) {
            console.error('Failed to copy favicon:', error);
            // Continue with deletion even if favicon copy fails
          }
        }
      }

      // Proceed with deletion
      const response = await apiFetch('/api/admin/delete-stations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stationIds: selectedIds })
      });

      const result = await response.json();
      if (result.success) {
        toast({
          title: 'Stations deleted',
          description: `Successfully deleted ${result.deletedCount} station(s)`,
        });
        // Clear selections for this group
        setSelectedDuplicates(prev => {
          const newSelections = { ...prev };
          delete newSelections[groupId];
          return newSelections;
        });
        // Refresh data
        refetch();
      } else {
        toast({
          title: 'Delete failed',
          description: result.error || 'Failed to delete stations',
          variant: 'destructive'
        });
      }
    } catch (error) {
      toast({
        title: 'Error',
        description: 'An error occurred while deleting stations',
        variant: 'destructive'
      });
    }
  };

  // Toggle group expansion
  const toggleGroupExpansion = (groupId: string) => {
    setExpandedGroups(prev => ({
      ...prev,
      [groupId]: !prev[groupId]
    }));
  };

  const totalPages = showBlacklisted ? Number(stationsData?.pagination?.totalPages || 0) : Math.ceil((stationsData?.total || 0) / filters.limit!);
  useEffect(() => {
    if (!isFetching && !error && !showDuplicates && stationsData) {
      const lastPage = Math.max(1, totalPages);
      if ((filters.page || 1) > lastPage) setFilters(prev => ({ ...prev, page: lastPage }));
    }
  }, [isFetching, error, showDuplicates, showBlacklisted, stationsData, totalPages, filters.page]);

  return (
    <div className="mx-auto w-full max-w-[1600px] px-4 py-5 sm:px-6 sm:py-6 lg:px-8 space-y-5 sm:space-y-6">
      <Card>
        <CardHeader className="space-y-2 px-3 py-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-2xl tracking-tight">Stations</CardTitle>
            </div>
            <div className="flex flex-wrap items-center gap-1 [&>button]:h-8 [&>button]:px-2 [&>button]:text-xs [&>button>svg]:mr-0">
              <AdminMediaGroups />
              <Button type="button" variant="outline" onClick={() => refetch()} disabled={isFetching} aria-label="Refresh station list" title="Refresh station list">
                <RefreshCw className={`mr-2 h-4 w-4 ${isFetching ? 'animate-spin' : ''}`} /><span className="hidden sm:inline">Refresh</span>
              </Button>
              <Button onClick={handleAddStation}><Plus className="w-4 h-4 mr-2" />Add station</Button>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1 rounded-lg border border-border bg-muted/30 p-0.5 [&>button]:h-7 [&>button]:px-2 [&>button]:text-xs [&>button>svg]:hidden sm:[&>button>svg]:block" role="group" aria-label="Station view">
              <Button type="button" size="sm" variant={!showDuplicates && !showBlacklisted ? 'default' : 'ghost'} aria-pressed={!showDuplicates && !showBlacklisted} onClick={() => handleViewChange('stations')}>Catalogue</Button>
              <Button type="button" size="sm" variant={showDuplicates ? 'default' : 'ghost'} aria-pressed={showDuplicates} onClick={() => handleViewChange('duplicates')}><Users className="mr-2 h-4 w-4" />Duplicates</Button>
              <Button type="button" size="sm" variant={showBlacklisted ? 'default' : 'ghost'} aria-pressed={showBlacklisted} onClick={() => handleViewChange('blacklist')}><Trash2 className="mr-2 h-4 w-4" />Deleted</Button>
            </div>
            <p className="text-sm tabular-nums text-muted-foreground" aria-live="polite">{isFetching ? 'Updating…' : showDuplicates ? `${stationsData?.duplicates?.length ?? 0} duplicate groups` : `${(stationsData?.total ?? stationsData?.pagination?.total ?? 0).toLocaleString()} matching stations`}</p>
          </div>
        </CardHeader>

        <Filters
          mode={showBlacklisted ? 'blacklist' : showDuplicates ? 'duplicates' : 'stations'}
          search={filters.search || ''}
          country={filters.country || ''}
          language={filters.language || ''}
          genre={filters.genre || ''}
          aboutEn={filters.aboutEn}
          onAboutEnChange={value => handleFilterChange('aboutEn', value)}
          hasDescriptions={filters.hasDescriptions || 'all'}
          tagsStatus={filters.tagsStatus || 'all'}
          hasLogo={filters.hasLogo || 'all'}
          healthStatus={filters.healthStatus || 'all'}
          codec={filters.codec || ''}
          onSearchChange={(value) => handleFilterChange('search', value)}
          onCountryChange={(value) => handleFilterChange('country', value)}
          onLanguageChange={(value) => handleFilterChange('language', value)}
          onGenreChange={(value) => handleFilterChange('genre', value)}
          onHasDescriptionsChange={(value) => handleFilterChange('hasDescriptions', value)}
          onTagsStatusChange={(value) => handleFilterChange('tagsStatus', value)}
          onHasLogoChange={(value) => handleFilterChange('hasLogo', value)}
          onHealthStatusChange={(value) => handleFilterChange('healthStatus', value)}
          onCodecChange={(value) => handleFilterChange('codec', value)}
          onReset={() => setFilters(prev => ({ ...ADMIN_STATION_DEFAULTS, limit: prev.limit, sortBy: prev.sortBy, sortOrder: prev.sortOrder }))}
        />

        <CardContent className="p-0">
          {error ? (
            <div className="p-8 text-center">
              <p className="text-red-500 font-medium mb-2">Failed to load stations</p>
              <p className="text-sm text-gray-500">{(error as any)?.message || 'Unknown error'}</p>
              <button onClick={() => refetch()} className="mt-3 px-4 py-2 bg-blue-600 text-white rounded text-sm hover:bg-blue-700">Retry</button>
            </div>
          ) : isLoading ? (
            <div className="p-8 text-center">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary mx-auto"></div>
              <p className="mt-2 text-sm text-gray-500">
                {showBlacklisted ? 'Loading deleted stations...' : showDuplicates ? 'Finding duplicate stations...' : 'Loading stations...'}
              </p>
            </div>
          ) : showBlacklisted ? (
            // Blacklisted Stations Interface
            <div className="p-6">
              <Card className="mb-6 border border-amber-200 bg-amber-50/30">
                <CardHeader>
                  <CardTitle className="text-base">Blacklist a station</CardTitle>
                </CardHeader>
                <CardContent>
                  <form
                    className="grid grid-cols-1 md:grid-cols-2 gap-3"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const name = blacklistForm.name.trim();
                      const url = blacklistForm.url.trim();
                      if (!name || !url) {
                        toast({
                          title: 'Missing fields',
                          description: 'Name and URL are required to blacklist a station.',
                          variant: 'destructive',
                        });
                        return;
                      }
                      addBlacklistMutation.mutate({
                        name,
                        url,
                        stationUuid: blacklistForm.stationUuid.trim() || undefined,
                        reason: blacklistForm.reason.trim() || undefined,
                      });
                    }}
                    data-testid="form-add-blacklist"
                  >
                    <div className="flex flex-col gap-1">
                      <Label htmlFor="bl-name">Name *</Label>
                      <Input
                        id="bl-name"
                        value={blacklistForm.name}
                        onChange={(e) => setBlacklistForm((s) => ({ ...s, name: e.target.value }))}
                        placeholder="Station name"
                        required
                        data-testid="input-blacklist-name"
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <Label htmlFor="bl-url">Stream URL *</Label>
                      <Input
                        id="bl-url"
                        value={blacklistForm.url}
                        onChange={(e) => setBlacklistForm((s) => ({ ...s, url: e.target.value }))}
                        placeholder="https://example.com/stream"
                        required
                        data-testid="input-blacklist-url"
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <Label htmlFor="bl-uuid">Radio-Browser UUID (optional)</Label>
                      <Input
                        id="bl-uuid"
                        value={blacklistForm.stationUuid}
                        onChange={(e) => setBlacklistForm((s) => ({ ...s, stationUuid: e.target.value }))}
                        placeholder="e.g. 9617a958-0601-11e8-ae97-52543be04c81"
                        data-testid="input-blacklist-uuid"
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <Label htmlFor="bl-reason">Reason (optional)</Label>
                      <Input
                        id="bl-reason"
                        value={blacklistForm.reason}
                        onChange={(e) => setBlacklistForm((s) => ({ ...s, reason: e.target.value }))}
                        placeholder="Why is this station being blocked?"
                        data-testid="input-blacklist-reason"
                      />
                    </div>
                    <div className="md:col-span-2 flex justify-end">
                      <Button
                        type="submit"
                        disabled={addBlacklistMutation.isPending}
                        className="bg-red-600 hover:bg-red-700 text-white"
                        data-testid="button-add-blacklist"
                      >
                        {addBlacklistMutation.isPending ? 'Adding…' : 'Add to blacklist'}
                      </Button>
                    </div>
                  </form>
                </CardContent>
              </Card>
              {stationsData?.stations?.length > 0 ? (
                <div className="space-y-4">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="text-lg font-semibold">
                      Deleted Stations ({stationsData.pagination?.total || 0})
                    </h3>
                    <Badge variant="outline">
                      Page {stationsData.pagination?.page || 1} of {stationsData.pagination?.totalPages || 1}
                    </Badge>
                  </div>
                  
                  {stationsData.stations.map((station: any) => (
                    <Card key={station._id} className="border border-red-200">
                      <CardContent className="p-4">
                        <div className="flex items-center justify-between">
                          <div className="flex-1">
                            <h4 className="font-medium text-gray-900">{station.name}</h4>
                            <p className="text-sm text-gray-600 mt-1">{station.url}</p>
                            <div className="flex items-center space-x-4 mt-2 text-xs text-gray-500">
                              <span>Deleted: {new Date(station.createdAt).toLocaleDateString()}</span>
                              <span>Reason: {station.reason}</span>
                              {station.deletedBy && <span>By: {station.deletedBy}</span>}
                            </div>
                          </div>
                          <div className="flex items-center space-x-2 ml-4">
                            <Button
                              size="sm"
                              onClick={() => handleRestoreStation(station)}
                              disabled={restoreMutation.isPending}
                              className="bg-green-600 hover:bg-green-700 text-white"
                            >
                              {restoreMutation.isPending ? (
                                <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                              ) : (
                                <>
                                  <Crown className="w-4 h-4 mr-1" />
                                  Restore
                                </>
                              )}
                            </Button>
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  ))}

                  <AdminStationPagination page={stationsData.pagination?.page || filters.page || 1} limit={filters.limit || 50} total={stationsData.pagination?.total || 0}
                    onPageChange={handlePageChange} onLimitChange={value => handleFilterChange('limit', value)} />
                </div>
              ) : (
                <div className="text-center py-12">
                  <Trash2 className="w-12 h-12 text-gray-400 mx-auto mb-4" />
                  <h3 className="text-lg font-medium text-gray-900 mb-2">No Deleted Stations</h3>
                  <p className="text-gray-600">There are currently no deleted stations to restore.</p>
                </div>
              )}
            </div>
          ) : showDuplicates ? (
            // Duplicate Stations Interface
            <div className="space-y-5 p-4 sm:p-6">
              <AdminDuplicateMergePanel />
              {stationsData?.duplicates?.length > 0 ? (
                <div className="space-y-4">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="text-lg font-semibold">
                      Found {stationsData.duplicates.length} candidate groups
                    </h3>
                    <Badge variant="outline">
                      Total duplicates: {stationsData.duplicates.reduce((sum: number, group: any) => sum + group.stations.length, 0)} stations
                    </Badge>
                  </div>
                  
                  {stationsData.duplicates.map((group: any, index: number) => {
                    const groupId = group.stations.map((station: any) => station._id).sort().join(':');
                    const isExpanded = expandedGroups[groupId];
                    const selectedCount = selectedDuplicates[groupId]?.length || 0;
                    
                    return (
                      <Card key={groupId} className="border border-orange-200">
                        <Collapsible 
                          open={!!isExpanded}
                          onOpenChange={() => toggleGroupExpansion(groupId)}
                        >
                          <CollapsibleTrigger asChild>
                            <CardHeader className="cursor-pointer hover:bg-gray-50 p-4">
                              <div className="flex items-center justify-between">
                                <div className="flex items-center space-x-3">
                                  {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                                  <div>
                                    <h4 className="font-medium">
                                      {group._id?.name ? `"${group._id.name}"` : 'Similar URLs'} 
                                      {group._id?.country && ` - ${group._id.country}`}
                                    </h4>
                                    <p className="text-sm text-gray-600">
                                      {group.count} duplicate stations found
                                    </p>
                                  </div>
                                </div>
                                <div className="flex items-center space-x-2">
                                  {selectedCount > 0 && (
                                    <Badge variant="secondary">
                                      {selectedCount} selected
                                    </Badge>
                                  )}
                                  <Badge variant="destructive">
                                    {group.count} duplicates
                                  </Badge>
                                </div>
                              </div>
                            </CardHeader>
                          </CollapsibleTrigger>
                          
                          <CollapsibleContent>
                            <CardContent className="pt-0 px-4 pb-4">
                              <div className="space-y-3">
                                {group.stations.map((station: any, stationIndex: number) => {
                                  const isSelected = selectedDuplicates[groupId]?.includes(station._id) || false;
                                  const isPrimary = selectedDuplicates[groupId]?.[0] === station._id;
                                  const selectionOrder = selectedDuplicates[groupId]?.indexOf(station._id) ?? -1;
                                  
                                  return (
                                    <div key={station._id} className={`flex items-start space-x-3 p-3 border rounded-lg ${isPrimary ? 'bg-blue-50 border-blue-200' : 'bg-gray-50'}`}>
                                      <Checkbox
                                        aria-label={`Select duplicate ${station.name} (${station._id})`}
                                        disabled={manualMergeBusy}
                                        checked={isSelected}
                                        onCheckedChange={(checked) => 
                                          handleDuplicateSelection(groupId, station._id, !!checked)
                                        }
                                        className="mt-1"
                                      />
                                      <div className="flex-1 min-w-0">
                                        <div className="flex items-start justify-between">
                                          <div className="flex-1">
                                            <div className="flex items-center gap-2">
                                              <h5 className="font-medium text-sm truncate">
                                                {station.name}
                                              </h5>
                                              {isPrimary && (
                                                <Badge variant="default" className="text-xs bg-blue-600">
                                                  <Crown className="w-3 h-3 mr-1" />
                                                  Primary
                                                </Badge>
                                              )}
                                              {isSelected && !isPrimary && (
                                                <Badge variant="secondary" className="text-xs">
                                                  #{selectionOrder + 1}
                                                </Badge>
                                              )}
                                            </div>
                                            <p className="text-xs text-gray-600 truncate">
                                              {station.url}
                                            </p>
                                            <div className="flex flex-wrap gap-1 mt-1">
                                              {station.country && (
                                                <Badge variant="outline" className="text-xs">
                                                  {station.country}
                                                </Badge>
                                              )}
                                              {station.language && (
                                                <Badge variant="outline" className="text-xs">
                                                  {station.language}
                                                </Badge>
                                              )}
                                              {station.genre && (
                                                <Badge variant="outline" className="text-xs">
                                                  {station.genre}
                                                </Badge>
                                              )}
                                              {station.votes > 0 && (
                                                <Badge variant="secondary" className="text-xs">
                                                  {station.votes} votes
                                                </Badge>
                                              )}
                                            </div>
                                          </div>
                                          <div className="flex items-center space-x-2 ml-2">
                                            {station.favicon && (
                                              <img 
                                                src={station.favicon} 
                                                alt={`${station.name} logo`}
                                                className="w-8 h-8 rounded flex-shrink-0"
                                                onError={(e) => {
                                                  e.currentTarget.style.display = 'none';
                                                }}
                                              />
                                            )}
                                            <Button
                                              size="sm"
                                              variant="outline"
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                handleDeleteStation(station);
                                              }}
                                              className="h-8 w-8 p-0 text-red-600 hover:text-red-700 hover:bg-red-50"
                                              title="Remove this duplicate station"
                                              disabled={manualMergeBusy}
                                            >
                                              <Trash2 className="w-4 h-4" />
                                            </Button>
                                          </div>
                                        </div>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                              
                              <div className="flex justify-between items-center mt-4 pt-3 border-t">
                                <div className="text-sm text-gray-600">
                                  <p className="font-medium">Merge Instructions:</p>
                                  <p>• Select stations to merge (2 or more)</p>
                                  <p>• First selected station becomes primary (keeps its data)</p>
                                  <p>• Other selected stations will be merged into primary</p>
                                  {selectedCount > 0 && (
                                    <p className="text-blue-600 font-medium mt-1">
                                      {selectedCount} stations selected
                                      {selectedCount >= 2 && ` → Will merge into "${group.stations.find((s: any) => s._id === selectedDuplicates[groupId]?.[0])?.name}"`}
                                    </p>
                                  )}
                                </div>
                                <div className="flex gap-2">
                                  <Button
                                    onClick={() => handleDeleteSelectedDuplicates(groupId, group.stations)}
                                    disabled={selectedCount === 0 || manualMergeBusy}
                                    size="sm"
                                    variant="destructive"
                                  >
                                    <Trash2 className="w-4 h-4 mr-1" />
                                    Delete {selectedCount > 0 ? selectedCount : ''} selected
                                  </Button>
                                  <Button
                                    onClick={() => handleMergeDuplicates(groupId, group.stations)}
                                    disabled={selectedCount < 2 || manualMergeBusy}
                                    size="sm"
                                  >
                                    <Merge className="w-4 h-4 mr-1" />
                                    {manualMergeBusy ? 'Processing...' : `Merge ${selectedCount} stations`}
                                  </Button>
                                </div>
                              </div>
                            </CardContent>
                          </CollapsibleContent>
                        </Collapsible>
                      </Card>
                    );
                  })}
                </div>
              ) : (
                <div className="text-center py-12">
                  <Users className="w-16 h-16 mx-auto text-gray-400 mb-4" />
                  <h3 className="text-lg font-medium text-gray-900 mb-2">No duplicates found</h3>
                  <p className="text-gray-600">All stations appear to be unique.</p>
                </div>
              )}
            </div>
          ) : (
            // Regular Station Table
            <StationTable
              stations={stationsData?.stations || []}
              onEdit={handleEditStation}
              onDelete={handleDeleteStation}
              onPlay={handlePlayStation}
              playingStationId={isPlaying ? currentStation?._id : undefined}
              loadingStationId={isPlayerLoading ? currentStation?._id : undefined}
              onRecheckTags={handleRecheckStationTags}
              onSort={handleSort}
              sortBy={filters.sortBy || 'name'}
              sortOrder={filters.sortOrder || 'asc'}
              recheckingTagsStationId={recheckingTagsStationId}
            />
          )}
        </CardContent>

        {!showDuplicates && !showBlacklisted && !error && <AdminStationPagination page={filters.page || 1} limit={filters.limit || 50} total={stationsData?.total || 0}
          onPageChange={handlePageChange} onLimitChange={value => handleFilterChange('limit', value)} />}
      </Card>

      {/* Station Form Modal */}
      <StationForm
        station={editingStation}
        open={isFormOpen}
        onClose={() => {
          setIsFormOpen(false);
          setEditingStation(undefined);
        }}
        onSubmit={handleFormSubmit}
        isLoading={createMutation.isPending || updateMutation.isPending}
      />

      <ManualStationMergeDialog review={manualMergeReview} isApplying={manualMergeBusy} error={manualMergeError}
        identityConfirmed={manualIdentityConfirmed} onIdentityChange={setManualIdentityConfirmed}
        onConfirm={() => void applyManualMerge()} onClose={() => setManualMergeReview(null)} />
    </div>
  );
}
