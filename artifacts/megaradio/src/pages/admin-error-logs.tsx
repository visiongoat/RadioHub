import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { RefreshCw, AlertTriangle, CheckCircle, XCircle, Clock, Wifi, Volume2 } from 'lucide-react';
import { apiRequest } from '@/lib/queryClient';

interface ErrorLog {
  _id: string;
  stationId: string;
  stationName: string;
  stationUrl: string;
  errorType: string;
  errorMessage: string;
  errorDetails: {
    errorCode?: number;
    networkState?: number;
    readyState?: number;
    audioProperties?: {
      currentTime?: number;
      volume?: number;
      paused?: boolean;
    };
    browserInfo?: {
      userAgent?: string;
      platform?: string;
      language?: string;
      onLine?: boolean;
    };
    streamAnalysis?: {
      detectedFormat?: string;
      contentType?: string;
      isHLS?: boolean;
    };
  };
  stationMeta?: {
    country?: string;
    codec?: string;
    votes?: number;
  };
  timestamp: string;
  isResolved: boolean;
  resolvedAt?: string | null;
  uniqueUserCount: number;
  totalOccurrences: number;
}

interface ErrorLogsResponse {
  errors: ErrorLog[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    pages: number;
  };
}

const errorLogsPath = '/api/admin/error-logs';
type ErrorLogStatusChange = { resolve: ErrorLog[] } | { reopen: ErrorLog };

