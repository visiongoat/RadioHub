import { useEffect, useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { Mail, MessageSquare, User, Calendar, Clock, CheckCircle, AlertCircle, Eye, Reply } from "lucide-react";
import { format } from "date-fns";
import { apiFetch, apiRequest, queryClient } from "@/lib/queryClient";

interface Feedback {
  _id: string;
  type: 'bug' | 'feature' | 'general';
  subject: string;
  message: string;
  email?: string;
  userId?: string;
  status: 'open' | 'in-progress' | 'resolved' | 'closed';
  response?: string;
  replyRecipient?: string | null;
  replyName?: string | null;
  replySentAt?: string | null;
  createdAt: string;
  updatedAt?: string;
}

const statusColors = {
  open: 'bg-red-100 text-red-800',
  'in-progress': 'bg-yellow-100 text-yellow-800',
  resolved: 'bg-green-100 text-green-800',
  closed: 'bg-gray-100 text-gray-800',
};

const typeColors = {
  bug: 'bg-red-100 text-red-800',
  feature: 'bg-blue-100 text-blue-800',
  general: 'bg-gray-100 text-gray-800',
};

const stationLinkPlaceholder = '[MegaRadio station link]';

export default function AdminFeedback() {
  const [selectedFeedback, setSelectedFeedback] = useState<Feedback | null>(null);
  const [response, setResponse] = useState('');
  const [stationTemplateActive, setStationTemplateActive] = useState(false);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [page, setPage] = useState(1);
  const limit = 50;
  const { toast } = useToast();

  const { data: feedbackData, isLoading, isError, isFetching, refetch } = useQuery({
    queryKey: ['/api/admin/feedback', statusFilter, typeFilter, page],
    queryFn: async ({ signal }) => (await apiRequest("GET", `/api/admin/feedback?status=${statusFilter}&type=${typeFilter}&page=${page}&limit=${limit}`, { signal })).json(),
  });
  const totalPages = Math.max(1, feedbackData?.totalPages ?? 1);
  useEffect(() => { if (feedbackData && page > totalPages) setPage(totalPages); }, [feedbackData, page, totalPages]);

  const updateStatusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: Feedback['status'] }) => {
      const res = await apiRequest('PATCH', `/api/admin/feedback/${encodeURIComponent(id)}`, { body: { status } });
      return res.json();
    },
    onSuccess: (_result, { id, status }) => {
      toast({ title: "Success", description: "Feedback updated successfully" });
      setSelectedFeedback(current => current?._id === id ? { ...current, status } : current);
      queryClient.invalidateQueries({ queryKey: ['/api/admin/feedback'] });
    },
    onError: () => {
      toast({ title: "Error", description: "Failed to update feedback", variant: "destructive" });
    },
  });

  const sendReplyMutation = useMutation({
    mutationFn: async ({ id, recipient, reply }: { id: string; recipient: string; reply: string }) => {
      const res = await apiFetch(`/api/admin/feedback/${encodeURIComponent(id)}/reply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ response: reply, recipient }),
      });
      const result = await res.json().catch(() => null);
      if (!res.ok || !result?.sentAt) {
        throw new Error(result?.error || 'Could not confirm sending. Retry the same reply.');
      }
      return result as { sentAt: string; alreadySent: boolean };
    },
    onSuccess: ({ sentAt, alreadySent }, { id, reply }) => {
      toast({ title: alreadySent ? 'Email reply already sent' : 'Email reply sent' });
      if (!alreadySent) {
        setSelectedFeedback(current => current?._id === id ? { ...current, response: reply, replySentAt: sentAt } : current);
      }
      setResponse('');
      setStationTemplateActive(false);
      queryClient.invalidateQueries({ queryKey: ['/api/admin/feedback'] });
    },
  });

  const deleteFeedbackMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest('DELETE', `/api/admin/feedback/${id}`);
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "Success", description: "Feedback deleted successfully" });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/feedback'] });
    },
    onError: () => {
      toast({ title: "Error", description: "Failed to delete feedback", variant: "destructive" });
    },
  });

  const handleStatusUpdate = (status: Feedback['status']) => {
    if (!selectedFeedback) return;
    updateStatusMutation.mutate({ id: selectedFeedback._id, status });
  };
  const isUpdating = updateStatusMutation.isPending || sendReplyMutation.isPending;
  const stationName = selectedFeedback?.subject.match(/^Station (?:request|submission):\s*(.+)$/)?.[1]?.trim();
  const needsStationLink = stationTemplateActive && (
    response.includes(stationLinkPlaceholder) || !/\bhttps:\/\/(?:www\.)?themegaradio\.com\/[^\s]+/i.test(response)
  );

  const useStationReplyTemplate = () => {
    if (!stationName || response.trim()) return;
    const name = selectedFeedback?.replyName?.replace(/\s+/g, ' ').trim();
    const greeting = name ? `Hi ${name},` : 'Hello,';
    setStationTemplateActive(true);
    setResponse(`${greeting}\n\nThank you for requesting ${stationName}. The station is now available on MegaRadio.\n\nYou can listen and share the station using the link below.\n${stationLinkPlaceholder}`);
  };

  if (isLoading) {
    return (
      <div className="mx-auto w-full max-w-[1600px] px-4 py-5 sm:px-6 sm:py-6 lg:px-8 space-y-5 sm:space-y-6">
        <div className="animate-pulse space-y-4">
          <div className="h-8 bg-gray-200 rounded w-1/4"></div>
          <div className="h-64 bg-gray-200 rounded"></div>
        </div>
      </div>
    );
  }

  if (isError) return <div role="alert" className="p-6">Feedback could not be loaded. <Button variant="outline" disabled={isFetching} onClick={() => refetch()}>Retry</Button></div>;

  const feedbackList = feedbackData?.feedback || [];
  const stats = feedbackData?.stats || {
    total: 0,
    open: 0,
    inProgress: 0,
    resolved: 0,
    closed: 0,
    byType: { bug: 0, feature: 0, general: 0 }
  };

  return (
    <div className="p-6 space-y-6">
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Feedback Management</h1>
          <p className="text-gray-600">Manage user feedback, bug reports, and feature requests</p>
        </div>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center space-x-2">
              <MessageSquare className="w-5 h-5 text-blue-500" />
              <div>
                <div className="text-2xl font-bold">{stats.total}</div>
                <div className="text-sm text-gray-500">Total</div>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center space-x-2">
              <AlertCircle className="w-5 h-5 text-red-500" />
              <div>
                <div className="text-2xl font-bold">{stats.open}</div>
                <div className="text-sm text-gray-500">Open</div>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center space-x-2">
              <Clock className="w-5 h-5 text-yellow-500" />
              <div>
                <div className="text-2xl font-bold">{stats.inProgress}</div>
                <div className="text-sm text-gray-500">In Progress</div>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center space-x-2">
              <CheckCircle className="w-5 h-5 text-green-500" />
              <div>
                <div className="text-2xl font-bold">{stats.resolved}</div>
                <div className="text-sm text-gray-500">Resolved</div>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center space-x-2">
              <div className="w-5 h-5 bg-gray-500 rounded-full" />
              <div>
                <div className="text-2xl font-bold">{stats.closed}</div>
                <div className="text-sm text-gray-500">Closed</div>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Filters */}
      <Card>
        <CardHeader>
          <CardTitle>Filters</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap gap-4">
            <Select value={statusFilter} onValueChange={value => { setPage(1); setStatusFilter(value); }}>
              <SelectTrigger className="w-48" aria-label="Filter by status">
                <SelectValue placeholder="Filter by status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Status</SelectItem>
                <SelectItem value="open">Open</SelectItem>
                <SelectItem value="in-progress">In Progress</SelectItem>
                <SelectItem value="resolved">Resolved</SelectItem>
                <SelectItem value="closed">Closed</SelectItem>
              </SelectContent>
            </Select>
            <Select value={typeFilter} onValueChange={value => { setPage(1); setTypeFilter(value); }}>
              <SelectTrigger className="w-48" aria-label="Filter by type">
                <SelectValue placeholder="Filter by type" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Types</SelectItem>
                <SelectItem value="bug">Bug Reports</SelectItem>
                <SelectItem value="feature">Feature Requests</SelectItem>
                <SelectItem value="general">General Feedback</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      {/* Feedback Table */}
      <Card>
        <CardHeader>
          <CardTitle>Feedback List ({feedbackData?.total ?? feedbackList.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {feedbackList.length === 0 ? (
            <div className="text-center py-8 text-gray-500">
              <MessageSquare className="w-12 h-12 mx-auto mb-4 text-gray-300" />
              <p>No feedback found matching the current filters.</p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Subject</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>From</TableHead>
                  <TableHead>Created</TableHead>
                  <TableHead>Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {feedbackList.map((feedback: Feedback) => (
                  <TableRow key={feedback._id}>
                    <TableCell>
                      <div className="font-medium">{feedback.subject}</div>
                      <div className="text-sm text-gray-500 truncate max-w-xs">
                        {feedback.message}
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge className={typeColors[feedback.type]}>
                        {feedback.type}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <Badge className={statusColors[feedback.status]}>
                        {feedback.status.replace('-', ' ')}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center space-x-2">
                        {feedback.email ? (
                          <>
                            <Mail className="w-4 h-4 text-gray-400" />
                            <span className="text-sm">{feedback.email}</span>
                          </>
                        ) : (
                          <>
                            <User className="w-4 h-4 text-gray-400" />
                            <span className="text-sm">User {feedback.userId?.slice(-6) || 'Anonymous'}</span>
                          </>
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center space-x-2 text-sm text-gray-500">
                        <Calendar className="w-4 h-4" />
                        <span>{Number.isFinite(new Date(feedback.createdAt).getTime()) ? format(new Date(feedback.createdAt), 'MMM dd, yyyy') : 'Unknown date'}</span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex space-x-2">
                        <Dialog open={selectedFeedback?._id === feedback._id} onOpenChange={(open) => {
                          if (isUpdating) return;
                          setSelectedFeedback(open ? feedback : null);
                          setResponse('');
                          setStationTemplateActive(false);
                          sendReplyMutation.reset();
                        }}>
                          <DialogTrigger asChild>
                            <Button 
                              variant="outline" 
                              size="sm"
                              aria-label={`View feedback: ${feedback.subject}`}
                              disabled={isUpdating || deleteFeedbackMutation.isPending}
                            >
                              <Eye className="w-4 h-4" />
                            </Button>
                          </DialogTrigger>
                          <DialogContent className="max-h-[85dvh] max-w-2xl overflow-y-auto bg-white border border-gray-200 shadow-lg text-gray-900">
                            <DialogHeader>
                              <DialogTitle className="text-gray-900">Feedback Details</DialogTitle>
                              <DialogDescription>Review the report, reply by email, or update its status.</DialogDescription>
                            </DialogHeader>
                            {selectedFeedback && (
                              <div className="space-y-4">
                                <div className="grid grid-cols-2 gap-4">
                                  <div>
                                    <label className="text-sm font-medium text-gray-500">Type</label>
                                    <Badge className={typeColors[selectedFeedback.type]}>
                                      {selectedFeedback.type}
                                    </Badge>
                                  </div>
                                  <div>
                                    <label className="text-sm font-medium text-gray-500">Status</label>
                                    <Badge className={statusColors[selectedFeedback.status]}>
                                      {selectedFeedback.status.replace('-', ' ')}
                                    </Badge>
                                  </div>
                                </div>
                                
                                <div>
                                  <label className="text-sm font-medium text-gray-500">Subject</label>
                                  <p className="mt-1 text-gray-900">{selectedFeedback.subject}</p>
                                </div>
                                
                                <div>
                                  <label className="text-sm font-medium text-gray-500">Message</label>
                                  <p className="mt-1 whitespace-pre-wrap break-words bg-gray-50 p-3 rounded-lg text-gray-900">
                                    {selectedFeedback.message}
                                  </p>
                                </div>
                                
                                {selectedFeedback.response && (
                                  <div>
                                    <label className="text-sm font-medium text-gray-500">
                                      {selectedFeedback.replySentAt ? 'Last email reply' : 'Saved response'}
                                    </label>
                                    {selectedFeedback.replySentAt && <p className="text-xs text-gray-500">Sent {format(new Date(selectedFeedback.replySentAt), 'PPp')}</p>}
                                    <p className="mt-1 whitespace-pre-wrap break-words bg-blue-50 p-3 rounded-lg text-gray-900">
                                      {selectedFeedback.response}
                                    </p>
                                  </div>
                                )}
                                
                                <div>
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <label className="text-sm font-medium text-gray-500" htmlFor="admin-feedback-reply">Email reply</label>
                                    {stationName && selectedFeedback.replyRecipient && (
                                      <Button type="button" variant="outline" size="sm" disabled={isUpdating || !!response.trim()} onClick={useStationReplyTemplate}>
                                        Use station reply template
                                      </Button>
                                    )}
                                  </div>
                                  <p className="mt-1 break-all text-sm text-gray-600">
                                    {selectedFeedback.replyRecipient ? `To ${selectedFeedback.replyRecipient}` : 'No email address is available for this feedback.'}
                                  </p>
                                  <Textarea
                                    id="admin-feedback-reply"
                                    disabled={isUpdating || !selectedFeedback.replyRecipient}
                                    value={response}
                                    onChange={(e) => {
                                      setResponse(e.target.value);
                                      if (!e.target.value.trim()) setStationTemplateActive(false);
                                    }}
                                    placeholder="Write your reply…"
                                    className="mt-1"
                                    rows={3}
                                    maxLength={10000}
                                    aria-describedby={needsStationLink ? 'admin-feedback-station-link-help' : undefined}
                                  />
                                  {needsStationLink && <p id="admin-feedback-station-link-help" className="mt-2 text-sm text-gray-600">
                                    Add the station’s published MegaRadio URL to this reply.
                                  </p>}
                                  {sendReplyMutation.isError && <p role="alert" className="mt-2 text-sm text-red-700">{sendReplyMutation.error.message}</p>}
                                </div>
                                
                                <div className="flex flex-wrap gap-2">
                                  <Button
                                    onClick={() => {
                                      if (selectedFeedback.replyRecipient && !needsStationLink) sendReplyMutation.mutate({
                                        id: selectedFeedback._id, recipient: selectedFeedback.replyRecipient, reply: response.trim(),
                                      });
                                    }}
                                    disabled={isUpdating || !selectedFeedback.replyRecipient || !response.trim() || needsStationLink}
                                  >
                                    {sendReplyMutation.isPending ? 'Sending…' : 'Send email reply'}
                                  </Button>
                                  {selectedFeedback.status !== 'open' && <Button
                                    onClick={() => handleStatusUpdate('open')}
                                    disabled={isUpdating}
                                    variant="outline"
                                  >
                                    Reopen
                                  </Button>}
                                  <Button
                                    onClick={() => handleStatusUpdate('in-progress')}
                                    disabled={isUpdating}
                                    variant="outline"
                                  >
                                    Mark In Progress
                                  </Button>
                                  <Button
                                    onClick={() => handleStatusUpdate('resolved')}
                                    disabled={isUpdating}
                                    className="bg-green-600 hover:bg-green-700"
                                  >
                                    Mark Resolved
                                  </Button>
                                  <Button
                                    onClick={() => handleStatusUpdate('closed')}
                                    disabled={isUpdating}
                                    variant="secondary"
                                  >
                                    Close
                                  </Button>
                                </div>
                              </div>
                            )}
                          </DialogContent>
                        </Dialog>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => { if (window.confirm(`Delete feedback “${feedback.subject}”? This cannot be undone.`)) deleteFeedbackMutation.mutate(feedback._id); }}
                          disabled={deleteFeedbackMutation.isPending || isUpdating}
                          className="text-red-600 hover:text-red-700"
                        >
                          Delete
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          {totalPages > 1 && <nav aria-label="Feedback pages" className="mt-4 flex items-center justify-between gap-4">
            <span className="text-sm text-gray-500">Page {page} of {totalPages}</span>
            <div className="flex gap-2">
              <Button variant="outline" disabled={page <= 1 || isFetching} onClick={() => setPage(current => current - 1)}>Previous</Button>
              <Button variant="outline" disabled={page >= totalPages || isFetching} onClick={() => setPage(current => current + 1)}>Next</Button>
            </div>
          </nav>}
        </CardContent>
      </Card>
    </div>
  );
}
