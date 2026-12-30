import { aboutFilters } from '@/lib/admin-station-list';
import { useState, useEffect, useMemo, useRef } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { api, type StationFilters } from "@/lib/api";
import { apiFetch, queryClient, apiRequest } from "@/lib/queryClient";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { Plus, RefreshCw, Users, Merge, Check, X, ChevronDown, ChevronUp, Trash2, Crown, Sparkles, AlertTriangle, Tag, Database } from "lucide-react";
import StationTable from "@/components/stations/station-table";
import AdminMediaGroups from "@/components/stations/admin-media-groups";
import AdminStationPagination from '@/components/stations/admin-station-pagination';
import AdminDuplicateMergePanel from '@/components/stations/admin-duplicate-merge-panel';
import ManualStationMergeDialog from '@/components/stations/manual-station-merge-dialog';
import { confirmedManualMergeBody, parseManualMergePreview, requestManualMerge, type ManualMergePreview } from '@/lib/admin-station-merge';
import AdminDescriptionRepair from '@/components/stations/admin-description-repair';
import AdminSelectedDescriptionRepair from '@/components/stations/admin-selected-description-repair';
import StationForm from "@/components/stations/station-form";
import { saveAdminStationEdit } from '@/lib/admin-station-description';
import Filters from "@/components/stations/filters";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
// import { type StationWithCountry } from '@workspace/db-shared/schema';
import { useDebounce } from "@/hooks/use-debounce";
import { useGlobalPlayer } from "@/hooks/useGlobalPlayer";
import { ADMIN_STATION_DEFAULTS } from '@/lib/admin-station-list';
import { useAdminAuth } from '@/hooks/useAdminAuth';
import { useAdminDescriptionJob } from '@/hooks/useAdminDescriptionJob';

function TagsStatusBadge({ onClick }: { onClick: () => void }) {
  const { data } = useQuery({
    queryKey: ['/api/admin/stations/tags-status-summary'],
    queryFn: () => api.getStationsTagsStatusSummary(),
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });

  if (!data || !Number.isSafeInteger(data.emptyCooldown) || data.emptyCooldown <= 0) return null;

  const formatted = data.emptyCooldown.toLocaleString();
  return (
    <button
      type="button"
      onClick={onClick}
      title="Stations with no tags whose latest Radio-Browser re-check came back empty and are still inside the 30-day cooldown. Click to filter."
      data-testid="badge-empty-tags-cooldown"
      className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-medium text-amber-800 hover:bg-amber-100 transition-colors"
    >
      <Tag className="w-3.5 h-3.5" />
      <span>{formatted} stuck on empty (cooldown)</span>
    </button>
  );
}

function NeverCheckedTagsBadge({ onClick }: { onClick: () => void }) {
  const { data } = useQuery({
    queryKey: ['/api/admin/stations/tags-status-summary'],
    queryFn: () => api.getStationsTagsStatusSummary(),
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });

  if (!data || !Number.isSafeInteger(data.neverChecked) || data.neverChecked <= 0) return null;

  const formatted = data.neverChecked.toLocaleString();
  return (
    <button
      type="button"
      onClick={onClick}
      title="Stations with no tags that have never been checked against Radio-Browser. Click to filter."
      data-testid="badge-never-checked-tags"
      className="inline-flex items-center gap-1.5 rounded-full border border-sky-300 bg-sky-50 px-3 py-1 text-xs font-medium text-sky-800 hover:bg-sky-100 transition-colors"
    >
      <Tag className="w-3.5 h-3.5" />
      <span>{formatted} never checked</span>
    </button>
  );
}

