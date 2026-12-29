import { useEffect, useRef } from 'react';
import videojs from 'video.js';
import type Player from 'video.js/dist/types/player';
import 'video.js/dist/video-js.css';

interface AvenVideoPlayerProps {
  src: string;
  title?: string;
  poster?: string;
  className?: string;
}

function inferVideoType(src: string, title?: string): string | undefined {
  const hint = (title || src).toLowerCase().split('?')[0].split('#')[0];
  if (hint.endsWith('.webm')) return 'video/webm';
  if (hint.endsWith('.ogg') || hint.endsWith('.ogv')) return 'video/ogg';
  if (hint.endsWith('.mov')) return 'video/quicktime';
  if (hint.endsWith('.m3u8')) return 'application/x-mpegURL';
  if (hint.endsWith('.mp4') || hint.endsWith('.m4v')) return 'video/mp4';
  // Omit explicit type for opaque blob/data URLs so browser sniffs cleanly
  if (src.startsWith('blob:') || src.startsWith('data:')) return undefined;
  return 'video/mp4';
}

export function AvenVideoPlayer({ src, title, poster, className = '' }: AvenVideoPlayerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<Player | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const mimeType = inferVideoType(src, title);
    const source = mimeType ? { src, type: mimeType } : { src };

    if (!playerRef.current) {
      const videoElement = document.createElement('video-js');
      videoElement.classList.add('video-js', 'vjs-aven');
      videoElement.setAttribute('playsinline', '');
      if (title) {
        videoElement.setAttribute('aria-label', title);
      }
      container.innerHTML = '';
      container.appendChild(videoElement);

      const player = videojs(videoElement, {
        controls: true,
        preload: 'metadata',
        responsive: true,
        fluid: false,
        fill: true,
        bigPlayButton: true,
        playbackRates: [0.75, 1, 1.25, 1.5, 2],
        poster: poster || undefined,
        sources: [source],
        controlBar: {
          children: [
            'playToggle',
            'volumePanel',
            'currentTimeDisplay',
            'timeDivider',
            'durationDisplay',
            'progressControl',
            'playbackRateMenuButton',
            'pictureInPictureToggle',
            'fullscreenToggle',
          ],
          volumePanel: {
            inline: true,
          },
        },
        userActions: {
          hotkeys: true,
        },
      });

      playerRef.current = player;
    } else {
      const player = playerRef.current;
      player.src(source);
      if (poster) {
        player.poster(poster);
      }
    }
  }, [src, title, poster]);

  useEffect(() => {
    return () => {
      const player = playerRef.current;
      if (player && !player.isDisposed()) {
        player.dispose();
        playerRef.current = null;
      }
    };
  }, []);

  return (
    <div
      className={`aven-video-shell relative w-full aspect-video max-h-[420px] rounded-[16px] overflow-hidden border border-[var(--border-hairline)] bg-[#0D1014] focus-within:border-[var(--border-strong)] transition-colors ${className}`}
    >
      <div ref={containerRef} className="w-full h-full" />
    </div>
  );
}
