import {
  Briefcase,
  Compass,
  Gamepad2,
  Landmark,
  Music,
  Sparkles,
  Trophy,
  Utensils,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { EVENT_CATEGORIES } from '../data/catalog';
import type { CategoryGroup, EventFormat, EventItem } from '../types/models';

export interface CategoryGroupMeta {
  id: CategoryGroup;
  label: string;
  shortLabel: string;
  description: string;
  icon: LucideIcon;
  defaultPosterUrl: string;
  defaultFormat: EventFormat;
}

export const CATEGORY_GROUP_META: CategoryGroupMeta[] = [
  {
    id: 'SPORTS',
    label: 'Sports',
    shortLabel: 'Sports',
    description: 'Cricket, Football, Combat Sports, Tennis, Racing & Athletics',
    icon: Trophy,
    defaultPosterUrl: '/src/assets/images/poster_cricket_clash_1795959371627.jpg',
    defaultFormat: 'tournament',
  },
  {
    id: 'GAMING',
    label: 'Gaming & Esports',
    shortLabel: 'Esports',
    description: 'PUBG Mobile, Free Fire, Valorant, CS2, FIFA, Chess & Leagues',
    icon: Gamepad2,
    defaultPosterUrl: '/src/assets/images/poster_esports_arena_1795959373820.jpg',
    defaultFormat: 'tournament',
  },
  {
    id: 'MUSIC_FESTIVALS',
    label: 'Music & Festivals',
    shortLabel: 'Music',
    description: 'Concerts, Music Festivals, Qawwali, Naat, Sufi, Classical & DJs',
    icon: Music,
    defaultPosterUrl: '/src/assets/images/poster_music_festival_1795959371418.jpg',
    defaultFormat: 'festival',
  },
  {
    id: 'CULTURAL_RELIGIOUS',
    label: 'Cultural & Religious',
    shortLabel: 'Cultural',
    description: 'Cultural & Heritage Festivals, Eid, Basant & Community Gatherings',
    icon: Landmark,
    defaultPosterUrl: '/src/assets/images/poster_cultural_heritage_1796573665591.jpg',
    defaultFormat: 'festival',
  },
  {
    id: 'FOOD_LIFESTYLE',
    label: 'Food & Lifestyle',
    shortLabel: 'Food',
    description: 'Food Festivals, BBQ Competitions, Street Food & Fashion Shows',
    icon: Utensils,
    defaultPosterUrl: '/src/assets/images/poster_food_festival_1796573666065.jpg',
    defaultFormat: 'festival',
  },
  {
    id: 'ENTERTAINMENT',
    label: 'Entertainment',
    shortLabel: 'Shows',
    description: 'Comedy, Theatre, Magic Shows, Cinema & Family Entertainment',
    icon: Sparkles,
    defaultPosterUrl: '/src/assets/images/poster_comedy_theatre_1796573665521.jpg',
    defaultFormat: 'standard',
  },
  {
    id: 'BUSINESS_EDUCATION',
    label: 'Business & Education',
    shortLabel: 'Business',
    description: 'Tech Conferences, Summits, Startups, Expos, Seminars & Career Fairs',
    icon: Briefcase,
    defaultPosterUrl: '/src/assets/images/poster_tech_conference_1795959373362.jpg',
    defaultFormat: 'standard',
  },
  {
    id: 'OTHER',
    label: 'Other Events',
    shortLabel: 'Other',
    description: 'Auto Shows, Art Exhibitions, Charity Events & Trade Fairs',
    icon: Compass,
    defaultPosterUrl: '/src/assets/images/poster_auto_art_expo_1796573665369.jpg',
    defaultFormat: 'standard',
  },
];

export function getCategoryGroupMeta(group: CategoryGroup): CategoryGroupMeta {
  return CATEGORY_GROUP_META.find((g) => g.id === group) || CATEGORY_GROUP_META[CATEGORY_GROUP_META.length - 1];
}

export function getDefaultPosterForCategory(group: CategoryGroup, categoryName: string): string {
  const lower = categoryName.toLowerCase();
  if (lower.includes('football') || lower.includes('rugby')) {
    return '/src/assets/images/poster_football_derby_1795959372028.jpg';
  }
  if (lower.includes('boxing') || lower.includes('mma') || lower.includes('wrestling')) {
    return '/src/assets/images/poster_mma_combat_arena_1796573667471.jpg';
  }
  if (lower.includes('qawwali') || lower.includes('naat') || lower.includes('sufi') || lower.includes('classical')) {
    return '/src/assets/images/poster_sufi_qawwali_1796573665658.jpg';
  }
  if (lower.includes('stadium') || lower.includes('athletics') || lower.includes('racing')) {
    return '/src/assets/images/hero_stadium_night_1795959371862.jpg';
  }
  return getCategoryGroupMeta(group).defaultPosterUrl;
}

export function getSuggestedFormatForCategory(group: CategoryGroup, categoryName: string): EventFormat {
  const lower = categoryName.toLowerCase();
  if (lower.includes('competition') || lower.includes('tournament')) return 'tournament';
  if (lower.includes('festival') || lower.includes('eid') || lower.includes('basant')) return 'festival';
  return getCategoryGroupMeta(group).defaultFormat;
}

export function resolveEffectiveGroup(evt: Pick<EventItem, 'categoryGroup' | 'category'>): CategoryGroup {
  const exactCat = EVENT_CATEGORIES.find((c) => c.name.toLowerCase() === (evt.category || '').toLowerCase());
  if (exactCat) return exactCat.group;
  const lower = (evt.category || '').toLowerCase();
  if (lower === 'concerts' || lower === 'music festivals') return 'MUSIC_FESTIVALS';
  if (lower === 'conferences') return 'BUSINESS_EDUCATION';
  if (lower === 'live shows' || lower === 'entertainment events') return 'ENTERTAINMENT';
  if (lower === 'exhibitions') return 'OTHER';
  if (lower === 'fifa / ea sports fc' || lower === 'esports tournaments') return 'GAMING';
  return evt.categoryGroup;
}

export function matchesCategoryFilter(
  evt: Pick<EventItem, 'categoryGroup' | 'category'>,
  selectedGroup: 'ALL' | CategoryGroup,
  selectedCategory: string
): boolean {
  if (selectedGroup !== 'ALL') {
    const effective = resolveEffectiveGroup(evt);
    if (evt.categoryGroup !== selectedGroup && effective !== selectedGroup) {
      return false;
    }
  }
  if (selectedCategory !== 'ALL') {
    const target = selectedCategory.toLowerCase();
    const evtCat = (evt.category || '').toLowerCase();
    if (evtCat === target) return true;
    // Graceful legacy aliases so older events still match upgraded taxonomy filters
    if (target === 'music concerts' && evtCat === 'concerts') return true;
    if (target === 'technology conferences' && evtCat === 'conferences') return true;
    if ((target === 'fifa' || target === 'ea sports fc') && evtCat === 'fifa / ea sports fc') return true;
    if (target === 'other gaming competitions' && evtCat === 'esports tournaments') return true;
    if (target === 'art exhibitions' && evtCat === 'exhibitions') return true;
    return false;
  }
  return true;
}

export function isTournamentEvent(evt: Pick<EventItem, 'eventFormat' | 'categoryGroup' | 'category' | 'tournamentMeta'>): boolean {
  if (evt.eventFormat === 'tournament') return true;
  if (evt.eventFormat === 'festival' || evt.eventFormat === 'standard') return false;
  if (evt.tournamentMeta && (evt.tournamentMeta.tournamentName || evt.tournamentMeta.prizePool || evt.tournamentMeta.gameOrSport)) {
    return true;
  }
  if (evt.categoryGroup === 'SPORTS' || evt.categoryGroup === 'GAMING') return true;
  const lower = (evt.category || '').toLowerCase();
  return lower.includes('competition') || lower.includes('tournament');
}

export function isFestivalEvent(evt: Pick<EventItem, 'eventFormat' | 'categoryGroup' | 'category' | 'festivalMeta'>): boolean {
  if (evt.eventFormat === 'festival') return true;
  if (evt.eventFormat === 'tournament' || evt.eventFormat === 'standard') return false;
  if (evt.festivalMeta && (evt.festivalMeta.festivalName || evt.festivalMeta.festivalType || (evt.festivalMeta.performers && evt.festivalMeta.performers.length > 0))) {
    return true;
  }
  const lower = (evt.category || '').toLowerCase();
  return (
    lower.includes('festival') ||
    lower === 'eid events' ||
    lower === 'basant' ||
    lower === 'qawwali' ||
    lower === 'naat' ||
    lower === 'religious gatherings'
  );
}
