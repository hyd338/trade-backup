import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';

interface QrCodeCanvasProps {
  value: string;
  size?: number;
  label?: string;
}

export const QrCodeCanvas: React.FC<QrCodeCanvasProps> = ({ value, size = 176, label }) => {
  const [dataUrl, setDataUrl] = useState<string>('');

  useEffect(() => {
    let active = true;
    if (!value) {
      setDataUrl('');
      return;
    }
    QRCode.toDataURL(value, {
      width: size * 2,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0B0E11',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setDataUrl('');
      });

    return () => {
      active = false;
    };
  }, [value, size]);

  return (
    <div className="inline-flex flex-col items-center">
      <div
        className="bg-white p-2.5 rounded-xl border-2 border-[#F0B90B]/50 shadow-lg flex items-center justify-center"
        style={{ width: size + 20, height: size + 20 }}
      >
        {dataUrl ? (
          <img
            src={dataUrl}
            alt={label || 'Deposit QR Code'}
            width={size}
            height={size}
            className="block rounded-md"
          />
        ) : (
          <div className="text-[11px] text-[#848E9C] font-mono">Generating QR...</div>
        )}
      </div>
      {label && <div className="text-[11px] font-mono text-[#848E9C] mt-1.5">{label}</div>}
    </div>
  );
};
