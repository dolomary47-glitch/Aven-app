import alpineLakeImg from '../assets/images/bg_misty_alpine_1798545806312.jpg';
import coastalDuskImg from '../assets/images/bg_coastal_dusk_1798545806965.jpg';
import morningLightImg from '../assets/images/bg_sage_light_1798545807600.jpg';
import nordicCanopyImg from '../assets/images/bg_dark_canopy_1798545807437.jpg';
import frostedGlassImg from '../assets/images/bg_abstract_glass_1798545810244.jpg';
import desertDawnImg from '../assets/images/bg_desert_dawn_1798545808233.jpg';

export interface WallpaperPreset {
  id: string;
  label: string;
  url: string;
}

export const WALLPAPER_PRESETS: WallpaperPreset[] = [
  { id: 'alpine-lake', label: 'Alpine Lake', url: alpineLakeImg },
  { id: 'coastal-dusk', label: 'Coastal Dusk', url: coastalDuskImg },
  { id: 'morning-light', label: 'Morning Light', url: morningLightImg },
  { id: 'nordic-canopy', label: 'Nordic Canopy', url: nordicCanopyImg },
  { id: 'frosted-glass', label: 'Frosted Glass', url: frostedGlassImg },
  { id: 'desert-dawn', label: 'Desert Dawn', url: desertDawnImg },
];

export function getWallpaperPresetUrl(id?: string): string | null {
  if (!id) return null;
  return WALLPAPER_PRESETS.find((w) => w.id === id)?.url ?? null;
}
