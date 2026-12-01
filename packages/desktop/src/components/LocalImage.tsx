import { useEffect, useState } from 'react';
import { Image as ImageIcon } from 'lucide-react';

interface LocalImageProps {
  filePath?: string;
  alt?: string;
  className?: string;
}

const imageCache = new Map<string, string>();

export function LocalImage({ filePath, alt = '', className = '' }: LocalImageProps) {
  const [src, setSrc] = useState<string>(() => (filePath ? imageCache.get(filePath) || '' : ''));

  useEffect(() => {
    if (!filePath) {
      setSrc('');
      return;
    }
    if (/^(https?:|data:)/i.test(filePath)) {
      setSrc(filePath);
      return;
    }
    const cached = imageCache.get(filePath);
    if (cached) {
      setSrc(cached);
      return;
    }
    let cancelled = false;
    window.easywrite.readImageAsDataUrl(filePath).then((dataUrl) => {
      if (!cancelled && dataUrl) {
        imageCache.set(filePath, dataUrl);
        setSrc(dataUrl);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [filePath]);

  if (!src) {
    return (
      <div
        className={`flex items-center justify-center rounded-lg border border-dashed border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-muted)] ${className}`}
      >
        <ImageIcon className="h-5 w-5 opacity-60" />
      </div>
    );
  }

  return <img src={src} alt={alt} className={className} />;
}