export function AdminErrorLogs() {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [errorType, setErrorType] = useState('');
  const [resolved, setResolved] = useState('');
  const [stationSearch, setStationSearch] = useState('');
  const [bulkSelection, setBulkSelection] = useState<ErrorLog[]>([]);

  const { data, isLoading, isFetching, isError, refetch } = useQuery<ErrorLogsResponse>({
    queryKey: [errorLogsPath, page, errorType, resolved, stationSearch],
    queryFn: async ({ signal }) => {
      const params = new URLSearchParams();
      params.set('page', page.toString());
      params.set('limit', '20');
      if (errorType) params.set('errorType', errorType);
      if (resolved) params.set('resolved', resolved);
      if (stationSearch) params.set('stationId', stationSearch);

      const response = await apiRequest('GET', `${errorLogsPath}?${params}`, { signal });
      if (!response.ok) throw new Error('Failed to fetch error logs');
      return response.json();
    },
    staleTime: 30000 // Refresh every 30 seconds
  });

  const updateStatus = useMutation({
    mutationFn: async (change: ErrorLogStatusChange) => {
      if ('reopen' in change) {
        const log = change.reopen;
        const response = await apiRequest('PATCH', `${errorLogsPath}/${encodeURIComponent(log._id)}/reopen`, {
          body: { resolvedAt: log.resolvedAt ?? null },
        });
        const { reopened }: { reopened: boolean } = await response.json();
        return { changed: reopened ? 1 : 0, skipped: reopened ? 0 : 1, action: 'reopened' };
      }

      const entries = change.resolve.map(log => ({ id: log._id, totalOccurrences: log.totalOccurrences }));
      const response = await apiRequest('PATCH', errorLogsPath, { body: { entries } });
      const { resolvedIds }: { resolvedIds: string[] } = await response.json();
      return { changed: resolvedIds.length, skipped: entries.length - resolvedIds.length, action: 'marked resolved' };
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [errorLogsPath] }),
  });
  const unresolvedLogs = data?.errors.filter(log => !log.isResolved) ?? [];
  const statusChangeDisabled = isFetching || isError || updateStatus.isPending;

  const getErrorTypeIcon = (type: string) => {
    switch (type) {
      case 'NETWORK_ERROR': return <Wifi className="w-4 h-4" />;
      case 'CODEC_UNSUPPORTED': return <Volume2 className="w-4 h-4" />;
      case 'CONNECTION_TIMEOUT': return <Clock className="w-4 h-4" />;
      case 'STREAM_UNAVAILABLE': return <XCircle className="w-4 h-4" />;
      default: return <AlertTriangle className="w-4 h-4" />;
    }
  };

  const getErrorTypeBadge = (type: string) => {
    const colors = {
      'NETWORK_ERROR': 'bg-red-100 text-red-800',
      'CODEC_UNSUPPORTED': 'bg-orange-100 text-orange-800',
      'CONNECTION_TIMEOUT': 'bg-yellow-100 text-yellow-800',
      'STREAM_UNAVAILABLE': 'bg-purple-100 text-purple-800',
      'AUDIO_ERROR': 'bg-gray-100 text-gray-800',
      'USER_REPORT': 'bg-pink-100 text-pink-800',
      'CORS_ERROR': 'bg-blue-100 text-blue-800'
    };
    
    return (
      <Badge className={colors[type as keyof typeof colors] || 'bg-gray-100 text-gray-800'}>
        {getErrorTypeIcon(type)}
        <span className="ml-1">{type.replace('_', ' ')}</span>
      </Badge>
    );
  };

  const formatTime = (timestamp: string) => {
    return new Date(timestamp).toLocaleString();
  };

  return (
    <div className="mx-auto w-full max-w-[1600px] px-4 py-5 sm:px-6 sm:py-6 lg:px-8 space-y-5 sm:space-y-6">
      <AlertDialog open={bulkSelection.length > 0} onOpenChange={open => { if (!open) setBulkSelection([]); }}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-3xl font-bold">Error Logs</h1>
            <p className="text-gray-600 mt-2">Monitor client-side playback errors from all users</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {unresolvedLogs.length > 1 && (
              <AlertDialogTrigger asChild>
                <Button onClick={() => setBulkSelection(unresolvedLogs)} disabled={statusChangeDisabled} variant="outline">
                  <CheckCircle className="mr-2 size-4" aria-hidden="true" />
                  Resolve this page ({unresolvedLogs.length})
                </Button>
              </AlertDialogTrigger>
            )}
            <Button onClick={() => refetch()} variant="outline">
              <RefreshCw className="w-4 h-4 mr-2" />
              Refresh
            </Button>
          </div>
        </div>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Resolve {bulkSelection.length} error logs?</AlertDialogTitle>
            <AlertDialogDescription>
              This marks the unresolved logs shown on this page as resolved and keeps their history.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => updateStatus.mutate({ resolve: bulkSelection })}>Mark resolved</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {isError && <Alert variant="destructive"><AlertDescription>Unable to load playback error logs. Refresh to retry.</AlertDescription></Alert>}
      {updateStatus.isError && <Alert variant="destructive"><AlertDescription>Unable to update the error log status. Try again.</AlertDescription></Alert>}
      {updateStatus.isSuccess && (
        <Alert role="status">
          <AlertDescription>
            {updateStatus.data.changed} {updateStatus.data.changed === 1 ? 'log' : 'logs'} {updateStatus.data.action}.
            {updateStatus.data.skipped > 0 && ` ${updateStatus.data.skipped} changed since loading. Review the refreshed list.`}
          </AlertDescription>
        </Alert>
      )}
      {/* Summary Stats */}
      {data && (
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <Card>
            <CardContent className="p-4">
              <div className="flex items-center">
                <AlertTriangle className="w-8 h-8 text-red-500" />
                <div className="ml-3">
                  <p className="text-sm font-medium text-gray-600">Total Errors</p>
                  <p className="text-2xl font-bold">{data.pagination.total}</p>
                </div>
              </div>
            </CardContent>
          </Card>
          
          <Card>
            <CardContent className="p-4">
              <div className="flex items-center">
                <CheckCircle className="w-8 h-8 text-green-500" />
                <div className="ml-3">
                  <p className="text-sm font-medium text-gray-600">Resolved (this page)</p>
                  <p className="text-2xl font-bold">
                    {data.errors.filter(e => e.isResolved).length}
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>
          
          <Card>
            <CardContent className="p-4">
              <div className="flex items-center">
                <XCircle className="w-8 h-8 text-red-500" />
                <div className="ml-3">
                  <p className="text-sm font-medium text-gray-600">Unresolved (this page)</p>
                  <p className="text-2xl font-bold">
                    {unresolvedLogs.length}
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-4">
              <div className="flex items-center">
                <Volume2 className="w-8 h-8 text-blue-500" />
                <div className="ml-3">
                  <p className="text-sm font-medium text-gray-600">Unique Stations (this page)</p>
                  <p className="text-2xl font-bold">
                    {new Set(data.errors.map(e => e.stationId)).size}
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Filters */}
      <Card>
        <CardHeader>
          <CardTitle>Filters</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div>
              <label className="text-sm font-medium">Error Type</label>
              <Select value={errorType || 'all'} onValueChange={value=>{setErrorType(value==='all'?'':value);setPage(1);}}>
                <SelectTrigger>
                  <SelectValue placeholder="All types" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All types</SelectItem>
                  <SelectItem value="NETWORK_ERROR">Network Error</SelectItem>
                  <SelectItem value="CODEC_UNSUPPORTED">Codec Unsupported</SelectItem>
                  <SelectItem value="CONNECTION_TIMEOUT">Connection Timeout</SelectItem>
                  <SelectItem value="STREAM_UNAVAILABLE">Stream Unavailable</SelectItem>
                  <SelectItem value="AUDIO_ERROR">Audio Error</SelectItem>
                  <SelectItem value="USER_REPORT">User Report</SelectItem>
                  <SelectItem value="CORS_ERROR">CORS Error</SelectItem>
                </SelectContent>
              </Select>
            </div>
            
            <div>
              <label className="text-sm font-medium">Status</label>
              <Select value={resolved || 'all'} onValueChange={value=>{setResolved(value==='all'?'':value);setPage(1);}}>
                <SelectTrigger>
                  <SelectValue placeholder="All statuses" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All statuses</SelectItem>
                  <SelectItem value="false">Unresolved</SelectItem>
                  <SelectItem value="true">Resolved</SelectItem>
                </SelectContent>
              </Select>
            </div>
            
            <div>
              <label className="text-sm font-medium">Station Search</label>
              <Input
                value={stationSearch}
                onChange={(e) => {setStationSearch(e.target.value);setPage(1);}}
                placeholder="Station ID"
              />
            </div>
            
            <div className="flex items-end">
              <Button 
                onClick={() => {
                  setErrorType('');
                  setResolved('');
                  setStationSearch('');
                  setPage(1);
                }}
                variant="outline"
                className="w-full"
              >
                Clear Filters
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Error Logs Table */}
      {isLoading ? (
        <Card>
          <CardContent className="p-8 text-center">
            <RefreshCw className="w-8 h-8 animate-spin mx-auto mb-4 text-gray-400" />
            <p className="text-gray-600">Loading error logs...</p>
          </CardContent>
        </Card>
      ) : data?.errors.length === 0 ? (
        <Card>
          <CardContent className="p-8 text-center">
            <CheckCircle className="w-12 h-12 mx-auto mb-4 text-green-400" />
            <p className="text-gray-600">No error logs found with current filters</p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {data?.errors.map((error) => (
            <Card key={error._id} className={`border-l-4 ${error.isResolved ? 'border-l-green-500' : 'border-l-red-500'}`}>
              <CardContent className="p-6">
                <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                  <div className="w-full min-w-0 sm:w-auto sm:flex-1">
                    <div className="flex items-center gap-3 mb-2">
                      {getErrorTypeBadge(error.errorType)}
                      {error.isResolved ? (
                        <Badge className="bg-green-100 text-green-800">
                          <CheckCircle className="w-3 h-3 mr-1" />
                          Resolved
                        </Badge>
                      ) : (
                        <Badge className="bg-red-100 text-red-800">
                          <XCircle className="w-3 h-3 mr-1" />
                          Unresolved
                        </Badge>
                      )}
                    </div>
                    
                    <h3 className="font-semibold text-lg">{error.stationName}</h3>
                    <p className="text-gray-600 mb-2">{error.errorMessage}</p>
                    <p className="text-sm text-gray-500">Station ID: {error.stationId}</p>
                  </div>
                  
                  <div className="flex flex-col items-start gap-2 sm:items-end">
                    <p className="text-sm text-gray-500">{formatTime(error.timestamp)}</p>
                    <div className="flex flex-wrap gap-2 text-sm">
                      <span className="bg-blue-100 text-blue-800 px-2 py-1 rounded">
                        {error.uniqueUserCount} users
                      </span>
                      <span className="bg-purple-100 text-purple-800 px-2 py-1 rounded">
                        {error.totalOccurrences} occurrences
                      </span>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={statusChangeDisabled}
                      onClick={() => updateStatus.mutate(error.isResolved ? { reopen: error } : { resolve: [error] })}
                      aria-label={`${error.isResolved ? 'Reopen' : 'Mark resolved'}: ${error.stationName}`}
                    >
                      {error.isResolved ? 'Reopen' : 'Mark resolved'}
                    </Button>
                  </div>
                </div>
                
                {/* Error Details */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-4 p-4 bg-gray-50 rounded">
                  <div>
                    <h4 className="font-medium mb-2">Audio Details</h4>
                    <div className="text-sm space-y-1">
                      {error.errorDetails.errorCode && (
                        <p>Error Code: {error.errorDetails.errorCode}</p>
                      )}
                      {error.errorDetails.networkState && (
                        <p>Network State: {error.errorDetails.networkState}</p>
                      )}
                      {error.errorDetails.audioProperties?.currentTime && (
                        <p>Current Time: {error.errorDetails.audioProperties.currentTime.toFixed(1)}s</p>
                      )}
                    </div>
                  </div>
                  
                  <div>
                    <h4 className="font-medium mb-2">Station Info</h4>
                    <div className="text-sm space-y-1">
                      {error.stationMeta?.country && (
                        <p>Country: {error.stationMeta.country}</p>
                      )}
                      {error.stationMeta?.codec && (
                        <p>Codec: {error.stationMeta.codec}</p>
                      )}
                      {error.errorDetails.streamAnalysis?.detectedFormat && (
                        <p>Format: {error.errorDetails.streamAnalysis.detectedFormat}</p>
                      )}
                    </div>
                  </div>
                  
                  <div>
                    <h4 className="font-medium mb-2">Browser Info</h4>
                    <div className="text-sm space-y-1">
                      {error.errorDetails.browserInfo?.platform && (
                        <p>Platform: {error.errorDetails.browserInfo.platform}</p>
                      )}
                      {error.errorDetails.browserInfo?.language && (
                        <p>Language: {error.errorDetails.browserInfo.language}</p>
                      )}
                      <p>Online: {error.errorDetails.browserInfo?.onLine ? 'Yes' : 'No'}</p>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Pagination */}
      {(page > 1 || (data?.pagination.pages ?? 0) > 1) && (
        <div className="flex justify-center gap-2">
          <Button
            onClick={() => setPage(page - 1)}
            disabled={page === 1}
            variant="outline"
          >
            Previous
          </Button>
          
          <span className="flex items-center px-4 text-sm">
            Page {page} of {Math.max(page, data?.pagination.pages ?? 0)}
          </span>
          
          <Button
            onClick={() => setPage(page + 1)}
            disabled={isLoading || isError || page >= (data?.pagination.pages ?? 0)}
            variant="outline"
          >
            Next
          </Button>
        </div>
      )}

      <Alert>
        <AlertTriangle className="h-4 w-4" />
        <AlertDescription>
          This system captures real-time playback errors from all users. Errors are automatically aggregated by station and error type.
          High error counts indicate stations that may need attention or URL updates.
        </AlertDescription>
      </Alert>
    </div>
  );
}
