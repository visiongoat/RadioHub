import { useState, useEffect, useRef, memo, lazy, Suspense } from "react";
import { ActionTooltip } from './action-tooltip';
import { TooltipProvider } from './tooltip';
import { ThumbsUp } from 'lucide-react';
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { publishVote, useStationVote } from '@/hooks/useStationVote';
import { PlayerFeedback } from './player-feedback';
import { useTranslation } from '@/hooks/useTranslation';

const AuthModal = lazy(() => import('@/components/auth/auth-modal'));

interface VoteButtonProps {
  stationId: string;
  className?: string;
  size?: 'default' | 'mobile';
  appearance?: 'default' | 'plain';
  label?: string;
  tooltip?: string;
  children?: React.ReactNode;
}

const VoteButton = memo(function VoteButton({ stationId, className = "", size = 'default', appearance = 'default', label = 'Vote for this station', tooltip, children }: VoteButtonProps) {
  // Figma: mobile icon 18.74x18.74, default icon 24x24
  const iconSize = size === 'mobile' ? '18.74px' : '24px';
  const [isAnimating, setIsAnimating] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const { t, language } = useTranslation();
  const [notice, setNotice] = useState<{ key: string; message: string; error: boolean; seq: number }>();
  const client = useQueryClient();
  const { owner, authLoading, vote: state } = useStationVote(stationId);
  const active = useRef({stationId,owner}); active.current={stationId,owner};
  const flight = useRef(false);
  const mounted=useRef(true);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const hasVoted=!!state?.hasVoted;
  useEffect(() => { setNotice(undefined); }, [stationId, owner]);
  useEffect(()=>{setIsAnimating(false);if(timer.current)clearTimeout(timer.current);return()=>{if(timer.current)clearTimeout(timer.current);};},[stationId,owner]);
  const voteMessages: Record<string,Record<string,string>> = {
    tr:{vote_already_cast:'Bu radyoya zaten oy verdin.',vote_failed_message:'Oy gönderilemedi. Lütfen tekrar dene.'},
    de:{vote_already_cast:'Du hast bereits für diesen Sender gestimmt.',vote_failed_message:'Stimme konnte nicht gesendet werden. Bitte versuche es erneut.'},
  };
  const notify = (key: string, fallback: string) => {
    const message = key === 'vote_already_cast' && language === 'tr'
      ? t('station_vote_repeat_notice', voteMessages.tr.vote_already_cast)
      : t(key, voteMessages[language]?.[key] || fallback);
    setNotice(previous => ({ key: stationId + ':' + owner, message, error: key === 'vote_failed_message', seq: (previous?.seq ?? 0) + 1 }));
  };

  const voteMutation = useMutation({
    mutationFn: async ({id}:{id:string;actor:string}) => {
      const response=await apiRequest('POST', `/api/stations/${id}/vote`);
      const result=await response.json();
      if(result.success!==true||!Number.isFinite(result.votes))throw new Error('Invalid vote response');
      return result as {votes:number;alreadyVoted?:boolean};
    },
    onSuccess: async (result,{id,actor}) => {
      await publishVote(client, id, actor, result.votes);
      if(!mounted.current||active.current.stationId!==id||active.current.owner!==actor)return;
      void client.invalidateQueries({predicate:query=>query.queryKey.some(part=>typeof part==='string'&&(/\/api\/(stations|radio-browser|admin\/radio-browser)/).test(part))&&query.queryKey[2]!=='vote'});
      if(result.alreadyVoted){notify('vote_already_cast','You have already voted for this station.');return;}
      if(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches)return;
      setIsAnimating(true);
      timer.current=setTimeout(()=>setIsAnimating(false),600);
    },
    onError: (_error,{id,actor}) => {
      if(mounted.current&&active.current.stationId===id&&active.current.owner===actor)notify('vote_failed_message','Your vote could not be saved. Please try again.');
    },
    onSettled:()=>{flight.current=false;},
  });

  const handleVoteClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if(flight.current)return;
    if(!owner){setAuthOpen(true);return;}
    if(hasVoted){notify('vote_already_cast','You have already voted for this station.');return;}
    flight.current=true;
    voteMutation.mutate({id:stationId,actor:owner});
  };

  const button = (
    <button
      type="button"
      onClick={handleVoteClick}
      disabled={voteMutation.isPending || authLoading}
      className={`relative flex items-center justify-center rounded-full ${appearance !== 'default' ? 'hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white' : 'bg-black hover:opacity-80'} transition-all ${className}`}
      title={tooltip ? undefined : label}
      aria-label={label}
      aria-pressed={hasVoted}
      data-confirmed={isAnimating || undefined}
      data-testid="button-vote-station"
      style={appearance === 'plain' ? undefined : {
        transform: isAnimating ? 'scale(1.15)' : 'scale(1)',
        transition: 'transform 0.3s cubic-bezier(0.34, 1.56, 0.64, 1)'
      }}
    >
      {appearance === 'plain' ? (
        <span className="station-vote-mark" aria-hidden="true">
          {voteMutation.isPending
            ? <span className="size-3.5 rounded-full border-2 border-current border-t-transparent motion-safe:animate-spin" />
            : <ThumbsUp size={16} strokeWidth={2.2} fill={hasVoted ? 'currentColor' : 'none'} />}
        </span>
      ) : voteMutation.isPending ? (
        <div aria-hidden="true" className="size-5 border-2 border-gray-400 border-t-white rounded-full animate-spin" />
      ) : (
        <div 
          style={{
            opacity: hasVoted ? 1 : 0.7,
            transform: isAnimating ? 'scale(1.1)' : 'scale(1)',
            transition: 'all 0.3s cubic-bezier(0.34, 1.56, 0.64, 1)',
            width: iconSize,
            height: iconSize
          }}
        >
          <svg width="100%" height="100%" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path 
              d="M14 9V4C14 2.89543 13.1046 2 12 2C11.4477 2 11 2.44772 11 3V6.5C11 7.5 10.5 8.5 9.5 9.5L8 11H4C2.89543 11 2 11.8954 2 13V20C2 21.1046 2.89543 22 4 22H17C18.6569 22 20 20.6569 20 19V14C20 11.7909 18.2091 10 16 10H14V9Z"
              stroke="white" 
              strokeWidth="1.5" 
              strokeLinecap="round" 
              strokeLinejoin="round"
            />
            <path 
              d="M8 11V22"
              stroke="white" 
              strokeWidth="1.5" 
              strokeLinecap="round" 
              strokeLinejoin="round"
            />
          </svg>
        </div>
      )}
      
      {children}
      {isAnimating && (
        <div 
          className="absolute inset-0 rounded-full pointer-events-none"
          style={{
            background: 'radial-gradient(circle, rgba(255,255,255,0.3) 0%, transparent 70%)',
            animation: 'pulse-fade 0.6s ease-out forwards'
          }}
        />
      )}
      
      <style>{`
        @keyframes pulse-fade {
          0% { transform: scale(0.8); opacity: 1; }
          100% { transform: scale(1.5); opacity: 0; }
        }
      `}</style>
    </button>
  );

  return (
    <>
      {tooltip ? (
        <TooltipProvider delayDuration={250} disableHoverableContent>
          <ActionTooltip label={tooltip}>{button}</ActionTooltip>
        </TooltipProvider>
      ) : button}
      {notice && notice.key === stationId + ':' + owner && (
        <PlayerFeedback key={notice.seq} message={notice.message} error={notice.error} />
      )}
      {authOpen && !owner && (
        <Suspense fallback={null}>
          <AuthModal isOpen onClose={() => setAuthOpen(false)} />
        </Suspense>
      )}
    </>
  );
});

export default VoteButton;
