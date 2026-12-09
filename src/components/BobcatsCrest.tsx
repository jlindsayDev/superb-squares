import { useState } from 'react';

interface BobcatsCrestProps {
  className?: string;
}

const CREST_SRC = '/src/assets/images/bobcats_crest_1796852248450.jpg';

export function BobcatsCrest({ className = 'w-12 h-12' }: BobcatsCrestProps) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        className={`${className} rounded-xl bg-field-800 border border-gold-500/60 flex items-center justify-center shrink-0`}
        aria-label="Bobcats Softball Emblem"
      >
        <svg viewBox="0 0 40 40" className="w-3/4 h-3/4" fill="none" aria-hidden="true">
          <path
            d="M20 4L34 10V21C34 29 27.8 34.4 20 37C12.2 34.4 6 29 6 21V10L20 4Z"
            fill="#14452F"
            stroke="#D4A017"
            strokeWidth="2.5"
          />
          <text
            x="20"
            y="25"
            textAnchor="middle"
            fill="#D4A017"
            fontFamily="Barlow Condensed, sans-serif"
            fontWeight="700"
            fontSize="16"
          >
            BC
          </text>
        </svg>
      </div>
    );
  }

  return (
    <img
      src={CREST_SRC}
      alt="Bobcats Softball varsity shield crest"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${className} object-contain rounded-lg bg-white shrink-0`}
    />
  );
}
