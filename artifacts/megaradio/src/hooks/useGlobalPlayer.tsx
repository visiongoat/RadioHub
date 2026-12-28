import { tableRadioMix } from '../games/tableRadioMix';
import { createContext, useContext, useState, useRef, useEffect, ReactNode } from 'react';
import type { StationWithCountry as Station } from '@workspace/db-shared/schema';
import { toast } from '@/hooks/use-toast';
import { createMetadataClient } from '@/services/metadata-client';
import { trackStationFavorite } from '../lib/analytics';
import {analyticsSession} from '../lib/analytics-runtime';
import { logger } from '@/lib/logger';
import { getStreamProxyUrl } from '@/lib/utils';
import { startWebPlayback } from '@/lib/web-playback-session';
import { addRecentlyPlayed } from '@/utils/recently-played';
import { availableStations } from '@/utils/station-availability';
import { findNextStation, getStationHistoryStep, pickStationCandidate, recordStationVisit, stationPlaybackScope, type StationHistory } from '@/lib/station-playback-navigation';
import { isStationInformationPage } from '@workspace/seo-shared/station-page-copy';
import { useQuery } from '@tanstack/react-query';
import { authQueryOptions } from '@/lib/auth-query';
import { useChromecast, checkTVAccount } from './useChromecast';
import { usePlaybackSpaceShortcut } from './usePlaybackSpaceShortcut';
import { useLoginPlayback } from './useLoginPlayback';
import { useListeningHistory } from './useListeningHistory';
import { apiRequest } from '@/lib/queryClient';

import type { GlobalPlayerState } from './useGlobalPlayer.shell';
import { GlobalPlayerContext } from './useGlobalPlayer.shell';
import { normalizePublicStationLogoUrl } from '@workspace/seo-shared/station-logo-url';

export { GlobalPlayerContext };