export default function Stations() {
  const { toast, dismiss } = useToast();
  const { playStation, currentStation, isPlaying, isLoading: isPlayerLoading, pause } = useGlobalPlayer();
  const adminAuth = useAdminAuth();
  const { jobId: bulkAiJobId, setJobId: setBulkAiJobId, restoredJobId, expiredJobId,
    status: aiJobStatus, isLoading: aiJobLoading, error: aiJobError, refetch: refetchAiJob,
  } = useAdminDescriptionJob(adminAuth.isAuthenticated && adminAuth.isAdmin ? adminAuth.user?.username || null : null);

  // Tag hydration has an independent job lifecycle. AI job recovery is scoped
  // to the authenticated admin and handles missing progress records separately.
  useEffect(() => {
    const savedRecheckJobId = localStorage.getItem('recheckTagsJobId');
    if (savedRecheckJobId) {
      setRecheckTagsJobId(savedRecheckJobId);
    }
  }, []);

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
  const [showAiDialog, setShowAiDialog] = useState(false);
  const [showCoverageDialog, setShowCoverageDialog] = useState(false);
  const [generatingStationId, setGeneratingStationId] = useState<string | null>(null);
  const [generatingStationName, setGeneratingStationName] = useState<string>('');
  const [selectedStations, setSelectedStations] = useState<Set<string>>(new Set());
  const [recheckingTagsStationId, setRecheckingTagsStationId] = useState<string | null>(null);
  const [isBulkRecheckingTags, setIsBulkRecheckingTags] = useState(false);
  const [recheckTagsJobId, setRecheckTagsJobId] = useState<string | null>(null);
  const recheckJobCompletedRef = useRef<Set<string>>(new Set());
  const [selectedLanguages, setSelectedLanguages] = useState<Set<string>>(new Set(['en', 'es', 'fr', 'de', 'pt', 'it', 'ru', 'ar', 'zh', 'tr', 'ja', 'ko', 'hi', 'he']));
  
  useEffect(() => {
    if (restoredJobId) setShowAiDialog(true);
  }, [restoredJobId]);

  // Persist tag re-check job ID for recovery after page reload
  useEffect(() => {
    if (recheckTagsJobId) {
      localStorage.setItem('recheckTagsJobId', recheckTagsJobId);
    } else {
      localStorage.removeItem('recheckTagsJobId');
    }
  }, [recheckTagsJobId]);
  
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
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/admin/stations/filter-options'] });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/stations'] });
      queryClient.invalidateQueries({ queryKey: ['/api/dashboard/stats'] });
      toast({
        title: "Station Updated",
        description: "The station has been updated successfully.",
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

  // Bulk AI description generation mutation
  const bulkAiMutation = useMutation({
    mutationFn: async ({ filterByCountry, skipExisting, limit, selectedStationIds, languages }: { filterByCountry?: string; skipExisting?: boolean; limit?: number; selectedStationIds?: string[]; languages?: string[] }) => {
      // Backend route is /generate-bulk-descriptions (ai-description-routes.ts).
      // The old '/bulk-generate-descriptions' name never existed server-side, so
      // Bulk AI 404'd → the SPA fallback returned index.html and the client threw
      // "Unexpected token '<' … is not valid JSON". Request body/response contract
      // is identical; only the path segment order was wrong.
      const response = await apiFetch('/api/admin/stations/generate-bulk-descriptions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filterByCountry, skipExisting, limit, selectedStationIds, languages: languages || Array.from(selectedLanguages) })
      });
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Failed to start bulk AI generation');
      }
      return response.json();
    },
    onSuccess: (data) => {
      // Handle "No stations found" response
      if (!data.success) {
        toast({
          title: "No Stations to Process",
          description: data.message || "All selected stations have already been translated or match the filter criteria.",
          variant: "default",
        });
        return;
      }
      
      setBulkAiJobId(data.jobId);
      setShowAiDialog(true);
      toast({
        title: "AI Generation Started",
        description: `Started generating descriptions for ${data.total} stations`,
      });
    },
    onError: (error: any) => {
      toast({
        title: "Failed to Start",
        description: error.message || "Failed to start bulk AI generation.",
        variant: "destructive",
      });
    },
  });

  // Per-language AI description coverage (14 universal languages). Fetched only
  // when the coverage dialog is open so we don't run 14 countDocuments scans on
  // every page load.
  const { data: coverageData, isFetching: coverageFetching, error: coverageError, refetch: refetchCoverage } = useQuery<{
    totalStations: number;
    indexableStations: number;
    languages: { language: string; withFull: number; withMeta: number; missingFull: number; pctFull: number; complete?: number; missingEither?: number; pctComplete?: number }[];
    generatedAt: string;
  }>({
    queryKey: ['/api/admin/stations/description-coverage'],
    queryFn: async ({ signal }) => {
      const controller = new AbortController();
      const abort = () => controller.abort();
      signal.addEventListener('abort', abort, { once: true });
      if (signal.aborted) abort();
      const timeout = setTimeout(abort, 45_000);
      try {
        const response = await apiFetch('/api/admin/stations/description-coverage', { signal: controller.signal });
        if (!response.ok) throw new Error('Failed to load coverage');
        return await response.json();
      } finally {
        clearTimeout(timeout);
        signal.removeEventListener('abort', abort);
      }
    },
    enabled: showCoverageDialog,
    retry: false,
  });

  // Track progress for the bulk tag re-check job over SSE. The server
  // keeps an in-memory job record updated by the hydration sweep and
  // pushes snapshots; we close the stream once it transitions to
  // completed/failed and surface a toast (once per jobId) so the
  // admin can see the outcome without refreshing the page.
  const [isCancellingRecheck, setIsCancellingRecheck] = useState(false);
  type RecheckTagsJobSnapshot = {
    jobId: string;
    status: 'running' | 'completed' | 'failed' | 'cancelled';
    total: number;
    processed: number;
    hydrated: number;
    emptyUpstream: number;
    failed: number;
    cleared: number;
    matched: number;
    scope?: string;
    error?: string;
    cancelRequested?: boolean;
    cancellable?: boolean;
  };
  type RecheckTagsJobStatus = {
    success: boolean;
    job?: RecheckTagsJobSnapshot;
  };
  // Live progress over Server-Sent Events instead of a 2s poll. The
  // backend pushes a `snapshot` once on connect, then `progress` per
  // batch, and `done` on terminal status. `not-found` covers the
  // case where the in-memory job map evicted this id (e.g. after a
  // page reload past the 1h TTL) so we can clear the stale indicator.
  const [recheckTagsJobStatus, setRecheckTagsJobStatus] = useState<
    RecheckTagsJobStatus | undefined
  >(undefined);
  useEffect(() => {
    if (!recheckTagsJobId) {
      setRecheckTagsJobStatus(undefined);
      return;
    }
    // Reset to undefined on a new id so downstream effects don't fire
    // with the previous job's terminal snapshot.
    setRecheckTagsJobStatus(undefined);

    const url = `/api/admin/stations/recheck-tags-job-stream/${recheckTagsJobId}`;
    const es = new EventSource(url, { withCredentials: true });
    const applyJob = (raw: string) => {
      try {
        const job = JSON.parse(raw) as RecheckTagsJobSnapshot;
        setRecheckTagsJobStatus({ success: true, job });
      } catch {
        // ignore malformed event
      }
    };
    es.addEventListener('snapshot', (ev) =>
      applyJob((ev as MessageEvent).data),
    );
    es.addEventListener('progress', (ev) =>
      applyJob((ev as MessageEvent).data),
    );
    es.addEventListener('done', (ev) => {
      applyJob((ev as MessageEvent).data);
      es.close();
    });
    es.addEventListener('not-found', () => {
      setRecheckTagsJobStatus({ success: false });
      es.close();
    });
    return () => {
      es.close();
    };
  }, [recheckTagsJobId]);

  // While the background recheck job is running, invalidate the
  // tagless/cooldown summary each time a progress event arrives so
  // the header badge shrinks in real time instead of waiting for the
  // job to complete or for a manual refresh.
  const recheckProgressRef = useRef<{ jobId: string; processed: number } | null>(null);
  useEffect(() => {
    const job = recheckTagsJobStatus?.job;
    if (!job || job.status !== 'running') {
      recheckProgressRef.current = null;
      return;
    }
    const last = recheckProgressRef.current;
    if (last && last.jobId === job.jobId && last.processed === job.processed) {
      return;
    }
    recheckProgressRef.current = { jobId: job.jobId, processed: job.processed };
    queryClient.invalidateQueries({
      queryKey: ['/api/admin/stations/tags-status-summary'],
    });
  }, [recheckTagsJobStatus, queryClient]);

  useEffect(() => {
    if (!recheckTagsJobId) return;
    if (recheckTagsJobStatus === undefined) return;
    const job = recheckTagsJobStatus?.job;
    if (!job) {
      // Server has no record of this job (likely expired after a reload).
      // Drop the persisted id so the indicator clears gracefully.
      if (recheckTagsJobStatus && recheckTagsJobStatus.success === false) {
        setRecheckTagsJobId(null);
      }
      return;
    }
    if (job.status === 'running') return;
    if (recheckJobCompletedRef.current.has(job.jobId)) return;
    recheckJobCompletedRef.current.add(job.jobId);
    if (job.status === 'completed') {
      toast({
        title: 'Tag re-check complete',
        description: `Processed ${job.processed}/${job.total}: ${job.hydrated} hydrated, ${job.emptyUpstream} empty upstream, ${job.failed} failed.`,
      });
    } else if (job.status === 'cancelled') {
      toast({
        title: 'Tag re-check cancelled',
        description: `Stopped after ${job.processed}/${job.total}: ${job.hydrated} hydrated, ${job.emptyUpstream} empty upstream, ${job.failed} failed.`,
      });
    } else {
      toast({
        title: 'Tag re-check failed',
        description: job.error || 'Background hydration job failed.',
        variant: 'destructive',
      });
    }
    queryClient.invalidateQueries({ queryKey: ['/api/admin/stations'] });
    queryClient.invalidateQueries({
      queryKey: ['/api/admin/stations/tags-status-summary'],
    });
    // Keep the jobId for a short moment so the indicator can show the
    // final counts; clearing it immediately would hide the summary.
    const timer = setTimeout(() => setRecheckTagsJobId(null), 5000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recheckTagsJobStatus, recheckTagsJobId]);

  // Handle AI generation start
  const handleStartBulkAi = () => {
    if (!selectedLanguages.size || (!selectedStations.size && !filters.country)) {
      toast({ title: 'Choose a scope and languages', description: 'Select at least one station or country and at least one translation language.', variant: 'destructive' });
      return;
    }
    const stationIds = selectedStations.size > 0 ? Array.from(selectedStations) : undefined;
    const countryFilter = selectedStations.size === 0 ? filters.country : undefined; // Use country only if no specific stations selected
    const scope = stationIds ? `${stationIds.length} selected station(s)` : `up to 10 stations in ${countryFilter}`;
    if (!confirm(`Fill missing content for ${scope} in ${selectedLanguages.size} language(s) using gpt-4o-mini? Existing text is preserved. Provider charges may apply. Search, health and other filters do not limit a country batch.`)) return;
    bulkAiMutation.mutate({
      filterByCountry: countryFilter || undefined,
      skipExisting: true,
      limit: stationIds?.length ?? 10,
      selectedStationIds: stationIds,
      languages: Array.from(selectedLanguages)
    });
  };

  // Handle refresh of skipped stations
  const handleRefreshSkipped = async () => {
    try {
      const response = await apiFetch('/api/admin/stations/clear-skipped-flags', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' }
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Failed to clear skip flags');
      }

      const data = await response.json();
      toast({
        title: "Skip Flags Cleared",
        description: `Cleared flags for ${data.clearedCount} stations. Starting regeneration...`
      });

      // Start bulk generation after clearing flags
      setTimeout(() => {
        handleStartBulkAi();
      }, 500);
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message || "Failed to clear skip flags",
        variant: "destructive"
      });
    }
  };

  // Handle fix missing English descriptions
  const handleFixMissingEnglish = async () => {
    try {
      // Explicit bounded English-only scope; this action must not unexpectedly
      // launch translations for thirteen additional languages.
      const stationIds = selectedStations.size > 0 ? Array.from(selectedStations) : undefined;
      if (!confirm(`Fill missing English content for ${stationIds ? `${stationIds.length} selected station(s)` : 'up to 10 matching stations'} using gpt-4o-mini? Existing text is preserved. Provider charges may apply.`)) return;
      
      const response = await apiFetch('/api/admin/stations/fix-missing-english', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ selectedStationIds: stationIds, languages: ['en'], limit: stationIds?.length ?? 10 })
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || error.message || 'Failed to start fix job');
      }

      const data = await response.json();
      
      if (!data.success) {
        toast({
          title: "No Stations to Fix",
          description: data.message || "All stations already have English descriptions.",
        });
        return;
      }
      
      setBulkAiJobId(data.jobId);
      setShowAiDialog(true);
      toast({
        title: "Fix English Started",
        description: `Started fixing English descriptions for ${data.total} station${data.total !== 1 ? 's' : ''}`
      });
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message || "Failed to start fix job",
        variant: "destructive"
      });
    }
  };

  // Handle fix translated station names - detect and regenerate
  const [translatedNamesData, setTranslatedNamesData] = useState<{ total: number; stations: any[] } | null>(null);
  const [showTranslatedNamesDialog, setShowTranslatedNamesDialog] = useState(false);
  const [isDetectingTranslated, setIsDetectingTranslated] = useState(false);

  const handleDetectTranslatedNames = async () => {
    setIsDetectingTranslated(true);
    try {
      const response = await apiFetch('/api/admin/stations/detect-translated-names?limit=1000', {
        credentials: 'include'
      });
      
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Failed to detect translated names');
      }
      
      const data = await response.json();
      setTranslatedNamesData(data);
      setShowTranslatedNamesDialog(true);
      
      if (data.total === 0) {
        toast({
          title: "No Issues Found",
          description: "All station names are properly preserved in descriptions.",
        });
      } else {
        toast({
          title: "Issues Detected",
          description: `Found ${data.total} stations with translated/missing station names.`,
        });
      }
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message || "Failed to detect translated names",
        variant: "destructive"
      });
    } finally {
      setIsDetectingTranslated(false);
    }
  };

  const handleFixTranslatedNames = async (stationIds: string[]) => {
    // Close detection dialog immediately
    setShowTranslatedNamesDialog(false);
    
    try {
      const response = await apiFetch('/api/admin/stations/fix-translated-names', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          stationIds, 
          languages: Array.from(selectedLanguages) 
        })
      });
      
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Failed to start fix job');
      }
      
      const data = await response.json();
      
      // Open progress dialog immediately after getting job ID
      setBulkAiJobId(data.jobId);
      setShowAiDialog(true);
      
      toast({
        title: "Fix Started",
        description: `Started regenerating descriptions for ${data.total} stations from their native language.`,
      });
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message || "Failed to start fix job",
        variant: "destructive"
      });
    }
  };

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

  const handleEditStation = async (station: any) => {
    // Edit button clicked for station
    try {
      // Fetch fresh station data to ensure we have latest descriptions
      const response = await apiFetch(`/api/admin/stations/${station._id}`, {
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' }
      });
      
      if (response.ok) {
        const freshStation = await response.json();
        setEditingStation(freshStation);
      } else {
        // Fallback to passed station if fetch fails
        setEditingStation(station);
      }
    } catch (error) {
      // Fallback to passed station if fetch fails
      setEditingStation(station);
    }
    setIsFormOpen(true);
  };

  const handleDeleteStation = (station: any) => {
    if (confirm(`Are you sure you want to delete "${station.name}"?`)) {
      deleteMutation.mutate(station._id || station.id);
    }
  };

  const handleGenerateAiDescription = (station: any) => {
    if (aiJobStatus?.status === 'running') {
      setShowAiDialog(true);
      return;
    }
    // Open an explicit preflight; the previous dialog had no controls without a job ID.
    setBulkAiJobId(null);
    setSelectedStations(new Set([station._id]));
    setShowAiDialog(true);
    setGeneratingStationName(station.name);
  };

  const handleTranslateDescriptions = async (station: any) => {
    if (!station?.descriptions || Object.keys(station.descriptions).length === 0) {
      toast({
        title: "No Description",
        description: "Generate a description first before translating",
        variant: "destructive"
      });
      return;
    }

    // Translation is part of the existing reviewed AI job, not a synchronous
    // endpoint. Keep the selected station and let the admin confirm languages.
    handleGenerateAiDescription(station);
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

  const handleBulkRecheckTags = async () => {
    const ids = Array.from(selectedStations);
    const country = ids.length === 0 ? filters.country : undefined;
    if (ids.length === 0 && !country) {
      toast({
        title: 'Nothing to re-check',
        description: 'Select stations or pick a country filter first.',
        variant: 'destructive',
      });
      return;
    }
    const scope =
      ids.length > 0
        ? `${ids.length} selected station${ids.length === 1 ? '' : 's'}`
        : `country ${country}`;
    if (!confirm(`Re-check tags from Radio-Browser for ${scope}?`)) return;
    setIsBulkRecheckingTags(true);
    try {
      const response = await apiFetch('/api/admin/stations/recheck-tags-bulk', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stationIds: ids.length > 0 ? ids : undefined,
          countryCode: country || undefined,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || data?.success === false) {
        throw new Error(data?.error || 'Failed to start bulk re-check');
      }
      toast({
        title: 'Tag re-check started',
        description: `Cleared cooldown for ${data.cleared ?? 0} station(s); hydration running in the background.`,
      });
      if (data.jobId) {
        recheckJobCompletedRef.current.delete(data.jobId);
        setRecheckTagsJobId(data.jobId);
      }
      queryClient.invalidateQueries({ queryKey: ['/api/admin/stations'] });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/stations/tags-status-summary'] });
    } catch (error: any) {
      toast({
        title: 'Bulk re-check failed',
        description: error?.message || 'Failed to start bulk re-check',
        variant: 'destructive',
      });
    } finally {
      setIsBulkRecheckingTags(false);
    }
  };

  const handleBulkRecheckAllStuck = async () => {
    if (
      filters.tagsStatus !== 'empty-cooldown' &&
      filters.tagsStatus !== 'never-checked'
    )
      return;
    const scopeBits: string[] = [];
    if (filters.country) scopeBits.push(`country ${filters.country}`);
    if (filters.language) scopeBits.push(`language ${filters.language}`);
    if (filters.genre) scopeBits.push(`genre ${filters.genre}`);
    if (debouncedSearch) scopeBits.push(`search "${debouncedSearch}"`);
    const scope = scopeBits.length > 0 ? ` (${scopeBits.join(', ')})` : '';
    const bucketLabel =
      filters.tagsStatus === 'empty-cooldown'
        ? 'stuck on the empty-tags cooldown'
        : 'tagless and never re-checked';
    if (
      !confirm(
        `Re-check tags from Radio-Browser for EVERY station ${bucketLabel}${scope}? This may take a while.`,
      )
    )
      return;
    setIsBulkRecheckingTags(true);
    try {
      const response = await apiFetch('/api/admin/stations/recheck-tags-bulk', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tagsStatus: filters.tagsStatus,
          countryCode: filters.country || undefined,
          language: filters.language || undefined,
          genre: filters.genre || undefined,
          search: debouncedSearch || undefined,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || data?.success === false) {
        throw new Error(data?.error || 'Failed to start bulk re-check');
      }
      toast({
        title: 'Tag re-check started',
        description:
          filters.tagsStatus === 'empty-cooldown'
            ? `Cleared cooldown for ${data.cleared ?? 0} station(s) (${data.matched ?? 0} matched); hydration running in the background.`
            : `Queued ${data.cleared ?? 0} never-checked station(s) (${data.matched ?? 0} matched); hydration running in the background.`,
      });
      if (data.jobId) {
        recheckJobCompletedRef.current.delete(data.jobId);
        setRecheckTagsJobId(data.jobId);
      }
      queryClient.invalidateQueries({ queryKey: ['/api/admin/stations'] });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/stations/tags-status-summary'] });
    } catch (error: any) {
      toast({
        title: 'Bulk re-check failed',
        description: error?.message || 'Failed to start bulk re-check',
        variant: 'destructive',
      });
    } finally {
      setIsBulkRecheckingTags(false);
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

  const handleSync = async () => {
    try {
      await api.forceSync();
      toast({
        title: "Sync Started",
        description: "Station synchronization has been started.",
      });
      setTimeout(() => refetch(), 2000);
    } catch (error) {
      toast({
        title: "Sync Failed",
        description: "Failed to start synchronization.",
        variant: "destructive",
      });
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
      {/* AI Generation Progress Indicator */}
      {generatingStationId && (
        <div className="mb-4 p-4 bg-gradient-to-r from-purple-50 to-pink-50 border border-purple-200 rounded-lg shadow-md">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-3">
              <div className="animate-spin">✨</div>
              <div>
                <p className="font-semibold text-purple-900">AI Description Generation in Progress</p>
                <p className="text-sm text-purple-700">Station: <span className="font-medium">{generatingStationName}</span></p>
              </div>
            </div>
          </div>
          <Progress value={50} className="h-2" />
          <p className="text-xs text-purple-600 mt-2">This may take 10-30 seconds...</p>
        </div>
      )}
      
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
          <details className="group rounded-lg border border-border bg-muted/20 px-3 py-1.5" data-testid="station-maintenance-tools">
            <summary className="cursor-pointer text-sm font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4">Maintenance &amp; translation tools <span className="ml-1 hidden font-normal text-muted-foreground sm:inline">· optional bulk operations</span></summary>
            <p className="mt-3 text-xs leading-relaxed text-muted-foreground">Bulk AI repair checks the entire eligible catalogue in all 14 languages. Other bulk tools use their stated selection or country scope. AI generation may incur provider charges.</p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <AdminDescriptionRepair busy={bulkAiMutation.isPending || aiJobStatus?.status === 'running'} onStarted={jobId => { setBulkAiJobId(jobId); setShowAiDialog(true); }} />
              <AdminSelectedDescriptionRepair busy={bulkAiMutation.isPending || aiJobStatus?.status === 'running'} onStarted={jobId => { setBulkAiJobId(jobId); setShowAiDialog(true); }} />
              <NeverCheckedTagsBadge
                onClick={() => {
                  setShowDuplicates(false);
                  setShowBlacklisted(false);
                  handleFilterChange('tagsStatus', 'never-checked');
                }}
              />
              <Button variant="outline" onClick={handleSync} className="w-full sm:w-auto">
                <RefreshCw className="w-4 h-4 mr-2" />
                Sync Now
              </Button>
              <Button 
                variant="outline"
                onClick={handleStartBulkAi}
                disabled={bulkAiMutation.isPending || aiJobStatus?.status === 'running' || !selectedLanguages.size || (selectedStations.size === 0 && !filters.country)}
                className="w-full sm:w-auto bg-gradient-to-r from-purple-500 to-pink-500 hover:from-purple-600 hover:to-pink-600 text-white border-0"
                data-testid="button-bulk-ai-generate"
                title={selectedStations.size > 0 ? `Generate for ${selectedStations.size} selected stations` : filters.country ? `Generate for ${filters.country}` : 'Select a country or stations first'}
              >
                <Sparkles className="w-4 h-4 mr-2" />
                {aiJobStatus?.status === 'running' ? 'AI Generating...' : selectedStations.size > 0 ? `Bulk AI (${selectedStations.size})` : 'Bulk AI Descriptions'}
              </Button>
              <Button
                variant="outline"
                onClick={handleRefreshSkipped}
                disabled={bulkAiMutation.isPending || aiJobStatus?.status === 'running'}
                className="w-full sm:w-auto"
                title="Clear previously skipped stations and regenerate their descriptions"
                data-testid="button-refresh-skipped"
              >
                <RefreshCw className="w-4 h-4 mr-2" />
                Refresh Skipped
              </Button>
              <Button
                variant="outline"
                onClick={() => setShowCoverageDialog(true)}
                className="w-full sm:w-auto"
                title="Show per-language description coverage across all 14 universal languages"
                data-testid="button-description-coverage"
              >
                <Database className="w-4 h-4 mr-2" />
                Coverage
              </Button>
              <Button 
                variant="outline"
                onClick={handleFixMissingEnglish}
                disabled={bulkAiMutation.isPending || aiJobStatus?.status === 'running'}
                className="w-full sm:w-auto bg-gradient-to-r from-blue-500 to-cyan-500 hover:from-blue-600 hover:to-cyan-600 text-white border-0"
                title={selectedStations.size > 0 ? `Fix English for ${selectedStations.size} selected station(s)` : "Fill missing English full/meta content for up to 10 stations"}
                data-testid="button-fix-missing-english"
              >
                <Sparkles className="w-4 h-4 mr-2" />
                {selectedStations.size > 0 ? `Fix EN (${selectedStations.size})` : 'Fix Missing EN'}
              </Button>
              <Button 
                variant="outline"
                onClick={handleDetectTranslatedNames}
                disabled={bulkAiMutation.isPending || aiJobStatus?.status === 'running' || isDetectingTranslated}
                className="w-full sm:w-auto bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-600 hover:to-amber-600 text-white border-0"
                title="Find stations where station names were translated instead of preserved"
                data-testid="button-detect-translated-names"
              >
                <AlertTriangle className="w-4 h-4 mr-2" />
                {isDetectingTranslated ? 'Scanning...' : 'Fix Translated Names'}
              </Button>
              <Button
                variant="outline"
                onClick={handleBulkRecheckTags}
                disabled={isBulkRecheckingTags || (selectedStations.size === 0 && !filters.country)}
                className="w-full sm:w-auto bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 text-white border-0"
                title={
                  selectedStations.size > 0
                    ? `Re-check tags from Radio-Browser for ${selectedStations.size} selected station(s)`
                    : filters.country
                      ? `Re-check tags from Radio-Browser for empty-tag stations in ${filters.country}`
                      : 'Select stations or pick a country first'
                }
                data-testid="button-bulk-recheck-tags"
              >
                <Tag className="w-4 h-4 mr-2" />
                {isBulkRecheckingTags
                  ? 'Re-checking...'
                  : selectedStations.size > 0
                    ? `Re-check Tags (${selectedStations.size})`
                    : 'Re-check Tags'}
              </Button>
              {(filters.tagsStatus === 'empty-cooldown' ||
                filters.tagsStatus === 'never-checked') && (
                <Button
                  variant="outline"
                  onClick={handleBulkRecheckAllStuck}
                  disabled={isBulkRecheckingTags}
                  className="w-full sm:w-auto bg-gradient-to-r from-rose-500 to-pink-500 hover:from-rose-600 hover:to-pink-600 text-white border-0"
                  title={
                    filters.tagsStatus === 'empty-cooldown'
                      ? 'Re-check tags for every station currently stuck on the empty-tags cooldown (matches the active filter, not just this page)'
                      : 'Re-check tags for every tagless station that has never been re-checked (matches the active filter, not just this page)'
                  }
                  data-testid="button-bulk-recheck-all-stuck"
                >
                  <Tag className="w-4 h-4 mr-2" />
                  {isBulkRecheckingTags
                    ? 'Re-checking...'
                    : filters.tagsStatus === 'empty-cooldown'
                      ? 'Re-check All Stuck'
                      : 'Re-check All Never-Checked'}
                </Button>
              )}
              {recheckTagsJobStatus?.job && (
                <div
                  className="w-full sm:w-auto flex items-center gap-2 rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:border-emerald-700 dark:bg-emerald-950 dark:text-emerald-100"
                  data-testid="recheck-tags-progress"
                  title={recheckTagsJobStatus.job.scope}
                >
                  <Tag className="w-4 h-4" />
                  {recheckTagsJobStatus.job.status === 'running' ? (
                    <span>
                      Re-check in progress: {recheckTagsJobStatus.job.processed}/
                      {recheckTagsJobStatus.job.total || '?'}
                      {recheckTagsJobStatus.job.total > 0 &&
                        ` (${Math.floor(
                          (recheckTagsJobStatus.job.processed /
                            recheckTagsJobStatus.job.total) *
                            100,
                        )}%)`}
                    </span>
                  ) : recheckTagsJobStatus.job.status === 'completed' ? (
                    <span>
                      Re-check done: {recheckTagsJobStatus.job.hydrated} hydrated,{' '}
                      {recheckTagsJobStatus.job.emptyUpstream} empty,{' '}
                      {recheckTagsJobStatus.job.failed} failed (of{' '}
                      {recheckTagsJobStatus.job.processed})
                    </span>
                  ) : recheckTagsJobStatus.job.status === 'cancelled' ? (
                    <span>
                      Re-check cancelled: stopped after{' '}
                      {recheckTagsJobStatus.job.processed}/
                      {recheckTagsJobStatus.job.total || '?'} ({' '}
                      {recheckTagsJobStatus.job.hydrated} hydrated,{' '}
                      {recheckTagsJobStatus.job.emptyUpstream} empty,{' '}
                      {recheckTagsJobStatus.job.failed} failed)
                    </span>
                  ) : (
                    <span>
                      Re-check failed:{' '}
                      {recheckTagsJobStatus.job.error || 'unknown error'}
                    </span>
                  )}
                  {recheckTagsJobStatus.job.status === 'running' &&
                    recheckTagsJobStatus.job.cancellable && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="ml-2 h-7 px-2 text-xs"
                        disabled={
                          isCancellingRecheck ||
                          recheckTagsJobStatus.job.cancelRequested
                        }
                        data-testid="button-cancel-recheck-tags"
                        onClick={async () => {
                          if (!recheckTagsJobId) return;
                          setIsCancellingRecheck(true);
                          try {
                            const resp = await apiFetch(
                              `/api/admin/stations/recheck-tags-job-cancel/${recheckTagsJobId}`,
                              {
                                method: 'POST',
                                credentials: 'include',
                              },
                            );
                            if (!resp.ok) {
                              const body = await resp.json().catch(() => ({}));
                              throw new Error(
                                body.error || 'Failed to cancel re-check',
                              );
                            }
                            toast({
                              title: 'Cancellation requested',
                              description:
                                'The re-check will stop after the current batch.',
                            });
                            // The SSE stream will push the updated
                            // cancelRequested flag automatically; no
                            // query invalidation needed here.
                          } catch (err: any) {
                            toast({
                              title: 'Cancel failed',
                              description: err?.message || 'Could not cancel job',
                              variant: 'destructive',
                            });
                          } finally {
                            setIsCancellingRecheck(false);
                          }
                        }}
                      >
                        {recheckTagsJobStatus.job.cancelRequested
                          ? 'Cancelling…'
                          : 'Cancel'}
                      </Button>
                    )}
                </div>
              )}
              {aiJobStatus?.status === 'running' && (
                <Button 
                  variant="default"
                  onClick={() => setShowAiDialog(true)}
                  className="w-full sm:w-auto bg-gradient-to-r from-purple-500 to-pink-500 hover:from-purple-600 hover:to-pink-600 text-white border-0"
                  title="Show job progress details"
                  data-testid="button-show-job-status"
                >
                  <Sparkles className="w-4 h-4 mr-2" />
                  Show Job Status
                </Button>
              )}
            </div>

          {/* Language Selector for AI Translation */}
          <div className="mt-4 pt-4 border-t border-gray-200">
            <p className="text-sm font-semibold text-gray-700 mb-3">AI Translation Languages:</p>
            <div className="flex flex-wrap gap-2">
              {[
                { code: 'en', name: 'English' },
                { code: 'es', name: 'Spanish' },
                { code: 'fr', name: 'French' },
                { code: 'de', name: 'German' },
                { code: 'pt', name: 'Portuguese' },
                { code: 'it', name: 'Italian' },
                { code: 'ru', name: 'Russian' },
                { code: 'ar', name: 'Arabic' },
                { code: 'zh', name: 'Chinese' },
                { code: 'tr', name: 'Turkish' },
                { code: 'ja', name: 'Japanese' },
                { code: 'ko', name: 'Korean' },
                { code: 'hi', name: 'Hindi' },
                { code: 'he', name: 'Hebrew' },
              ].map(lang => (
                <Button
                  key={lang.code}
                  size="sm"
                  variant={selectedLanguages.has(lang.code) ? 'default' : 'outline'}
                  onClick={() => {
                    const newLangs = new Set(selectedLanguages);
                    if (newLangs.has(lang.code)) {
                      newLangs.delete(lang.code);
                    } else {
                      newLangs.add(lang.code);
                    }
                    setSelectedLanguages(newLangs);
                  }}
                  aria-pressed={selectedLanguages.has(lang.code)}
                  data-testid={`button-language-${lang.code}`}
                >
                  {lang.name}
                </Button>
              ))}
            </div>
            <p className="text-xs text-gray-500 mt-2">
              {selectedLanguages.size} language{selectedLanguages.size !== 1 ? 's' : ''} selected
              {selectedStations.size > 0 && (
                <span>, {selectedStations.size} station{selectedStations.size !== 1 ? 's' : ''} selected</span>
              )}
              <span> · Charges depend on the provider model, text length and actual job scope.</span>
            </p>
          </div>
          </details>
        </CardHeader>

        {selectedStations.size > 0 && (
          <div className="mx-4 sm:mx-6 mb-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-sm">
            <span className="text-blue-900">
              <strong>{selectedStations.size}</strong> station{selectedStations.size !== 1 ? 's' : ''} selected across all filters. You can change country/filters to add more — your selection is preserved.
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setSelectedStations(new Set())}
              data-testid="button-clear-selection"
            >
              Clear selection
            </Button>
          </div>
        )}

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
              onGenerateAi={handleGenerateAiDescription}
              onTranslate={handleTranslateDescriptions}
              onRecheckTags={handleRecheckStationTags}
              onSort={handleSort}
              sortBy={filters.sortBy || 'name'}
              sortOrder={filters.sortOrder || 'asc'}
              generatingStationId={generatingStationId}
              recheckingTagsStationId={recheckingTagsStationId}
              selectedStations={selectedStations}
              onSelectedStationsChange={setSelectedStations}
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

      {/* Per-Language Description Coverage Dialog */}
      <Dialog open={showCoverageDialog} onOpenChange={setShowCoverageDialog}>
        <DialogContent className="sm:max-w-lg bg-white">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Database className="w-5 h-5 text-blue-500" />
              Description coverage
            </DialogTitle>
            <DialogDescription>
              How many stations have a full + meta description in each of the 14 universal languages.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            {coverageData && (
              <div className="text-sm text-gray-600">
                Total stations: <strong>{coverageData.totalStations.toLocaleString()}</strong>
                {' · '}Without an explicit noindex flag: <strong>{coverageData.indexableStations.toLocaleString()}</strong>
              </div>
            )}

            {coverageFetching ? (
              <div className="flex items-center justify-center py-8 text-gray-500">
                <RefreshCw className="w-5 h-5 animate-spin mr-2" /> Computing coverage…
              </div>
            ) : coverageError ? (
              <p role="alert" className="py-6 text-sm text-destructive">Coverage could not be loaded. This is not a zero count. Retry to get current database totals; no content was changed.</p>
            ) : coverageData ? (
              <div className="max-h-[50vh] overflow-y-auto">
                <table className="w-full text-sm">
                  <thead className="text-left text-gray-500 border-b">
                    <tr>
                      <th className="py-1.5 pr-2">Lang</th>
                      <th className="py-1.5 pr-2 text-right">Full</th>
                      <th className="py-1.5 pr-2 text-right">Meta</th>
                      <th className="py-1.5 pr-2 text-right">Incomplete</th>
                      <th className="py-1.5 pl-2 text-right">%</th>
                    </tr>
                  </thead>
                  <tbody>
                    {coverageData.languages.map((l) => (
                      <tr key={l.language} className="border-b last:border-0">
                        <td className="py-1.5 pr-2 font-mono uppercase">{l.language}</td>
                        <td className="py-1.5 pr-2 text-right">{l.withFull.toLocaleString()}</td>
                        <td className="py-1.5 pr-2 text-right">{l.withMeta.toLocaleString()}</td>
                        <td className="py-1.5 pr-2 text-right text-amber-600">{(l.missingEither ?? l.missingFull).toLocaleString()}</td>
                        <td className={`py-1.5 pl-2 text-right font-semibold ${(l.pctComplete ?? l.pctFull) >= 95 ? 'text-green-600' : (l.pctComplete ?? l.pctFull) >= 70 ? 'text-amber-600' : 'text-red-600'}`}>
                          {l.pctComplete ?? l.pctFull}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="py-8 text-center text-gray-500 text-sm">No coverage data.</div>
            )}

            <div className="flex justify-between items-center pt-2">
              <span className="text-xs text-gray-400">
                {coverageData ? `Generated ${new Date(coverageData.generatedAt).toLocaleTimeString()}` : ''}
              </span>
              <Button variant="outline" size="sm" onClick={() => refetchCoverage()} disabled={coverageFetching}>
                <RefreshCw className={`w-4 h-4 mr-2 ${coverageFetching ? 'animate-spin' : ''}`} />
                Refresh
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* AI Generation Progress Dialog */}
      <Dialog open={showAiDialog} onOpenChange={setShowAiDialog}>
        <DialogContent className="sm:max-w-md bg-white">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-purple-500" />
              AI Description Generation
            </DialogTitle>
            <DialogDescription>
              {expiredJobId ? 'The saved job progress is no longer available.' : !bulkAiJobId ? 'Choose languages and review the scope before starting.' : aiJobStatus?.status === 'completed'
                ? aiJobStatus.publishStatus === 'failed' ? 'Descriptions processed; sitemap refresh needs attention.' : aiJobStatus.failed > 0 ? `Processing finished with ${aiJobStatus.failed} failed station(s). Review the errors below.` : 'AI generation completed successfully!'
                : aiJobStatus?.status === 'failed'
                ? 'AI generation failed'
                : 'Generating custom AI descriptions for your stations...'}
            </DialogDescription>
          </DialogHeader>
          
          <div className="space-y-4">
            {expiredJobId && <div className="space-y-3"><p role="status" className="text-sm text-muted-foreground">This saved AI job no longer exists on the server. Its progress record may have expired or been cleared by a restart. Polling has stopped; saved station content has not been deleted and no new generation has started.</p><Button type="button" className="w-full" onClick={() => { setBulkAiJobId(null); setShowAiDialog(false); }}>Close expired job</Button></div>}
            {!bulkAiJobId && !expiredJobId && <div className="space-y-4">
              <p className="text-sm">Prepare content for <strong>{generatingStationName || `${selectedStations.size} selected station(s)`}</strong>. No generation has started.</p>
              <fieldset><legend className="mb-2 text-sm font-medium">Translation languages</legend><div className="grid grid-cols-4 gap-2">
                {['en', 'es', 'fr', 'de', 'pt', 'it', 'ru', 'ar', 'zh', 'tr', 'ja', 'ko', 'hi', 'he'].map(language => <label key={language} className="flex items-center gap-2 rounded border border-border px-2 py-2 text-xs uppercase">
                  <Checkbox checked={selectedLanguages.has(language)} onCheckedChange={checked => setSelectedLanguages(previous => { const next = new Set(previous); if (checked === true) next.add(language); else next.delete(language); return next; })} />{language}
                </label>)}
              </div></fieldset>
              <p className="text-xs text-muted-foreground">Existing content is preserved by the skip-existing job policy. Provider charges may apply.</p>
              <Button type="button" className="w-full" disabled={!selectedLanguages.size || !selectedStations.size || bulkAiMutation.isPending} onClick={handleStartBulkAi}>{bulkAiMutation.isPending ? 'Starting…' : 'Review and start generation'}</Button>
            </div>}
            {bulkAiJobId && aiJobLoading && <p role="status" className="text-sm text-muted-foreground">Loading job status…</p>}
            {bulkAiJobId && aiJobError && <div className="space-y-3"><p role="alert" className="text-sm text-destructive">Job status could not load. No new job has been started.</p><Button variant="outline" onClick={() => refetchAiJob()}>Retry status</Button><Button variant="ghost" onClick={() => { setBulkAiJobId(null); setShowAiDialog(false); }}>Dismiss saved job</Button></div>}
            {aiJobStatus && (
              <>
                <div>
                  <div className="flex items-center justify-between text-sm mb-2">
                    <span className="text-gray-600">Progress</span>
                    <span className="font-medium">
                      {aiJobStatus.processed} / {aiJobStatus.total}
                    </span>
                  </div>
                  <Progress 
                    value={aiJobStatus.total > 0 ? Math.min(100, (aiJobStatus.processed / aiJobStatus.total) * 100) : 0}
                    className="h-2"
                  />
                </div>

                {/* Stats with Tabs for Details */}
                <Tabs defaultValue="successful" className="w-full">
                  <TabsList className="grid w-full grid-cols-3 mb-4">
                    <TabsTrigger value="successful" data-testid="stats-successful" className="flex flex-col items-center gap-1">
                      <div className="text-lg font-bold text-green-600">{aiJobStatus.successful}</div>
                      <div className="text-xs">Successful</div>
                    </TabsTrigger>
                    <TabsTrigger value="failed" data-testid="stats-failed" className="flex flex-col items-center gap-1">
                      <div className="text-lg font-bold text-red-600">{aiJobStatus.failed}</div>
                      <div className="text-xs">Failed</div>
                    </TabsTrigger>
                    <TabsTrigger value="skipped" data-testid="stats-skipped" className="flex flex-col items-center gap-1">
                      <div className="text-lg font-bold text-gray-600">{aiJobStatus.skipped}</div>
                      <div className="text-xs">Skipped</div>
                    </TabsTrigger>
                  </TabsList>

                  {/* Successful Stations Tab */}
                  <TabsContent value="successful" className="space-y-2 max-h-64 overflow-y-auto">
                    {(aiJobStatus as any).successfulStations && (aiJobStatus as any).successfulStations.length > 0 ? (
                      (aiJobStatus as any).successfulStations.map((station: any, idx: number) => (
                        <div key={idx} className="p-2 bg-green-50 rounded border border-green-200 text-sm" data-testid={`successful-station-${idx}`}>
                          <div className="font-medium text-green-900">{station.name}</div>
                          <div className="text-xs text-green-700">✅ Translated to: {station.languages.join(', ')}</div>
                        </div>
                      ))
                    ) : (
                      <div className="text-sm text-gray-500">No successful translations yet</div>
                    )}
                  </TabsContent>

                  {/* Failed Stations Tab */}
                  <TabsContent value="failed" className="space-y-2 max-h-64 overflow-y-auto">
                    {(aiJobStatus as any).failedStations && (aiJobStatus as any).failedStations.length > 0 ? (
                      (aiJobStatus as any).failedStations.map((station: any, idx: number) => (
                        <div key={idx} className="p-2 bg-red-50 rounded border border-red-200 text-sm" data-testid={`failed-station-${idx}`}>
                          <div className="font-medium text-red-900">{station.name}</div>
                          <div className="text-xs text-red-700">❌ Error: {station.error}</div>
                        </div>
                      ))
                    ) : (
                      <div className="text-sm text-gray-500">No failed translations</div>
                    )}
                  </TabsContent>

                  {/* Skipped Stations Tab */}
                  <TabsContent value="skipped" className="space-y-2 max-h-64 overflow-y-auto">
                    {(aiJobStatus as any).skippedStations && (aiJobStatus as any).skippedStations.length > 0 ? (
                      (aiJobStatus as any).skippedStations.map((station: any, idx: number) => (
                        <div key={idx} className="p-2 bg-gray-50 rounded border border-gray-200 text-sm" data-testid={`skipped-station-${idx}`}>
                          <div className="font-medium text-gray-900">{station.name}</div>
                          <div className="text-xs text-gray-600">⏭️ Reason: {station.reason}</div>
                        </div>
                      ))
                    ) : (
                      <div className="text-sm text-gray-500">No skipped stations</div>
                    )}
                  </TabsContent>
                </Tabs>

                {aiJobStatus.status === 'running' && (
                  <div className="space-y-3 p-3 bg-blue-50 rounded-lg border border-blue-200">
                    <div>
                      <div className="text-xs font-semibold text-gray-700 mb-1">Current Station</div>
                      <div className="text-sm font-medium text-gray-900">{aiJobStatus.currentStation || 'Loading...'}</div>
                    </div>
                    
                    {aiJobStatus.currentAction && (
                      <div>
                        <div className="text-xs font-semibold text-gray-700 mb-1">Current Action</div>
                        <div className="text-sm text-gray-900 capitalize">
                          {aiJobStatus.currentAction === 'generating' && '🤖 Generating AI description...'}
                          {aiJobStatus.currentAction === 'translating' && `🌍 Translating to: ${aiJobStatus.currentLanguage || 'processing...'}`}
                          {aiJobStatus.currentAction === 'saving' && `💾 Saving ${aiJobStatus.currentLanguage || '...'}`}
                          {aiJobStatus.currentAction === 'idle' && '⏳ Preparing...'}
                        </div>
                      </div>
                    )}
                    
                    {aiJobStatus.targetLanguages && aiJobStatus.targetLanguages.length > 0 && (
                      <div>
                        <div className="text-xs font-semibold text-gray-700 mb-1">Target Languages ({aiJobStatus.targetLanguages.length})</div>
                        <div className="text-xs text-gray-600 flex flex-wrap gap-1">
                          {aiJobStatus.targetLanguages.map((lang: string) => (
                            <span key={lang} className="bg-white px-2 py-1 rounded border border-gray-200">
                              {lang.toUpperCase()}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
                
                {aiJobStatus.status === 'running' && (
                  <div className="space-y-2">
                    <div className="text-xs text-blue-700 p-2 bg-blue-50 rounded border border-blue-200">
                      ℹ️ <strong>Processing continues in background</strong> even if you close this dialog. You can safely close and come back later to check progress.
                    </div>
                    <Button 
                      variant="destructive"
                      size="sm"
                      className="w-full"
                      onClick={async () => {
                        if (bulkAiJobId) {
                          try {
                            await apiRequest('POST', `/api/admin/stations/description-job/${bulkAiJobId}/cancel`);
                            toast({
                              title: "Job Cancelled",
                              description: "The AI description generation job has been cancelled.",
                            });
                          } catch (error) {
                            toast({
                              title: "Error",
                              description: "Failed to cancel job",
                              variant: "destructive",
                            });
                          }
                        }
                      }}
                      data-testid="button-cancel-ai-job"
                    >
                      Cancel Job
                    </Button>
                  </div>
                )}

                {aiJobStatus.status === 'completed' && (
                  <Button 
                    onClick={() => {
                      setShowAiDialog(false);
                      setBulkAiJobId(null);
                      refetch(); // Refresh station list
                      if (coverageData) refetchCoverage();
                    }}
                    className="w-full"
                  >
                    Done
                  </Button>
                )}

                {aiJobStatus.publishStatus === 'completed' && <p role="status" className="text-sm text-green-700">Sitemaps refreshed with the saved content.</p>}
                {aiJobStatus.publishStatus === 'failed' && <p role="alert" className="rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">{aiJobStatus.error || 'Saved descriptions are retained. Retry the sitemap rebuild from SEO maintenance.'}</p>}

                {aiJobStatus.status === 'failed' && (
                  <div className="text-sm text-red-600 p-3 bg-red-50 rounded">
                    Error: {aiJobStatus.error || 'Unknown error occurred'}
                  </div>
                )}

                {aiJobStatus.status === 'cancelled' && (
                  <div className="space-y-2">
                    <div className="text-sm text-orange-700 p-3 bg-orange-50 rounded border border-orange-200">
                      🛑 Job cancelled. Processed {aiJobStatus.processed || 0} of {aiJobStatus.total || 0} stations before cancellation.
                    </div>
                    <Button 
                      onClick={() => {
                        setShowAiDialog(false);
                        setBulkAiJobId(null);
                        refetch();
                      }}
                      className="w-full"
                      data-testid="button-close-cancelled-job"
                    >
                      Close
                    </Button>
                  </div>
                )}
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Translated Names Detection Dialog */}
      <Dialog open={showTranslatedNamesDialog} onOpenChange={setShowTranslatedNamesDialog}>
        <DialogContent className="sm:max-w-2xl bg-white max-h-[80vh] overflow-hidden flex flex-col">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-orange-500" />
              Stations with Translated Names
            </DialogTitle>
            <DialogDescription>
              These stations have descriptions where the station name was translated instead of preserved.
              Fix will regenerate descriptions from the station's native language.
            </DialogDescription>
          </DialogHeader>
          
          <div className="flex-1 overflow-y-auto space-y-2 pr-2">
            {translatedNamesData?.stations && translatedNamesData.stations.length > 0 ? (
              translatedNamesData.stations.slice(0, 50).map((station: any, idx: number) => (
                <div key={idx} className="p-3 bg-orange-50 rounded border border-orange-200 text-sm">
                  <div className="font-medium text-orange-900">{station.name}</div>
                  <div className="text-xs text-orange-700">
                    Country: {station.country} ({station.countryCode}) | 
                    Issues in: {station.problematicLanguages.join(', ')}
                  </div>
                  <div className="text-xs text-gray-600 mt-1 truncate">
                    {station.sampleIssue}
                  </div>
                </div>
              ))
            ) : (
              <div className="text-sm text-gray-500 text-center py-8">
                No stations with translated names found.
              </div>
            )}
            {translatedNamesData && translatedNamesData.total > 50 && (
              <div className="text-sm text-gray-500 text-center py-2">
                Showing 50 of {translatedNamesData.total} stations
              </div>
            )}
          </div>

          <div className="flex gap-2 pt-4 border-t">
            <Button 
              variant="outline" 
              onClick={() => setShowTranslatedNamesDialog(false)}
              className="flex-1"
            >
              Cancel
            </Button>
            <Button 
              onClick={() => {
                if (translatedNamesData?.stations) {
                  handleFixTranslatedNames(translatedNamesData.stations.map((s: any) => s._id));
                }
              }}
              disabled={!translatedNamesData?.stations || translatedNamesData.stations.length === 0}
              className="flex-1 bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-600 hover:to-amber-600 text-white"
            >
              Fix All ({translatedNamesData?.total || 0} stations)
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <ManualStationMergeDialog review={manualMergeReview} isApplying={manualMergeBusy} error={manualMergeError}
        identityConfirmed={manualIdentityConfirmed} onIdentityChange={setManualIdentityConfirmed}
        onConfirm={() => void applyManualMerge()} onClose={() => setManualMergeReview(null)} />
    </div>
  );
}
