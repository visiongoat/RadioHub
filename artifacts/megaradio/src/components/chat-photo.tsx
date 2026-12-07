import { useEffect, useRef, useState } from 'react';
import { Camera, ImageIcon } from 'lucide-react';
import { Dialog, DialogClose, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { apiFetch } from '@/lib/queryClient';

const dialogStyle = 'z-[60] w-[calc(100%-24px)] max-w-md gap-3 rounded-lg border-[#3b3e44] bg-[#101318] p-4 text-white';
const buttonStyle = 'min-h-11 rounded-[5px] bg-white/10 px-4 text-sm font-medium hover:bg-white/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white disabled:opacity-50';

export function ChatPhotoCapture({ language, onCapture, onClose }: {
  language: string; onCapture: (file: File) => void; onClose: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const mounted = useRef(true);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const tr = language === 'tr';

  useEffect(() => {
    mounted.current = true;
    let active = true;
    let stream: MediaStream | undefined;
    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' } } });
        if (!active || !video.current) {
          stream.getTracks().forEach(track => track.stop());
          return;
        }
        video.current.srcObject = stream;
        await video.current.play();
      } catch {
        stream?.getTracks().forEach(track => track.stop());
        if (active) setFailed(true);
      }
    })();
    return () => {
      active = false;
      mounted.current = false;
      stream?.getTracks().forEach(track => track.stop());
    };
  }, []);

  function capture() {
    const source = video.current;
    if (!source?.videoWidth || capturing) return;
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 1600 / Math.max(source.videoWidth, source.videoHeight));
    canvas.width = Math.round(source.videoWidth * scale);
    canvas.height = Math.round(source.videoHeight * scale);
    const context = canvas.getContext('2d');
    if (!context) { setFailed(true); return; }
    context.drawImage(source, 0, 0, canvas.width, canvas.height);
    setCapturing(true);
    canvas.toBlob(blob => {
      if (!mounted.current) return;
      if (blob?.size) onCapture(new File([blob], 'camera.jpg', { type: 'image/jpeg' }));
      else { setCapturing(false); setFailed(true); }
    }, 'image/jpeg', 0.9);
  }

  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent className={dialogStyle} dismiss={<></>} aria-describedby={undefined}>
      <DialogTitle className="font-bold">{tr ? 'Fotoğraf çek' : 'Take a photo'}</DialogTitle>
      {failed ? <p role="alert" className="text-sm text-[#ff829f]">{tr ? 'Kamera açılamadı. İzinleri kontrol edebilir veya bir dosya seçebilirsin.' : 'The camera could not open. Check its permissions or choose a file.'}</p>
        : <video ref={video} onCanPlay={() => setReady(true)} muted playsInline className="aspect-video w-full rounded-md bg-black object-contain" />}
      <div className="flex justify-end gap-2">
        <DialogClose className={buttonStyle}>{tr ? 'Kapat' : 'Close'}</DialogClose>
        {!failed && <button type="button" className={buttonStyle} onClick={capture} disabled={!ready || capturing}>
          <Camera size={17} aria-hidden="true" className="me-2 inline" />{tr ? 'Çek' : 'Capture'}
        </button>}
      </div>
    </DialogContent>
  </Dialog>;
}

export function ChatViewOncePhoto({ reference, opened, language }: { reference: string; opened: boolean; language: string }) {
  const tr = language === 'tr';
  const [photo, setPhoto] = useState<{ image: string; caption?: string }>();
  const [consumed, setConsumed] = useState(false);
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState(false);
  const request = useRef<AbortController | undefined>(undefined);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function openPhoto() {
    if (opened || consumed || request.current) return;
    const referenceId = /^view-once:([a-f0-9]{32})$/.exec(reference)?.[1];
    if (!referenceId) return;
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setFailed(false);
    try {
      const response = await apiFetch(`/api/messages/view-once/${referenceId}/open?format=json`, {
        method: 'POST', signal: controller.signal, cache: 'no-store',
      });
      if (controller.signal.aborted) return;
      if (response.status === 410) { setConsumed(true); return; }
      if (!response.ok) throw new Error('Photo unavailable');
      const value = await response.json();
      if (typeof value.image !== 'string' || !/^data:image\/webp;base64,[A-Za-z0-9+/=]+$/.test(value.image)) throw new Error('Invalid photo');
      if (controller.signal.aborted) return;
      setConsumed(true);
      setPhoto({ image: value.image, caption: typeof value.caption === 'string' ? value.caption : undefined });
    } catch {
      if (!controller.signal.aborted) setFailed(true);
    } finally {
      if (request.current === controller) request.current = undefined;
      if (!controller.signal.aborted) setPending(false);
    }
  }

  const title = tr ? 'Tek görüntülemelik fotoğraf' : 'View-once photo';
  return <>
    <button ref={button} type="button" className={`${buttonStyle} inline-flex items-center gap-2`} onClick={openPhoto} disabled={pending || opened || consumed}>
      <ImageIcon size={16} aria-hidden="true" />
      {opened || consumed ? (tr ? 'Fotoğraf açıldı' : 'Photo opened') : pending ? (tr ? 'Açılıyor…' : 'Opening…') : title}
    </button>
    {failed && <p role="alert" className="mt-1 text-xs text-[#ff829f]">{tr ? 'Fotoğraf açılamadı.' : 'Photo could not be opened.'}</p>}
    {photo && <Dialog open onOpenChange={open => { if (!open) setPhoto(undefined); }}>
      <DialogContent className={dialogStyle} dismiss={<></>} aria-describedby={undefined}
        onCloseAutoFocus={event => {
          event.preventDefault();
          button.current?.closest<HTMLElement>('[role="log"]')?.focus({ preventScroll: true });
        }}>
        <DialogTitle className="font-bold">{title}</DialogTitle>
        <img src={photo.image} alt={title} className="max-h-[65dvh] w-full rounded-md object-contain" draggable={false} />
        {photo.caption && <p dir="auto" className="whitespace-pre-wrap break-words text-sm">{photo.caption}</p>}
        <DialogClose className={`${buttonStyle} justify-self-end`}>{tr ? 'Kapat' : 'Close'}</DialogClose>
      </DialogContent>
    </Dialog>}
  </>;
}
