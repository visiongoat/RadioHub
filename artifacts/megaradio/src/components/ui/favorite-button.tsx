import { useState, useEffect, memo, lazy, Suspense } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { useTranslation } from "@/hooks/useTranslation";
import { useFavoriteState } from "@/hooks/useFavoriteState";
import { trackStationFavorite } from "@/lib/analytics";
import { invalidateCommunityProfiles } from '@/lib/community-profile';
import { acquireFavoriteMutation, favoriteNotificationText } from '@/lib/favorite-notification';
import fav60Icon from "@assets/fav60.png";

// A closed auth dialog must not download/initialize forms for every station
// card. After the first open keep it mounted, preserving form state on close.
const AuthModal = lazy(() => import("@/components/auth/auth-modal"));

interface FavoriteButtonProps {
  stationId: string;
  className?: string;
  customIcon?: string; // Optional custom icon from Figma design
  size?: 'default' | 'mobile';
  iconSizeOverride?: string; // Override icon size for mini player
  borderWidth?: string; // Override border width
  appearance?: 'default' | 'mini-player';
}

const FavoriteButton = memo(function FavoriteButton({ stationId, className = "", customIcon, size = 'default', iconSizeOverride, borderWidth = '1.5px', appearance = 'default' }: FavoriteButtonProps) {
  const miniPlayer = appearance === 'mini-player';
  // Figma: mobile icon 18.74x18.74, default icon 24x24
  const iconSize = iconSizeOverride || (size === 'mobile' ? '18.74px' : '24px');
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [hasOpenedAuthModal, setHasOpenedAuthModal] = useState(false);
  const [pendingFavorite, setPendingFavorite] = useState<string | null>(null);
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { t, language, localeTranslations } = useTranslation();

  const { user, favoriteStationIds } = useFavoriteState();
  const isFavorited = favoriteStationIds.has(stationId);
  const feedback = favoriteNotificationText(language, localeTranslations);

  // Add to favorites mutation
  const addToFavoritesMutation = useMutation({
    mutationFn: async () => {
      const release = acquireFavoriteMutation(queryClient, user?._id || '', stationId);
      if (!release) return { duplicate: true };
      try {
        const response = await apiRequest('POST', '/api/user/favorites', { body: { stationId } });
        return { ...await response.json(), release };
      } catch (error) { release(); throw error; }
    },
    onSuccess: (data: any) => {
      if (data.duplicate) return;
      // This metadata was always cache-only (enabled:false). Read its latest
      // value only when a notification is needed, without a per-card observer.
      const stationData = queryClient.getQueryData<any>(['/api/stations', stationId]);
      if (!data.alreadyFavorited) {
        // One quiet, localized confirmation instead of two overlapping toast
        // systems (the former rich service also hardcoded English and reloaded
        // the document when opening Favorites).
        toast({
          title: feedback.added,
          description: stationData?.name || feedback.addedDescription,
          variant: 'favorite',
          type: 'background',
          duration: 3200,
          closeLabel: feedback.close,
        });

        // Reuse cached metadata for analytics and the existing push integration.
        const stationName = stationData?.name || "Unknown Station";
        const stationCountry = stationData?.country || "";
        
        // Track analytics event
        trackStationFavorite(stationName, stationCountry, 'add');
        
        // Send push notification about favorite addition if user has subscribed
        const sendFavoriteNotification = async () => {
          try {
            const response = await fetch('/api/push/favorite-added', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              credentials: 'include',
              body: JSON.stringify({
                stationId,
                stationName: stationName,
                country: stationCountry,
                genre: stationData?.genre,
                favicon: stationData?.favicon
              })
            });
            
            if (response.ok) {
              // Push notification sent for favorite addition
            }
          } catch (error) {
            // Push notification not sent (user may not be subscribed)
          }
        };
        
        sendFavoriteNotification();
      }
      // Invalidate ALL favorites queries (with any parameters)
      const refreshed = queryClient.invalidateQueries({
        predicate: (query) => query.queryKey[0] === '/api/user/favorites'
      });
      invalidateCommunityProfiles(queryClient);
      return refreshed;
    },
    onSettled: (data) => data?.release?.(),
    onError: (error: any) => {
      // Don't show error if it's just already favorited
      if (!error.message?.includes('already')) {
        toast({
          title: t('general_error') || "Error",
          description: t('favorites_failed_to_add') || "Failed to add station to favorites",
          variant: "destructive",
        });
      }
    },
  });

  // Remove from favorites mutation
  const removeFromFavoritesMutation = useMutation({
    mutationFn: async () => {
      const release = acquireFavoriteMutation(queryClient, user?._id || '', stationId);
      if (!release) return { duplicate: true };
      try {
        await apiRequest('DELETE', `/api/user/favorites/${stationId}`);
        return { release };
      } catch (error) { release(); throw error; }
    },
    onSuccess: (data) => {
      if (data.duplicate) return;
      const stationData = queryClient.getQueryData<any>(['/api/stations', stationId]);
      toast({
        title: feedback.removed,
        description: stationData?.name || feedback.removedDescription,
        variant: 'favorite-removed',
        type: 'background',
        duration: 3200,
        closeLabel: feedback.close,
      });
      
      // Reuse cached metadata without making a per-station request.
      const stationName = stationData?.name || "Unknown Station";
      
      // Track analytics event
      trackStationFavorite(stationName, stationData?.country || "", 'remove');
      
      // Cache will be updated automatically by invalidation
      // Invalidate ALL favorites queries (with any parameters)
      const refreshed = queryClient.invalidateQueries({
        predicate: (query) => query.queryKey[0] === '/api/user/favorites'
      });
      invalidateCommunityProfiles(queryClient);
      return refreshed;
    },
    onSettled: (data) => data?.release?.(),
    onError: () => {
      toast({
        title: t('general_error') || "Error",
        description: t('favorites_failed_to_remove') || "Failed to remove station from favorites",
        variant: "destructive",
      });
    },
  });

  // Auto-add to favorites after successful login
  useEffect(() => {
    if (user && pendingFavorite === stationId && !addToFavoritesMutation.isPending && !isFavorited) {
      // User just logged in and this station was pending to be favorited
      setPendingFavorite(null);
      // Add to favorites immediately, but only if not already favorited and not currently adding
      addToFavoritesMutation.mutate();
    }
  }, [user, pendingFavorite, stationId, addToFavoritesMutation, isFavorited]);

  // Close auth modal when user is authenticated
  useEffect(() => {
    if (user && showAuthModal) {
      setShowAuthModal(false);
    }
  }, [user, showAuthModal]);

  const handleFavoriteClick = (e: React.MouseEvent) => {
    e.stopPropagation();

    // Prevent multiple clicks while loading
    if (isLoading) {
      return;
    }

    // Check if user is authenticated
    if (!user) {
      // Store which station should be favorited after login
      setPendingFavorite(stationId);
      setHasOpenedAuthModal(true);
      setShowAuthModal(true);
      return;
    }

    // Toggle favorite status
    if (isFavorited) {
      removeFromFavoritesMutation.mutate();
    } else {
      addToFavoritesMutation.mutate();
    }
  };

  const isLoading = addToFavoritesMutation.isPending || removeFromFavoritesMutation.isPending;
  const favoriteLabel = isFavorited
    ? t('favorites_remove_from_favorites', 'Remove from favorites')
    : t('favorites_add_to_favorites', 'Add to favorites');

  return (
    <>
      <button
        onClick={handleFavoriteClick}
        disabled={isLoading}
        className={`relative flex items-center justify-center rounded-full ${miniPlayer ? 'mini-player-favorite border-white/[0.17] bg-white/10 hover:border-[#FF4199]' : 'border-black hover:border-[#FF4199] bg-black'} transition-colors ${className}`}
        style={{ borderWidth, borderStyle: 'solid' }}
        title={favoriteLabel}
        aria-label={favoriteLabel}
        aria-pressed={isFavorited}
      >
        {isLoading ? (
          <div className="w-5 h-5 border-2 border-gray-400 border-t-[#FF4199] rounded-full animate-spin" />
        ) : (
          <img 
            src={customIcon || fav60Icon} 
            alt=""
            aria-hidden="true"
            className={`transition-all ${miniPlayer ? '' : !iconSizeOverride && size === 'default' && customIcon ? 'w-full h-full' : !iconSizeOverride && size === 'default' ? 'w-5 h-5 sm:w-6 sm:h-6' : ''}`}
            style={{
              ...(miniPlayer ? {} : iconSizeOverride ? { width: iconSizeOverride, height: iconSizeOverride } : size === 'mobile' ? { width: '18.74px', height: '18.74px' } : {}),
              filter: miniPlayer ? (isFavorited ? 'none' : 'brightness(0) invert(1)') : isFavorited ? 'brightness(0) saturate(100%) invert(47%) sepia(95%) saturate(2054%) hue-rotate(310deg) brightness(101%) contrast(101%)' : 'none',
              opacity: isFavorited ? 1 : 0.7
            }}
          />
        )}
      </button>

      {hasOpenedAuthModal && <Suspense fallback={null}><AuthModal
        isOpen={showAuthModal}
        onClose={() => {
          setShowAuthModal(false);
          setPendingFavorite(null); // Clear pending if user cancels
        }}
        onSuccess={() => {
          // Don't close modal here - the auth modal will handle it
          // The useEffect will trigger the favorite addition after login
        }}
      /></Suspense>}
    </>
  );
});

export default FavoriteButton;
