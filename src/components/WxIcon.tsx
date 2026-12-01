import React from 'react';
import {
  CloudDrizzle,
  CloudFog,
  CloudHail,
  CloudLightning,
  CloudMoon,
  CloudMoonRain,
  CloudRain,
  CloudRainWind,
  CloudSnow,
  CloudSun,
  CloudSunRain,
  Cloudy,
  MoonStar,
  Snowflake,
  Sun,
  Wind,
  type LucideIcon,
} from 'lucide-react';
import type { WxIconKey } from '../utils/weather';

interface WxVisualConfig {
  Icon: LucideIcon;
  colorClass: string;
}

const WX_ICON_MAP: Record<WxIconKey, WxVisualConfig> = {
  sun: { Icon: Sun, colorClass: 'text-[#f5b82e]' },
  mn: { Icon: MoonStar, colorClass: 'text-[#b9c2ff]' },
  pc: { Icon: CloudSun, colorClass: 'text-[#f5c86a]' },
  cm: { Icon: CloudMoon, colorClass: 'text-[#b9c2ff]' },
  cl: { Icon: Cloudy, colorClass: 'text-[#9aa3b8]' },
  fg: { Icon: CloudFog, colorClass: 'text-[#94a3b8]' },
  dz: { Icon: CloudDrizzle, colorClass: 'text-[#60a5fa]' },
  rn: { Icon: CloudRain, colorClass: 'text-[#4aa8ff]' },
  hr: { Icon: CloudRainWind, colorClass: 'text-[#38bdf8]' },
  sr: { Icon: CloudSunRain, colorClass: 'text-[#60a5fa]' },
  mr: { Icon: CloudMoonRain, colorClass: 'text-[#818cf8]' },
  fr: { Icon: CloudHail, colorClass: 'text-[#7dd3fc]' },
  sn: { Icon: CloudSnow, colorClass: 'text-[#bfe3ff]' },
  hs: { Icon: Snowflake, colorClass: 'text-[#cfeaff]' },
  th: { Icon: CloudLightning, colorClass: 'text-[#fbbf24]' },
  wd: { Icon: Wind, colorClass: 'text-[#7dd3fc]' },
};

export const WxIcon: React.FC<{
  kind: WxIconKey;
  className?: string;
  animated?: boolean;
  strokeWidth?: number;
}> = ({ kind, className = 'w-[1em] h-[1em]', animated: _animated, strokeWidth = 1.9 }) => {
  void _animated;
  const { Icon, colorClass } = WX_ICON_MAP[kind] || WX_ICON_MAP.cl;
  return (
    <span className={`inline-flex items-center justify-center shrink-0 ${className}`} aria-hidden="true">
      <Icon className={`w-full h-full ${colorClass}`} strokeWidth={strokeWidth} />
    </span>
  );
};