// RADIOLISE-STYLE Provider: Simple and reliable
export function GlobalPlayerProvider({ children }: { children: ReactNode }) {
  const cast = useChromecast();
  const { data: account } = useQuery(authQueryOptions);
  const accountId = account?.authenticated ? account.user?._id : undefined;
  useEffect(() => checkTVAccount(accountId), [accountId]);
  const receiver = useRef(cast);
  receiver.current = cast;
  const [currentStation, setCurrentStation] = useState<Station | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [audioElement, setAudioElement] = useState<HTMLAudioElement | null>(null);
  const listeningHistory = useListeningHistory(audioElement);
  const [volume, setVolumeState] = useState(0.7);
  const lastAudibleVolume = useRef(0.7);
  const [isMuted, setIsMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [favorites] = useState<string[]>([]);
  const [hasError, setHasError] = useState(false);
  const [stationMeta, setStationMeta] = useState<any>(null);
  useEffect(()=>{
    analyticsSession.playback(currentStation?{id:currentStation._id,name:currentStation.name,country:currentStation.country||'',genre:currentStation.tags?.split(',')[0]}:null,
      hasError?'error':isLoading?'buffering':isPlaying?'playing':currentStation?'paused':'idle');
  },[currentStation?._id,isPlaying,isLoading,hasError]);
  const stationQueue = useRef<{ stations: Station[]; scope?: ReturnType<typeof stationPlaybackScope> }>({ stations: [] });
  const stationHistory = useRef<StationHistory>({ stations: [], index: -1 });
  const playbackGenre = useRef<string | undefined>(undefined);
  const pendingStationChange = useRef<AbortController | null>(null);
  const playbackRequest = useRef(0);
  
  // Simplified state management - minimal refs
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const preferredVolume = useRef(0.7);
  useEffect(() => tableRadioMix.subscribe(gain => {
    const audio = audioRef.current;
    if (audio) audio.volume = gain * preferredVolume.current;
  }), []);
  const localSession = useRef<AbortController | null>(null);
  const isPlayingRef = useRef(false);

  // Simple listening timer
  const [globalListeningTime, setGlobalListeningTime] = useState(0);

  // METADATA CLIENT: Real-time track information
  const metadataClientRef = useRef<any>(null);
  
  // WAKE LOCK API: Prevent device sleep during playback
  const wakeLockRef = useRef<any>(null);
  
  // AUDIO SESSION API: iOS Safari background audio support
  const audioSessionInitialized = useRef(false);
  
  // SERVICE WORKER: Keep-alive for background playback
  const serviceWorkerKeepAliveInterval = useRef<NodeJS.Timeout | null>(null);
  
  const getPlayerElement = (): HTMLAudioElement => {
    const existingPlayer = document.getElementById('global-radio-player') as HTMLAudioElement;
    
    if (existingPlayer) {
      return existingPlayer;
    }
    
    // PROFESSIONAL APPROACH: Create audio element with Web Audio API context
    const player = document.createElement('audio');
    player.setAttribute('id', 'global-radio-player');
    player.setAttribute('preload', 'auto');
    player.setAttribute('playsinline', 'true');
    player.setAttribute('webkit-playsinline', 'true');
    // AirPlay support for Safari/Apple devices
    player.setAttribute('x-webkit-airplay', 'allow');
    player.setAttribute('airplay', 'allow');
    player.style.display = 'none';
    player.volume = preferredVolume.current * tableRadioMix.gain();
    
    logger.log('🎵 SAFARI iOS APPROACH: Simple Audio() element created with AirPlay support');
    
    // NO WEB AUDIO API - Keep it simple like working radio.at approach
    // Safari iOS handles background audio naturally with basic HTML5 Audio
    
    document.body.appendChild(player);
    
    return player;
  };

  // WAKE LOCK API: Request wake lock to prevent device sleep (ONLY when page is visible)
  const requestWakeLock = async () => {
    if (!('wakeLock' in navigator)) {
      logger.log('⚠️ Wake Lock API not supported');
      return;
    }

    // CRITICAL FIX: Wake Lock can ONLY be acquired when page is visible
    if (document.hidden) {
      logger.log('⚠️ Wake Lock skipped - page is hidden (background playback uses Media Session API instead)');
      return;
    }

    try {
      // Release existing wake lock if any
      if (wakeLockRef.current) {
        await wakeLockRef.current.release();
        wakeLockRef.current = null;
      }

      // Request new wake lock
      wakeLockRef.current = await (navigator as any).wakeLock.request('screen');
      logger.log('🔒 Wake Lock acquired - device will stay awake');

      // Re-acquire wake lock when visibility changes (device wakes up)
      wakeLockRef.current.addEventListener('release', () => {
        logger.log('🔓 Wake Lock released');
      });
    } catch (error) {
      logger.warn('❌ Wake Lock request failed:', error);
    }
  };

  // WAKE LOCK API: Release wake lock to save battery
  const releaseWakeLock = async () => {
    if (wakeLockRef.current) {
      try {
        await wakeLockRef.current.release();
        wakeLockRef.current = null;
        logger.log('🔓 Wake Lock released - device can sleep');
      } catch (error) {
        logger.warn('❌ Wake Lock release failed:', error);
      }
    }
  };

  // AUDIO SESSION API: Initialize iOS Safari audio session
  const initializeAudioSession = () => {
    if (audioSessionInitialized.current) return;
    
    try {
      // Check if Audio Session API is available (experimental iOS Safari feature)
      if ('audioSession' in navigator) {
        (navigator as any).audioSession.type = 'playback';
        audioSessionInitialized.current = true;
        logger.log('🎵 iOS Audio Session initialized for background playback');
      }
    } catch (error) {
      logger.warn('⚠️ Audio Session API not available:', error);
    }
  };

  // SERVICE WORKER: Send keep-alive messages for persistent background audio
  const startServiceWorkerKeepAlive = () => {
    if (!navigator.serviceWorker?.controller) {
      logger.log('⚠️ No active service worker for keep-alive');
      return;
    }

    // Clear existing interval
    if (serviceWorkerKeepAliveInterval.current) {
      clearInterval(serviceWorkerKeepAliveInterval.current);
    }

    // Send keep-alive message every 25 seconds to prevent service worker termination
    serviceWorkerKeepAliveInterval.current = setInterval(() => {
      try {
        navigator.serviceWorker.controller?.postMessage({
          type: 'KEEP_ALIVE',
          timestamp: Date.now()
        });
        logger.log('💓 Service Worker keep-alive sent');
      } catch (error) {
        logger.warn('❌ Keep-alive message failed:', error);
      }
    }, 25000);

    logger.log('🔄 Service Worker keep-alive started');
  };

  // SERVICE WORKER: Stop keep-alive messages
  const stopServiceWorkerKeepAlive = () => {
    if (serviceWorkerKeepAliveInterval.current) {
      clearInterval(serviceWorkerKeepAliveInterval.current);
      serviceWorkerKeepAliveInterval.current = null;
      logger.log('🛑 Service Worker keep-alive stopped');
    }
  };

  // ENHANCED MEDIA SESSION API: With position state for live streams
  const updateMediaSession = (station: Station, playbackState: 'playing' | 'paused' = 'paused') => {
    if (!('mediaSession' in navigator)) return;

    try {
      // Simple artwork handling
      const getArtworkSrc = () => {
        if (station.favicon && station.favicon !== 'null' && station.favicon !== 'undefined') {
          if (station.favicon.startsWith('http:') && window.location.protocol === 'https:') {
            const encodedUrl = btoa(station.favicon).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
            return getStreamProxyUrl(`/api/image/${encodedUrl}`);
          }
          return normalizePublicStationLogoUrl(station.favicon);
        }
        return '/images/logo-icon.webp';
      };

      const artworkSrc = getArtworkSrc();
      
      // Simple metadata handling
      const displayTitle = stationMeta?.title || station.name;
      const displayArtist = stationMeta?.artist || 'themegaradio.com'; 
      const displayAlbum = station.genre || 'Live Radio';

      navigator.mediaSession.metadata = new MediaMetadata({
        title: displayTitle,
        artist: displayArtist,
        album: displayAlbum,
        artwork: [
          { src: artworkSrc, sizes: '512x512', type: 'image/png' },
          { src: artworkSrc, sizes: '256x256', type: 'image/png' },
          { src: artworkSrc, sizes: '96x96', type: 'image/png' }
        ]
      });

      navigator.mediaSession.playbackState = playbackState;

      // POSITION STATE: Set to Infinity for live radio streams
      // This keeps browsers informed that this is continuous live content
      try {
        if ('setPositionState' in navigator.mediaSession) {
          navigator.mediaSession.setPositionState({
            duration: Infinity,
            playbackRate: 1.0,
            position: 0
          });
          logger.log('📍 Media Session position state set (live stream: Infinity)');
        }
      } catch (error) {
        logger.warn('⚠️ Position state not supported:', error);
      }

      // Simple media controls - no complex overrides
      navigator.mediaSession.setActionHandler('play', () => {
        if (receiver.current.station) return receiver.current.play();
        logger.log('📱 Media Session: Play requested (user-initiated from media controls)');
        void playStation(station);
      });

      navigator.mediaSession.setActionHandler('pause', () => pause());

      navigator.mediaSession.setActionHandler('stop', () => {
        logger.log('📱 Media Session: Stop requested');
        stop();
      });

    } catch (error) {
      logger.warn('Media Session API error:', error);
    }
  };

  // Component lifetime is separate from the lifetime of a stream attempt.
  useEffect(() => {
    const audio = getPlayerElement();
    audioRef.current = audio;
    setAudioElement(audio);
    const handleVolumeChange = () => {
      // volumechange also fires during the temporary table fade.
      const level = Math.min(1, audio.volume / tableRadioMix.gain());
      if (Math.abs(level - preferredVolume.current) > 0.0001) {
        preferredVolume.current = level;
        setVolumeState(level);
        if (level > 0) lastAudibleVolume.current = level;
      }
      setIsMuted(audio.muted || level === 0);
    };
    audio.addEventListener('volumechange', handleVolumeChange);
    return () => {
      playbackRequest.current++;
      localSession.current?.abort();
      pendingStationChange.current?.abort();
      metadataClientRef.current?.disconnect();
      audio.removeEventListener('volumechange', handleVolumeChange);
      if (audio.hasAttribute('src')) {
        audio.removeAttribute('src');
        audio.load();
      }
    };
  }, []);

  useEffect(() => {
    if (cast.station) return;
    if (currentStation) updateMediaSession(currentStation, isPlaying && !isLoading ? 'playing' : 'paused');
  }, [currentStation, isPlaying, isLoading, stationMeta, cast.station]);

  useEffect(() => {
    if (!isPlaying || isLoading || cast.station) return;
    initializeAudioSession();
    startServiceWorkerKeepAlive();
    const timer = setInterval(() => setGlobalListeningTime(prev => prev + 1), 1000);
    const onVisibilityChange = () => { if (!document.hidden) void requestWakeLock(); };
    onVisibilityChange();
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      void releaseWakeLock();
      stopServiceWorkerKeepAlive();
    };
  }, [isPlaying, isLoading, cast.station]);

  const trackMetadata = (station: Station, request: number) => {
    if (metadataClientRef.current) {
      logger.log('🧹 METADATA: Disconnecting previous metadata client');
      metadataClientRef.current.disconnect();
      metadataClientRef.current = null;
    }

    logger.log('🎵 METADATA: Initializing metadata client for', station.name);
    metadataClientRef.current = createMetadataClient({
      reconnect: true,
      reconnectDelay: 3000,
      onSocketError: (code) => {
        logger.log('🔌 METADATA: WebSocket error code:', code);
      }
    });


    // Subscribe to metadata updates
    metadataClientRef.current.subscribe((metadata: any) => {
      if (request !== playbackRequest.current) return;
      if (metadata.title || metadata.artist) {
        logger.log('🎵 METADATA: Received update:', metadata);
        setStationMeta({
          title: metadata.title || 'Live Stream',
          spotifyTrackId: metadata.spotifyTrackId,
          observedAt: metadata.observedAt,
          artist: metadata.artist || station.name,
          station: metadata.station || station.name,
          genre: metadata.genre || station.genre || 'Live Radio'
        });

        // Update media session with new metadata
        updateMediaSession(station, (receiver.current.station ? receiver.current.playing : isPlayingRef.current)
          ? 'playing' : 'paused');
      } else if (metadata.error) {
        logger.log('❌ METADATA: Error received:', metadata.error);
        // Fallback to station info on error
        setStationMeta({
          title: station.name,
          artist: station.name,
          album: station.genre || 'Live Radio'
        });
      }
    });

    // Start tracking this stream - use ORIGINAL stream URL for metadata (not proxy URL)
    // Metadata service needs the real stream URL to fetch ICY metadata
    const metadataStreamUrl = station.urlResolved || station.url;
    metadataClientRef.current.trackStream(metadataStreamUrl);
  };

  const rememberStation = (station: Station, pageStations?: Station[], step?: { index?: number; genre?: string }) => {
    const scope = stationPlaybackScope();
    if (pageStations) stationQueue.current = { stations: availableStations(pageStations), scope };
    if (!step && stationHistory.current.stations[stationHistory.current.index]?._id !== station._id) {
      playbackGenre.current = scope.genre;
      if (!pageStations && !stationQueue.current.stations.some(candidate => candidate._id === station._id)) {
        stationQueue.current = { stations: [] };
      }
    } else if (step) {
      playbackGenre.current = step.genre;
    }
    stationHistory.current = recordStationVisit(stationHistory.current, station, step?.index);
  };

  // VLC-LIKE APPROACH: Resolve playlists and try candidates until one works
  const playStation = async (station: Station, pageStations?: Station[], step?: { index?: number; genre?: string }) => {
    if (isStationInformationPage(station)) return;
    if (receiver.current.station) {
      if (receiver.current.busy) return;
      if (receiver.current.station._id === station._id) return receiver.current.play();
      try {
        const started = await receiver.current.sendStation(station, document.documentElement.lang || 'en');
        if (started) rememberStation(station, pageStations, step);
      } catch {
        toast({ title: receiver.current.deviceName || 'Google Cast', variant: 'destructive', description:
          document.documentElement.lang === 'tr' ? 'İstasyon aktarılamadı.' : 'Unable to cast station.' });
      }
      return;
    }
    receiver.current.cancelTransfer();
    pendingStationChange.current?.abort();
    const request = ++playbackRequest.current;
    localSession.current?.abort();
    const session = new AbortController();
    localSession.current = session;
    try {
      // MARK PLAY TIME FOR DEBUGGING
      (window as any).lastPlayTime = Date.now();
      
      if (!audioRef.current) {
        console.error('❌ No audio element available');
        return;
      }

      const audio = audioRef.current;
      
      listeningHistory.selectStation({ _id: station._id, name: station.name,
        country: typeof station.country === 'string' ? station.country : undefined,
        genre: typeof station.genre === 'string' ? station.genre : undefined });

      rememberStation(station, pageStations, step);
      setCurrentStation(station);
      setStationMeta(null); // Clear previous station's metadata immediately
      setHasError(false);
      setIsLoading(true);
      isPlayingRef.current = false;
      setIsPlaying(false);
      if (audio.hasAttribute('src')) {
        audio.removeAttribute('src');
        audio.load();
      }

      // Track recently played - localStorage for all users + API for authenticated
      try {
        const updated = addRecentlyPlayed(localStorage.getItem('recentlyPlayed'), station);
        localStorage.setItem('recentlyPlayed', JSON.stringify(updated));
        window.dispatchEvent(new CustomEvent('recentlyPlayedUpdated'));
        
        void apiRequest('POST', '/api/recently-played', { body: { stationId: station._id } }).catch(() => {});
      } catch (e) {}
      
      const options = { signal: session.signal };
      audio.addEventListener('play', () => {
        if (receiver.current.station) { audio.pause(); return; }
        isPlayingRef.current = true;
        setIsPlaying(true);
      }, options);
      audio.addEventListener('timeupdate', () => {
        setCurrentTime(audio.currentTime);
        setDuration(audio.duration || 0);
      }, options);
      startWebPlayback(audio, station, session.signal, state => {
        if (request !== playbackRequest.current || receiver.current.station) return;
        setIsLoading(state === 'connecting');
        setHasError(state === 'failed');
        if (state !== 'connecting') {
          isPlayingRef.current = state === 'playing';
          setIsPlaying(isPlayingRef.current);
        }
      });

      trackMetadata(station, request);
      // Simple metadata setup (fallback while waiting for real metadata)
      setStationMeta({
        title: station.name,
        artist: station.name,
        album: station.genre || 'Live Radio'
      });
      
    } catch (error) {
      if (request !== playbackRequest.current) return;
      console.error('❌ Station play error:', error);
      setHasError(true);
      setIsLoading(false);
      
      toast({
        title: 'Playbook Error',
        description: 'Unable to play this radio station. Please try another station.',
        variant: 'destructive'
      });
    }
  };

  // Simple timer functions
  const formatGlobalListeningTime = (seconds: number): string => {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const secs = seconds % 60;

    if (hours > 0) {
      return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    } else {
      return `${minutes.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    }
  };

  // Station queue management
  const setPageStationQueue = (stations: Station[]) => {
    stationQueue.current = { stations: availableStations(stations), scope: stationPlaybackScope() };
  };

  // RADIOLISE STYLE: Radio pause = kill station completely  
  const pauseLocal = () => {
    setIsLoading(false);
    localSession.current?.abort();
    localSession.current = null;
    playbackRequest.current++;
    pendingStationChange.current?.abort();
    listeningHistory.suspend();
    metadataClientRef.current?.disconnect();
    metadataClientRef.current = null;
    logger.log('⏸️ Radio pause - KILLING STATION (live radio doesn\'t pause)');
    logger.log('🔍 Manual pause called from:', new Error().stack?.split('\n')[2]);
    
    // Mark as manually paused to prevent auto-restart
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.removeAttribute('src');
      audioRef.current.load();
    }
    setIsPlaying(false);
    isPlayingRef.current = false;
    setHasError(false);
  };

  useEffect(() => {
    if (!cast.station) return;
    pauseLocal();
    const castRequest = playbackRequest.current;
    trackMetadata(cast.station, castRequest);
    if (currentStation?._id !== cast.station._id) {
      setStationMeta(null);
      if (stationHistory.current.stations[stationHistory.current.index]?._id !== cast.station._id) {
        rememberStation(cast.station);
      }
    }
    setCurrentStation(cast.station);
    return () => {
      if (playbackRequest.current === castRequest) {
        metadataClientRef.current?.disconnect();
        metadataClientRef.current = null;
        setStationMeta(null);
      }
    };
  }, [cast.station]);

  useEffect(() => {
    if (cast.station) updateMediaSession(cast.station, cast.playing ? 'playing' : 'paused');
  }, [cast.station, cast.playing, stationMeta]);

  const pause = () => {
    receiver.current.cancelTransfer();
    if (receiver.current.station) return receiver.current.pause();
    pauseLocal();
  };

  const resume = () => {
    if (receiver.current.station) return receiver.current.play();
    logger.log('▶️ Radio resume - STARTING FRESH STREAM (no resume for live radio)');
    
    // For radio, resume means restart the current station with fresh stream
    if (currentStation) {
      playStation(currentStation);
    } else {
      logger.log('❌ No station to resume');
    }
  };

  const pauseForPreview = () => {
    if (!currentStation || !isPlayingRef.current || receiver.current.station || receiver.current.busy) return;
    pauseLocal();
    const ticket = playbackRequest.current;
    return () => {
      // Play, stop, another pause, and Cast transfers all invalidate the ticket.
      if (ticket === playbackRequest.current && !receiver.current.station && !receiver.current.busy) resume();
    };
  };

  const pauseStation = () => pause();
  const resumeStation = () => resume();

  usePlaybackSpaceShortcut({ enabled: !!currentStation, isPlaying: cast.station ? cast.playing : isPlaying, pause: pauseStation, resume: resumeStation });
  
  const stop = () => {
    if (receiver.current.station) {
      receiver.current.stopCasting();
    } else receiver.current.cancelTransfer();
    pauseLocal();
    listeningHistory.selectStation(null);
    setStationMeta(null);
    setCurrentStation(null);
    if ('mediaSession' in navigator) {
      navigator.mediaSession.playbackState = 'none';
      navigator.mediaSession.metadata = null;
      for (const action of ['play', 'pause', 'stop'] as const) {
        try { navigator.mediaSession.setActionHandler(action, null); } catch { /* Unsupported action. */ }
      }
    }
    setGlobalListeningTime(0); // Reset listening timer
  };
  const stopStation = () => stop();

  const setVolume = (value: number) => {
    const audio = audioRef.current;
    if (!audio || !Number.isFinite(value)) return;
    const level = Math.min(1, Math.max(0, value));
    if (level > 0) lastAudibleVolume.current = level;
    preferredVolume.current = level;
    audio.volume = level * tableRadioMix.gain();
    audio.muted = level === 0;
    setVolumeState(level);
    setIsMuted(audio.muted);
  };

  const toggleMute = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.muted || audio.volume === 0) {
      setVolume(preferredVolume.current || lastAudibleVolume.current);
      return;
    }
    audio.muted = true;
    setIsMuted(true);
  };

  const moveStation = async (direction: 1 | -1, source = currentStation) => {
    if (!source) return;
    pendingStationChange.current?.abort();
    const routeScope = stationPlaybackScope();
    const scope = { ...routeScope, genre: routeScope.genre || (source._id === currentStation?._id ? playbackGenre.current : undefined) };
    const recorded = getStationHistoryStep(stationHistory.current, source._id, direction);
    if (recorded) {
      void playStation(recorded.station, undefined, { index: recorded.index, genre: scope.genre });
      return recorded.station;
    }
    if (direction === -1) return;
    const sourceUrl = window.location.href;
    const request = new AbortController();
    pendingStationChange.current = request;
    const excluded = new Set([source._id, ...stationHistory.current.stations.slice(-12).map(station => station._id)]);
    const queue = stationQueue.current;
    const index = queue.stations.findIndex(station => station._id === source._id);
    const queued = index >= 0 && queue.scope?.country === scope.country && queue.scope?.genre === scope.genre
      ? pickStationCandidate(queue.stations.slice(index + 1), excluded) : undefined;
    const next = queued || await findNextStation(source, scope, excluded, request.signal);
    if (pendingStationChange.current !== request || request.signal.aborted) return;
    pendingStationChange.current = null;
    if (!next || window.location.href !== sourceUrl || stationPlaybackScope().country !== scope.country) return;
    void playStation(next, undefined, { genre: scope.genre });
    return next;
  };
  const nextStation = (source?: Station) => moveStation(1, source);
  const previousStation = (source?: Station) => moveStation(-1, source);
  const canGoToPreviousStation = (source = currentStation) => !!source && !!getStationHistoryStep(stationHistory.current, source._id, -1);

  // Simple favorites (placeholder)
  const toggleFavorite = (stationId: string) => {
    logger.log('❤️ Toggle favorite for station:', stationId);
  };

  // Simple stream refresh
  const refreshStream = async () => {
    if (currentStation) {
      logger.log('🔄 Refreshing current stream (simple)');
      await playStation(currentStation);
    }
  };

  const playAtLogin = useLoginPlayback({ isReady: !!audioElement, currentStation, playStation });

  // Set up simple media session handlers
  useEffect(() => {
    if ('mediaSession' in navigator) {
      navigator.mediaSession.setActionHandler('nexttrack', () => {
        logger.log('📱 Media Session: Next track');
        nextStation();
      });
      
      navigator.mediaSession.setActionHandler('previoustrack', () => {
        logger.log('📱 Media Session: Previous track');
        previousStation();
      });
      
      logger.log('📱 Media Session: Simple handlers registered');
    }
  }, [currentStation]);

  const value: GlobalPlayerState = {
    currentStation: cast.station ?? currentStation,
    isPlaying: cast.station ? cast.playing : isPlaying,
    isLoading: cast.station ? cast.busy || cast.buffering : isLoading,
    audioElement,
    volume: cast.station ? cast.volume : volume,
    isMuted: cast.station ? cast.muted : isMuted,
    currentTime,
    duration,
    favorites,
    playStation,
    setPageStationQueue,
    pause,
    resume,
    pauseForPreview,
    pauseStation,
    resumeStation,
    setVolume: cast.station ? cast.setVolume : setVolume,
    toggleMute: cast.station ? cast.toggleMute : toggleMute,
    stop,
    stopStation,
    nextStation,
    previousStation,
    canGoToPreviousStation,
    toggleFavorite,
    refreshStream,
    hasError,
    stationMeta,
    playAtLogin,
    globalListeningTime,
    formattedGlobalListeningTime: formatGlobalListeningTime(globalListeningTime),
    isHydrated: !!audioElement
  };

  return (
    <GlobalPlayerContext.Provider value={value}>
      {children}
    </GlobalPlayerContext.Provider>
  );
}

// Hook to use the global player - re-export from shell for consistency
export { useGlobalPlayer } from './useGlobalPlayer.shell';
