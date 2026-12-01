import React from 'react';
import {
  BatteryCharging,
  Car,
  ClipboardCheck,
  Cog,
  Disc,
  Droplets,
  Filter,
  Flame,
  Fuel,
  Gauge,
  ShieldCheck,
  Snowflake,
  Sparkles,
  Wind,
  Wrench,
  Zap,
} from 'lucide-react';
import type { MaintenanceIconId } from '../types/launcher';

export const MaintenanceIcon: React.FC<{
  icon: MaintenanceIconId;
  className?: string;
  style?: React.CSSProperties;
  strokeWidth?: number;
}> = ({ icon, className = 'w-5 h-5', style, strokeWidth }) => {
  switch (icon) {
    case 'filter':
      return <Filter className={className} style={style} strokeWidth={strokeWidth} />;
    case 'fuel':
      return <Fuel className={className} style={style} strokeWidth={strokeWidth} />;
    case 'flame':
      return <Flame className={className} style={style} strokeWidth={strokeWidth} />;
    case 'disc':
      return <Disc className={className} style={style} strokeWidth={strokeWidth} />;
    case 'droplets':
      return <Droplets className={className} style={style} strokeWidth={strokeWidth} />;
    case 'snowflake':
      return <Snowflake className={className} style={style} strokeWidth={strokeWidth} />;
    case 'cog':
      return <Cog className={className} style={style} strokeWidth={strokeWidth} />;
    case 'battery':
      return <BatteryCharging className={className} style={style} strokeWidth={strokeWidth} />;
    case 'wind':
      return <Wind className={className} style={style} strokeWidth={strokeWidth} />;
    case 'shield':
      return <ShieldCheck className={className} style={style} strokeWidth={strokeWidth} />;
    case 'clipboard':
      return <ClipboardCheck className={className} style={style} strokeWidth={strokeWidth} />;
    case 'car':
      return <Car className={className} style={style} strokeWidth={strokeWidth} />;
    case 'gauge':
      return <Gauge className={className} style={style} strokeWidth={strokeWidth} />;
    case 'zap':
      return <Zap className={className} style={style} strokeWidth={strokeWidth} />;
    case 'sparkles':
      return <Sparkles className={className} style={style} strokeWidth={strokeWidth} />;
    case 'wrench':
    default:
      return <Wrench className={className} style={style} strokeWidth={strokeWidth} />;
  }
};
