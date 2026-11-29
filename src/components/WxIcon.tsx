import React from 'react';
import type { WxIconKey } from '../utils/weather';

const CLOUD_PATH = 'M7 19a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 17.8 9.6 4.7 4.7 0 0 1 17.5 19Z';
const MOON_PATH = 'M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5Z';

export const WxIcon: React.FC<{ kind: WxIconKey; className?: string }> = ({ kind, className = 'w-[1em] h-[1em]' }) => {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      {kind === 'sun' && (
        <>
          <circle cx="12" cy="12" r="4.6" fill="#f5b82e" />
          <path
            d="M12 2.5v2.4M12 19.1v2.4M2.5 12h2.4M19.1 12h2.4M5.3 5.3 7 7M17 17l1.7 1.7M18.7 5.3 17 7M7 17l-1.7 1.7"
            stroke="#f5b82e"
            strokeWidth="2"
            strokeLinecap="round"
            fill="none"
          />
        </>
      )}
      {kind === 'pc' && (
        <>
          <circle cx="8" cy="8" r="3.3" fill="#f5c86a" />
          <path
            d="M8 1.8v1.6M1.8 8h1.6M3.6 3.6l1.1 1.1M12.4 3.6l-1.1 1.1M3.6 12.4l1.1-1.1"
            stroke="#f5c86a"
            strokeWidth="1.6"
            strokeLinecap="round"
            fill="none"
          />
          <g fill="#aab2c5" transform="translate(4 4) scale(.78)">
            <path d={CLOUD_PATH} />
          </g>
        </>
      )}
      {kind === 'cl' && (
        <g fill="#9aa3b8" transform="translate(0 1)">
          <path d={CLOUD_PATH} />
        </g>
      )}
      {kind === 'rn' && (
        <>
          <g fill="#4aa8ff" transform="translate(0 -2.5)">
            <path d={CLOUD_PATH} />
          </g>
          <path
            d="M8.5 18.2l-.8 2.8M12.5 18.2l-.8 2.8M16.5 18.2l-.8 2.8"
            stroke="#4aa8ff"
            strokeWidth="2"
            strokeLinecap="round"
            fill="none"
          />
        </>
      )}
      {kind === 'mn' && (
        <g fill="#b9c2ff">
          <path d={MOON_PATH} />
        </g>
      )}
      {kind === 'cm' && (
        <>
          <g fill="#b9c2ff" transform="translate(1 -.5) scale(.55)">
            <path d={MOON_PATH} />
          </g>
          <g fill="#aab2c5" transform="translate(4 4) scale(.78)">
            <path d={CLOUD_PATH} />
          </g>
        </>
      )}
      {kind === 'fg' && (
        <>
          <g fill="#9aa3b8" transform="translate(0 -3)">
            <path d={CLOUD_PATH} />
          </g>
          <path d="M4 18h16M6.5 21h11" stroke="#9aa3b8" strokeWidth="2" strokeLinecap="round" fill="none" />
        </>
      )}
      {kind === 'sn' && (
        <>
          <g fill="#bfe3ff" transform="translate(0 -3)">
            <path d={CLOUD_PATH} />
          </g>
          <g fill="#bfe3ff">
            <circle cx="8" cy="19" r="1.5" />
            <circle cx="12" cy="21" r="1.5" />
            <circle cx="16" cy="19" r="1.5" />
          </g>
        </>
      )}
      {kind === 'th' && (
        <>
          <g fill="#9aa3b8" transform="translate(0 -3)">
            <path d={CLOUD_PATH} />
          </g>
          <path d="M13 13 9.5 18.5H12L11 23l4.8-6h-2.8L14 13Z" fill="#f5b82e" />
        </>
      )}
    </svg>
  );
};
