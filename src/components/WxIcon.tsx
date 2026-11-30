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
  animClass: string;
}

const WX_ICON_MAP: Record<WxIconKey, WxVisualConfig> = {
  sun: { Icon: Sun, colorClass: 'text-[#f5b82e]', animClass: 'anim-wx-sun' },
  mn: { Icon: MoonStar, colorClass: 'text-[#b9c2ff]', animClass: 'anim-wx-float' },
  pc: { Icon: CloudSun, colorClass: 'text-[#f5c86a]', animClass: 'anim-wx-float' },
  cm: { Icon: CloudMoon, colorClass: 'text-[#b9c2ff]', animClass: 'anim-wx-float' },
  cl: { Icon: Cloudy, colorClass: 'text-[#9aa3b8]', animClass: 'anim-wx-float' },
  fg: { Icon: CloudFog, colorClass: 'text-[#94a3b8]', animClass: 'anim-wx-float' },
  dz: { Icon: CloudDrizzle, colorClass: 'text-[#60a5fa]', animClass: 'anim-wx-rain' },
  rn: { Icon: CloudRain, colorClass: 'text-[#4aa8ff]', animClass: 'anim-wx-rain' },
  hr: { Icon: CloudRainWind, colorClass: 'text-[#38bdf8]', animClass: 'anim-wx-rain' },
  sr: { Icon: CloudSunRain, colorClass: 'text-[#60a5fa]', animClass: 'anim-wx-rain' },
  mr: { Icon: CloudMoonRain, colorClass: 'text-[#818cf8]', animClass: 'anim-wx-rain' },
  fr: { Icon: CloudHail, colorClass: 'text-[#7dd3fc]', animClass: 'anim-wx-rain' },
  sn: { Icon: CloudSnow, colorClass: 'text-[#bfe3ff]', animClass: 'anim-wx-float' },
  hs: { Icon: Snowflake, colorClass: 'text-[#cfeaff]', animClass: 'anim-wx-sun' },
  th: { Icon: CloudLightning, colorClass: 'text-[#fbbf24]', animClass: 'anim-wx-storm' },
  wd: { Icon: Wind, colorClass: 'text-[#7dd3fc]', animClass: 'anim-wx-wind' },
};

export const WxIcon: React.FC<{
  kind: WxIconKey;
  className?: string;
  animated?: boolean;
  strokeWidth?: number;
}> = ({ kind, className = 'w-[1em] h-[1em]', animated = true, strokeWidth = 1.9 }) => {
  const { Icon, colorClass, animClass } = WX_ICON_MAP[kind] || WX_ICON_MAP.cl;
  return (
    <span className={`inline-flex items-center justify-center shrink-0 ${className}`} aria-hidden="true">
      <Icon
        className={`w-full h-full ${colorClass} ${animated ? animClass : ''}`}
        strokeWidth={strokeWidth}
      />
    </span>
  );
};
