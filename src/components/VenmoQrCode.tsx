import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

interface VenmoQrCodeProps {
  url: string;
  handle: string;
  size?: number;
  fgColor?: string;
}

export function VenmoQrCode({
  url,
  handle,
  size = 168,
  fgColor = '#14452F',
}: VenmoQrCodeProps) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(url, {
      width: size * 2,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: fgColor,
        light: '#FFFFFF',
      },
    })
      .then((generated) => {
        if (active) setDataUrl(generated);
      })
      .catch(() => {
        if (active) setDataUrl(null);
      });
    return () => {
      active = false;
    };
  }, [url, size, fgColor]);

  if (!dataUrl) {
    return (
      <div
        style={{ width: size, height: size }}
        className="rounded-xl border border-hairline bg-chalk flex items-center justify-center text-xs text-ink-muted"
      >
        Generating QR…
      </div>
    );
  }

  return (
    <img
      src={dataUrl}
      width={size}
      height={size}
      alt={`Scannable Venmo QR code for ${handle}`}
      className="rounded-xl border border-hairline bg-white block"
    />
  );
}
