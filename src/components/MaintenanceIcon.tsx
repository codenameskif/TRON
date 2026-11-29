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
}> = ({ icon, className = 'w-5 h-5', style }) => {
  switch (icon) {
    case 'filter':
      return <Filter className={className} style={style} />;
    case 'fuel':
      return <Fuel className={className} style={style} />;
    case 'flame':
      return <Flame className={className} style={style} />;
    case 'disc':
      return <Disc className={className} style={style} />;
    case 'droplets':
      return <Droplets className={className} style={style} />;
    case 'snowflake':
      return <Snowflake className={className} style={style} />;
    case 'cog':
      return <Cog className={className} style={style} />;
    case 'battery':
      return <BatteryCharging className={className} style={style} />;
    case 'wind':
      return <Wind className={className} style={style} />;
    case 'shield':
      return <ShieldCheck className={className} style={style} />;
    case 'clipboard':
      return <ClipboardCheck className={className} style={style} />;
    case 'car':
      return <Car className={className} style={style} />;
    case 'gauge':
      return <Gauge className={className} style={style} />;
    case 'zap':
      return <Zap className={className} style={style} />;
    case 'sparkles':
      return <Sparkles className={className} style={style} />;
    case 'wrench':
    default:
      return <Wrench className={className} style={style} />;
  }
};
