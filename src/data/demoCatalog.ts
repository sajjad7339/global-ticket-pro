import type { EventItem, TicketTierName, TicketType } from '../types/models';
import { getDefaultPosterForCategory } from '../utils/categoryMeta';

interface DemoSeedSpec {
  id: string;
  title: string;
  shortDescription: string;
  categoryGroup: EventItem['categoryGroup'];
  category: string;
  eventFormat: 'tournament' | 'festival';
  country: string;
  city: string;
  venue: string;
  eventDate: string;
  eventTime: string;
  doorsOpenTime: string;
  featured?: boolean;
  trending?: boolean;
  minimumAge?: number;
  basePrice: number;
  totalQuantity: number;
  teams: string[];
  highlights: string[];
  description: string;
  tournamentMeta?: EventItem['tournamentMeta'];
  festivalMeta?: EventItem['festivalMeta'];
  tiers: { name: TicketTierName; price: number; quantity: number; perks: string }[];
}

const DEMO_SPECS: DemoSeedSpec[] = [
  // 12 SPORTS TOURNAMENTS
  {
    id: 'demo_sports_cricket_2027',
    title: 'DEMO: Global T20 Premier Cup Showcase',
    shortDescription: 'Sample T20 cricket tournament format with knockout bracket, player registration, and spectator stands.',
    categoryGroup: 'SPORTS',
    category: 'Cricket',
    eventFormat: 'tournament',
    country: 'AE',
    city: 'Dubai',
    venue: 'Sample Cricket Ground (Demo Venue)',
    eventDate: '2027-02-10',
    eventTime: '19:00',
    doorsOpenTime: '17:30',
    featured: true,
    trending: true,
    basePrice: 15,
    totalQuantity: 1200,
    teams: ['Sample Falcons XI', 'Sample Strikers XI', 'Sample Royals XI', 'Sample Crescent XI'],
    highlights: ['Floodlight T20 Group & Final Matches', 'Player Squad Registration Showcase', 'VIP Hospitality Pavilion'],
    description: `## Tournament Overview
This DEMO listing demonstrates a multi-team T20 Cricket Championship setup with spectator seating and competitor entry passes.

## Match Structure & Rules
- Four sample squads compete across two semi-finals and a floodlit championship final.
- Standard 20-over powerplay and DLS tie-breaker regulations apply.
- Registered players must check in 60 minutes before match toss with valid photo ID.`,
    tournamentMeta: {
      tournamentName: 'DEMO Global T20 Premier Cup',
      gameOrSport: 'Cricket (T20)',
      registrationDeadline: '2027-02-01',
      prizePool: '$15,000 USD (Demo)',
      entryFeeNote: '$25 Player Entry · $120 Team Registration · Spectator passes from $15',
      matchSchedule: '17:30 Gates Open · 19:00 Semi-Final 1 · Next Day 19:30 Grand Final',
      tournamentRulesSummary: '20 overs per side, max 4 overs per bowler, official ICC-style fielding restrictions.',
    },
    tiers: [
      { name: 'General Admission', price: 15, quantity: 900, perks: 'Main Stand Spectator Access (Demo)' },
      { name: 'VIP', price: 75, quantity: 200, perks: 'Pavilion Lounge Seating (Demo)' },
      { name: 'Team Registration', price: 120, quantity: 100, perks: '15-Player Squad Slot (Demo)' },
    ],
  },
  {
    id: 'demo_sports_football_2027',
    title: 'DEMO: International 7s Football Invitational',
    shortDescription: 'Sample club football knockout cup featuring city squad brackets and supporter sections.',
    categoryGroup: 'SPORTS',
    category: 'Football',
    eventFormat: 'tournament',
    country: 'GB',
    city: 'Manchester',
    venue: 'Sample North Pitch Arena (Demo Venue)',
    eventDate: '2027-02-18',
    eventTime: '18:00',
    doorsOpenTime: '16:30',
    trending: true,
    basePrice: 20,
    totalQuantity: 1500,
    teams: ['Demo City United', 'Demo Albion FC', 'Demo Northern Rovers', 'Demo Athletic XI'],
    highlights: ['Single-Elimination Knockout Bracket', 'Supporter Terrace & VIP Box', 'Youth Skills Fan Zone'],
    description: `## Event Summary
A sample DEMO football tournament demonstrating club match scheduling, team squad entry tiers, and spectator QR ticketing.

## Competition Rules
- 7-a-side rolling substitution format with two 25-minute halves.
- Direct penalty shootout in case of level scores at full time.`,
    tournamentMeta: {
      tournamentName: 'DEMO International 7s Football Cup',
      gameOrSport: 'Football',
      registrationDeadline: '2027-02-10',
      prizePool: '$10,000 USD (Demo)',
      entryFeeNote: '$95 Team Registration · Spectator GA from $20',
      matchSchedule: 'Quarter-finals 14:00 · Semi-finals 17:00 · Final 19:30',
      tournamentRulesSummary: 'FIFA futsal/7s hybrid rules; shin guards mandatory for all registered players.',
    },
    tiers: [
      { name: 'General Admission', price: 20, quantity: 1200, perks: 'Main Concourse Seating (Demo)' },
      { name: 'VIP', price: 90, quantity: 200, perks: 'Touchline Hospitality (Demo)' },
      { name: 'Team Registration', price: 95, quantity: 100, perks: '10-Player Matchday Roster (Demo)' },
    ],
  },
  {
    id: 'demo_sports_tennis_2027',
    title: 'DEMO: Open Hardcourt Tennis Masters',
    shortDescription: 'Sample singles and doubles hardcourt championship with court-side seating and player qualifiers.',
    categoryGroup: 'SPORTS',
    category: 'Tennis',
    eventFormat: 'tournament',
    country: 'AU',
    city: 'Melbourne',
    venue: 'Sample Hardcourt Center (Demo Venue)',
    eventDate: '2027-02-24',
    eventTime: '14:00',
    doorsOpenTime: '12:30',
    basePrice: 25,
    totalQuantity: 800,
    teams: ['Men’s Singles Bracket', 'Women’s Singles Bracket', 'Mixed Doubles Draw'],
    highlights: ['Best-of-Three Tiebreak Sets', 'Center Court VIP Boxes', 'Open Qualifier Entry'],
    description: `## Championship Format
Sample DEMO tennis tournament listing showcasing singles and doubles draws on championship hardcourts.

## Entry & Ticketing
- Solo competitors register via Player Entry.
- Spectators select General Admission or Court-Side VIP.`,
    tournamentMeta: {
      tournamentName: 'DEMO Hardcourt Tennis Masters',
      gameOrSport: 'Tennis',
      registrationDeadline: '2027-02-15',
      prizePool: '$12,000 USD (Demo)',
      entryFeeNote: '$30 Player Entry · Spectator tickets from $25',
      matchSchedule: 'Qualifiers 10:00 · Main Draw Quarterfinals 14:00 · Finals 18:00',
      tournamentRulesSummary: 'Best of 3 sets with 7-point tiebreak at 6-6; ITF court conduct applies.',
    },
    tiers: [
      { name: 'General Admission', price: 25, quantity: 600, perks: 'Upper Bowl Court View (Demo)' },
      { name: 'Player Entry', price: 30, quantity: 128, perks: 'Singles Draw Qualifier Slot (Demo)' },
      { name: 'VIP', price: 110, quantity: 72, perks: 'Baseline VIP Lounge (Demo)' },
    ],
  },
  {
    id: 'demo_sports_hockey_2027',
    title: 'DEMO: Continental Field Hockey Classic',
    shortDescription: 'Sample international field hockey tournament with turf matches and club entry brackets.',
    categoryGroup: 'SPORTS',
    category: 'Hockey',
    eventFormat: 'tournament',
    country: 'PK',
    city: 'Lahore',
    venue: 'Sample Turf Hockey Complex (Demo Venue)',
    eventDate: '2027-03-03',
    eventTime: '17:00',
    doorsOpenTime: '15:30',
    basePrice: 10,
    totalQuantity: 1000,
    teams: ['Demo Crescent Stickmen', 'Demo Punjab XI', 'Demo Capital Hawks', 'Demo Port Strikers'],
    highlights: ['Floodlit Astro-Turf Matches', 'Youth Academy Exhibition', 'Family Stand Passes'],
    description: `## Tournament Overview
Sample DEMO field hockey championship highlighting regional turf fixtures and team registration workflows.

## Match Rules
- Four 15-minute quarters under standard FIH field hockey regulations.
- Shootout competition decides tied knockout matches.`,
    tournamentMeta: {
      tournamentName: 'DEMO Continental Field Hockey Classic',
      gameOrSport: 'Hockey',
      registrationDeadline: '2027-02-22',
      prizePool: '$8,000 USD (Demo)',
      entryFeeNote: '$80 Team Slot · Spectator Passes from $10',
      matchSchedule: 'Opening Match 17:00 · Feature Derby 19:30',
      tournamentRulesSummary: 'FIH standard 11-a-side turf rules; mouthguards and shin guards required.',
    },
    tiers: [
      { name: 'General Admission', price: 10, quantity: 850, perks: 'Main Turf Stand (Demo)' },
      { name: 'VIP', price: 45, quantity: 100, perks: 'Covered VIP Balcony (Demo)' },
      { name: 'Team Registration', price: 80, quantity: 50, perks: 'Club Roster Entry (Demo)' },
    ],
  },
  {
    id: 'demo_sports_basketball_2027',
    title: 'DEMO: 3x3 & Full-Court Basketball Clash',
    shortDescription: 'Sample arena basketball tournament with dunk exhibition, squad brackets, and floor seating.',
    categoryGroup: 'SPORTS',
    category: 'Basketball',
    eventFormat: 'tournament',
    country: 'US',
    city: 'Chicago',
    venue: 'Sample Hardwood Arena (Demo Venue)',
    eventDate: '2027-03-08',
    eventTime: '18:30',
    doorsOpenTime: '17:00',
    trending: true,
    basePrice: 20,
    totalQuantity: 1200,
    teams: ['Demo Lakefront Ballers', 'Demo Metro Hoops', 'Demo Northside Five', 'Demo Skycourt Club'],
    highlights: ['FIBA-Style 3x3 & 5v5 Brackets', 'Halftime Three-Point Shootout', 'Courtside VIP Seats'],
    description: `## Arena Tournament Overview
Sample DEMO basketball competition featuring fast-paced 3x3 qualifiers and a 5-on-5 showcase final.

## Key Details
- 12-second shot clock in 3x3 brackets; 24-second shot clock in 5v5 finals.
- Live DJ and fan zone activations throughout the evening.`,
    tournamentMeta: {
      tournamentName: 'DEMO Hardwood Basketball Clash',
      gameOrSport: 'Basketball',
      registrationDeadline: '2027-02-28',
      prizePool: '$15,000 USD (Demo)',
      entryFeeNote: '$75 Squad Registration · Spectator tickets from $20',
      matchSchedule: 'Tip-off 18:30 · Shootout 20:00 · Championship Final 20:45',
      tournamentRulesSummary: 'Official 3x3 & 5v5 clock rules; unified team jerseys required.',
    },
    tiers: [
      { name: 'General Admission', price: 20, quantity: 950, perks: 'Arena Bowl Seating (Demo)' },
      { name: 'VIP', price: 85, quantity: 150, perks: 'Courtside Hospitality (Demo)' },
      { name: 'Team Registration', price: 75, quantity: 100, perks: '4-to-10 Player Squad Slot (Demo)' },
    ],
  },
  {
    id: 'demo_sports_volleyball_2027',
    title: 'DEMO: Coastal Indoor & Beach Volleyball Cup',
    shortDescription: 'Sample multi-court volleyball open featuring mixed squads, knockout sets, and fan seating.',
    categoryGroup: 'SPORTS',
    category: 'Volleyball',
    eventFormat: 'tournament',
    country: 'BR',
    city: 'Sao Paulo',
    venue: 'Sample Court Pavilion (Demo Venue)',
    eventDate: '2027-03-14',
    eventTime: '16:00',
    doorsOpenTime: '14:30',
    basePrice: 12,
    totalQuantity: 900,
    teams: ['Demo Paulista Spikers', 'Demo Atlantic Setters', 'Demo Rio Aces', 'Demo South Club'],
    highlights: ['Best-of-Five Championship Match', 'Open Amateur Pair Qualifiers', 'Family Spectator Pass'],
    description: `## Tournament Overview
Sample DEMO volleyball tournament built to showcase set-based scoring, team entry passes, and spectator seating.

## Match Rules
- Rally-point scoring to 25 points (15 points in decisive final set).`,
    tournamentMeta: {
      tournamentName: 'DEMO Volleyball Open Cup',
      gameOrSport: 'Volleyball',
      registrationDeadline: '2027-03-05',
      prizePool: '$7,500 USD (Demo)',
      entryFeeNote: '$60 Team Registration · Spectator GA $12',
      matchSchedule: 'Pool Play 14:30 · Semi-Finals 17:30 · Final 19:30',
      tournamentRulesSummary: 'Best of 3 sets in pool play, Best of 5 in final; FIVB rotation rules.',
    },
    tiers: [
      { name: 'General Admission', price: 12, quantity: 750, perks: 'Pavilion Bleachers (Demo)' },
      { name: 'Team Registration', price: 60, quantity: 80, perks: 'Squad Registration Pass (Demo)' },
      { name: 'VIP', price: 50, quantity: 70, perks: 'Reserved Lounge Row (Demo)' },
    ],
  },
  {
    id: 'demo_sports_kabaddi_2027',
    title: 'DEMO: Pro Circle & Mat Kabaddi Championship',
    shortDescription: 'Sample high-energy kabaddi league showcase with raid clocks, mat fixtures, and team entries.',
    categoryGroup: 'SPORTS',
    category: 'Kabaddi',
    eventFormat: 'tournament',
    country: 'IN',
    city: 'Chandigarh',
    venue: 'Sample Indoor Mat Stadium (Demo Venue)',
    eventDate: '2027-03-20',
    eventTime: '19:00',
    doorsOpenTime: '17:30',
    basePrice: 10,
    totalQuantity: 1100,
    teams: ['Demo Northern Raiders', 'Demo Delta Defenders', 'Demo Plains Warriors', 'Demo Valley Titans'],
    highlights: ['30-Second Raid Clock Action', 'Do-or-Die Raid Tiebreakers', 'Mat-Side VIP Seating'],
    description: `## Event Overview
Sample DEMO Kabaddi tournament demonstrating mat-sport timing, weight-class compliance, and live audience seating.

## Format Highlights
- Two 20-minute halves with a 5-minute halftime interval.
- Strict 30-second raid buzzer and super-tackle bonus points.`,
    tournamentMeta: {
      tournamentName: 'DEMO Kabaddi Championship',
      gameOrSport: 'Kabaddi',
      registrationDeadline: '2027-03-10',
      prizePool: '$9,000 USD (Demo)',
      entryFeeNote: '$70 Team Entry · Spectator tickets from $10',
      matchSchedule: 'Eliminator 19:00 · Grand Final 20:30',
      tournamentRulesSummary: 'Standard mat kabaddi rules; weigh-in mandatory 3 hours before kickoff.',
    },
    tiers: [
      { name: 'General Admission', price: 10, quantity: 900, perks: 'Upper Gallery Seating (Demo)' },
      { name: 'VIP', price: 45, quantity: 120, perks: 'Mat-Side VIP Tier (Demo)' },
      { name: 'Team Registration', price: 70, quantity: 80, perks: '12-Player Squad Entry (Demo)' },
    ],
  },
  {
    id: 'demo_sports_badminton_2027',
    title: 'DEMO: International Shuttle Badminton Open',
    shortDescription: 'Sample badminton singles and doubles tournament with rapid 21-point rally scoring.',
    categoryGroup: 'SPORTS',
    category: 'Badminton',
    eventFormat: 'tournament',
    country: 'CN',
    city: 'Guangzhou',
    venue: 'Sample Racquet Hall (Demo Venue)',
    eventDate: '2027-03-26',
    eventTime: '13:00',
    doorsOpenTime: '11:30',
    basePrice: 15,
    totalQuantity: 700,
    teams: ['Men’s & Women’s Singles', 'Doubles Pair Bracket', 'Mixed Open Draw'],
    highlights: ['6 Championship Synthetic Courts', 'Instant Replay Line Review Demo', 'Open Player Entry'],
    description: `## Tournament Overview
Sample DEMO badminton tournament showcasing multi-court scheduling for singles and doubles competitors.

## Rules & Scoring
- Best of 3 games to 21 points (rally-point scoring, cap at 30).`,
    tournamentMeta: {
      tournamentName: 'DEMO International Badminton Open',
      gameOrSport: 'Badminton',
      registrationDeadline: '2027-03-18',
      prizePool: '$6,500 USD (Demo)',
      entryFeeNote: '$20 Solo Player Entry · Spectator passes from $15',
      matchSchedule: 'Round of 16 at 13:00 · Finals Session at 18:00',
      tournamentRulesSummary: 'BWF-style 21-point rally scoring; feather shuttlecocks provided.',
    },
    tiers: [
      { name: 'General Admission', price: 15, quantity: 520, perks: 'Gallery Seating (Demo)' },
      { name: 'Player Entry', price: 20, quantity: 128, perks: 'Singles Bracket Entry (Demo)' },
      { name: 'VIP', price: 55, quantity: 52, perks: 'Center Court Lounge (Demo)' },
    ],
  },
  {
    id: 'demo_sports_boxing_2027',
    title: 'DEMO: Championship Night Boxing Showcase',
    shortDescription: 'Sample main-event boxing card with undercard bouts, ring-side seating, and weigh-in access.',
    categoryGroup: 'SPORTS',
    category: 'Boxing',
    eventFormat: 'tournament',
    country: 'US',
    city: 'Las Vegas',
    venue: 'Sample Combat Arena (Demo Venue)',
    eventDate: '2027-04-02',
    eventTime: '20:00',
    doorsOpenTime: '18:00',
    featured: true,
    minimumAge: 18,
    basePrice: 35,
    totalQuantity: 1500,
    teams: ['Lightweight Contender Bout', 'Welterweight Eliminator', 'Main Event 10-Rounder'],
    highlights: ['6-Bout Official Fight Card', 'Ringside VIP Hospitality', 'Live Ceremonial Weigh-In Pass'],
    description: `## Fight Card Summary
Sample DEMO boxing fight night illustrating tiered ringside pricing, 18+ age verification, and bout scheduling.

## Bout Structure
- Three-minute rounds across sanctioned weight divisions.
- Ringside medical and commission checks enforced for all entrants.`,
    tournamentMeta: {
      tournamentName: 'DEMO Championship Boxing Night',
      gameOrSport: 'Boxing',
      registrationDeadline: '2027-03-20',
      prizePool: '$25,000 Purse Pool (Demo)',
      entryFeeNote: 'Amateur Prelim Entry $30 · Spectator Ringside from $35',
      matchSchedule: 'Undercard 18:30 · Co-Main 20:30 · Main Event 21:30',
      tournamentRulesSummary: 'Unified boxing rules; 18+ photo ID required at entry.',
    },
    tiers: [
      { name: 'General Admission', price: 35, quantity: 1100, perks: 'Arena Tier Seating (Demo)' },
      { name: 'VIP', price: 180, quantity: 250, perks: 'Ringside Lounge & Hospitality (Demo)' },
      { name: 'Player Entry', price: 30, quantity: 150, perks: 'Amateur Bracket Registration (Demo)' },
    ],
  },
  {
    id: 'demo_sports_wrestling_2027',
    title: 'DEMO: World Mat Wrestling Grand Prix',
    shortDescription: 'Sample freestyle and Greco-Roman wrestling tournament with weight divisions and mat passes.',
    categoryGroup: 'SPORTS',
    category: 'Wrestling',
    eventFormat: 'tournament',
    country: 'JP',
    city: 'Tokyo',
    venue: 'Sample Budokan Hall (Demo Venue)',
    eventDate: '2027-04-09',
    eventTime: '15:00',
    doorsOpenTime: '13:30',
    basePrice: 18,
    totalQuantity: 850,
    teams: ['65kg Freestyle Bracket', '74kg Freestyle Bracket', '86kg Open Division'],
    highlights: ['3 Olympic-Style Mats Running Simultaneously', 'Medal Podium Ceremony', 'Athlete Check-In Desk'],
    description: `## Competition Overview
Sample DEMO wrestling grand prix demonstrating multi-weight-class brackets and spectator arena ticketing.

## Rules & Format
- Two 3-minute periods with technical fall at 10-point lead.`,
    tournamentMeta: {
      tournamentName: 'DEMO Mat Wrestling Grand Prix',
      gameOrSport: 'Wrestling',
      registrationDeadline: '2027-03-31',
      prizePool: '$11,000 USD (Demo)',
      entryFeeNote: '$25 Wrestler Entry · Spectator passes from $18',
      matchSchedule: 'Preliminaries 13:30 · Repechage 16:30 · Gold Medal Finals 19:00',
      tournamentRulesSummary: 'Standard international freestyle rules; singlet and wrestling shoes required.',
    },
    tiers: [
      { name: 'General Admission', price: 18, quantity: 650, perks: 'Hall Tier Seating (Demo)' },
      { name: 'Player Entry', price: 25, quantity: 120, perks: 'Weight Division Competitor Pass (Demo)' },
      { name: 'VIP', price: 70, quantity: 80, perks: 'Mat-Side VIP Section (Demo)' },
    ],
  },
  {
    id: 'demo_sports_mma_2027',
    title: 'DEMO: International Cage Combat & MMA Invitational',
    shortDescription: 'Sample mixed martial arts fight card with weight-class bouts, cage-side passes, and weigh-ins.',
    categoryGroup: 'SPORTS',
    category: 'MMA',
    eventFormat: 'tournament',
    country: 'AE',
    city: 'Abu Dhabi',
    venue: 'Sample Combat Dome (Demo Venue)',
    eventDate: '2027-04-12',
    eventTime: '20:00',
    doorsOpenTime: '18:00',
    featured: true,
    minimumAge: 18,
    basePrice: 35,
    totalQuantity: 1400,
    teams: ['Lightweight Title Eliminator', 'Welterweight Main Card', 'Featherweight Prelims'],
    highlights: ['Seven-Bout MMA Showcase Card', 'Cage-Side VIP Hospitality', 'Official Athlete Weigh-In Access'],
    description: `## Fight Night Overview
Sample DEMO MMA tournament card illustrating sanctioned weight-class matchups, 18+ age verification, and cage-side VIP seating tiers.

## Competition Rules
- Three 5-minute rounds for main card bouts (five rounds for championship showcase).
- Unified MMA ruleset with mandatory pre-fight medical clearance.`,
    tournamentMeta: {
      tournamentName: 'DEMO International MMA Invitational',
      gameOrSport: 'MMA',
      registrationDeadline: '2027-04-02',
      prizePool: '$30,000 Purse Pool (Demo)',
      entryFeeNote: '$35 Amateur Prelim Slot · Spectator passes from $35',
      matchSchedule: 'Prelims 18:30 · Main Card 20:00 · Main Event 22:00',
      tournamentRulesSummary: 'Unified MMA rules; 18+ photo ID verification mandatory for competitors and attendees.',
    },
    tiers: [
      { name: 'General Admission', price: 35, quantity: 1050, perks: 'Arena Bowl Seating (Demo)' },
      { name: 'VIP', price: 165, quantity: 250, perks: 'Cage-Side VIP Lounge (Demo)' },
      { name: 'Player Entry', price: 35, quantity: 100, perks: 'Amateur Bracket Entry (Demo)' },
    ],
  },
  {
    id: 'demo_sports_racing_2027',
    title: 'DEMO: Night Circuit Motorsport & Karting GP',
    shortDescription: 'Sample floodlit time-trial and sprint motorsport championship with paddock passes.',
    categoryGroup: 'SPORTS',
    category: 'Racing',
    eventFormat: 'tournament',
    country: 'SA',
    city: 'Jeddah',
    venue: 'Sample Street & Karting Circuit (Demo Venue)',
    eventDate: '2027-04-16',
    eventTime: '19:30',
    doorsOpenTime: '17:00',
    trending: true,
    basePrice: 30,
    totalQuantity: 1400,
    teams: ['Pro GT Class', 'Senior Rotax Karting', 'Time-Attack Sprint'],
    highlights: ['Night Floodlit Qualifying Laps', 'Paddock & Pit-Lane Walk Access', 'Driver Safety Briefing'],
    description: `## Circuit Overview
Sample DEMO racing weekend highlighting qualifying heats, grid finals, and paddock hospitality passes.

## Track Rules
- FIA-grade helmet and racing suit mandatory for track entrants.
- Zero-tolerance pit speed enforcement.`,
    tournamentMeta: {
      tournamentName: 'DEMO Night Circuit Racing GP',
      gameOrSport: 'Racing / Motorsport',
      registrationDeadline: '2027-04-06',
      prizePool: '$20,000 USD (Demo)',
      entryFeeNote: '$140 Driver Track Entry · Grandstand from $30',
      matchSchedule: 'Qualifying 17:30 · Sprint Heats 19:30 · Feature Race 21:00',
      tournamentRulesSummary: 'Transponder lap timing; mandatory driver briefing 90 minutes prior to green flag.',
    },
    tiers: [
      { name: 'General Admission', price: 30, quantity: 1100, perks: 'Main Grandstand View (Demo)' },
      { name: 'VIP', price: 150, quantity: 200, perks: 'Paddock Club & Pit Walk (Demo)' },
      { name: 'Player Entry', price: 140, quantity: 100, perks: 'Driver Grid Slot (Demo)' },
    ],
  },
  {
    id: 'demo_sports_athletics_2027',
    title: 'DEMO: International Track & Field Invitational',
    shortDescription: 'Sample 100m sprint, relay, and field events meet with timing gates and open entry heats.',
    categoryGroup: 'SPORTS',
    category: 'Athletics',
    eventFormat: 'tournament',
    country: 'FR',
    city: 'Paris',
    venue: 'Sample Olympic Track Arena (Demo Venue)',
    eventDate: '2027-04-23',
    eventTime: '16:30',
    doorsOpenTime: '15:00',
    basePrice: 15,
    totalQuantity: 1600,
    teams: ['100m & 400m Sprint Heats', '4x100m Club Relays', 'Long Jump & Javelin Final'],
    highlights: ['Electronic Photo-Finish Timing', '4x100m Relay Finale', 'Family Trackside Passes'],
    description: `## Track & Field Meet Overview
Sample DEMO athletics championship combining sprint heats, relay finals, and field disciplines.

## Athlete Guidelines
- Photo-finish electronic timing on all track lanes.
- Maximum spike length 6mm for synthetic track surfaces.`,
    tournamentMeta: {
      tournamentName: 'DEMO International Track Invitational',
      gameOrSport: 'Athletics',
      registrationDeadline: '2027-04-12',
      prizePool: '$10,000 USD (Demo)',
      entryFeeNote: '$18 Athlete Entry · Spectator passes from $15',
      matchSchedule: 'Field Events 15:30 · Sprint Heats 17:00 · 4x100m Final 19:30',
      tournamentRulesSummary: 'World Athletics false-start and lane infringement rules apply.',
    },
    tiers: [
      { name: 'General Admission', price: 15, quantity: 1300, perks: 'Trackside Stand Seating (Demo)' },
      { name: 'Player Entry', price: 18, quantity: 200, perks: 'Track Event Heat Slot (Demo)' },
      { name: 'VIP', price: 65, quantity: 100, perks: 'Finish-Line Hospitality Box (Demo)' },
    ],
  },

  // 9 ESPORTS TOURNAMENTS
  {
    id: 'demo_esports_pubg_2027',
    title: 'DEMO: PUBG Mobile Squads Open Championship',
    shortDescription: 'Sample battle royale squad tournament across Erangel, Miramar, and Sanhok with live LAN finals.',
    categoryGroup: 'GAMING',
    category: 'PUBG Mobile',
    eventFormat: 'tournament',
    country: 'PK',
    city: 'Karachi',
    venue: 'Sample Esports Hub (Demo Venue)',
    eventDate: '2027-02-20',
    eventTime: '16:00',
    doorsOpenTime: '14:30',
    minimumAge: 16,
    featured: true,
    basePrice: 0,
    totalQuantity: 600,
    teams: ['Demo Team Storm', 'Demo Squad Phoenix', 'Demo Apex Unit', 'Demo Crescent Five'],
    highlights: ['6-Match Erangel & Miramar Rotation', 'Live Caster Stage & Jumbotron', 'Open 4-Player Squad Slots'],
    description: `## Tournament Overview
Sample DEMO PUBG Mobile tournament showcasing mobile esports squad registration, match point scoring, and spectator seating.

## Point System & Rules
- Official battle royale placement + elimination point matrix.
- Emulators strictly prohibited; handheld mobile devices only.`,
    tournamentMeta: {
      tournamentName: 'DEMO PUBG Mobile Squads Open',
      gameOrSport: 'PUBG Mobile',
      registrationDeadline: '2027-02-12',
      prizePool: '$10,000 USD (Demo)',
      entryFeeNote: 'Free Spectator Guest Pass · $40 Squad Entry (Demo)',
      matchSchedule: 'Lobby Check-In 14:30 · Maps 1-3 at 16:00 · Finals 19:00',
      tournamentRulesSummary: '4-player TPP/FPP squad format; anti-cheat verification before lobby start.',
    },
    tiers: [
      { name: 'Free Entry', price: 0, quantity: 300, perks: 'Spectator Community Seat (Demo)' },
      { name: 'Team Registration', price: 40, quantity: 100, perks: '4-Player Squad Tournament Slot (Demo)' },
      { name: 'VIP', price: 35, quantity: 200, perks: 'Front-Row Stage & Merch (Demo)' },
    ],
  },
  {
    id: 'demo_esports_freefire_2027',
    title: 'DEMO: Free Fire Clash Squad & BR Finals',
    shortDescription: 'Sample Free Fire regional cup featuring Bermuda & Purgatory lobbies and open squad brackets.',
    categoryGroup: 'GAMING',
    category: 'Free Fire',
    eventFormat: 'tournament',
    country: 'BR',
    city: 'Rio de Janeiro',
    venue: 'Sample Cyber Arena (Demo Venue)',
    eventDate: '2027-02-27',
    eventTime: '15:00',
    doorsOpenTime: '13:30',
    minimumAge: 14,
    basePrice: 5,
    totalQuantity: 700,
    teams: ['Demo Squad Carioca', 'Demo Crimson Rush', 'Demo Atlantic Zero', 'Demo Blaze Unit'],
    highlights: ['Bermuda & Purgatory Map Pool', 'Clash Squad Grand Showmatch', 'Mobile Stage Broadcast'],
    description: `## Tournament Overview
Sample DEMO Free Fire tournament built to test squad check-ins, division brackets, and spectator passes.

## Match Guidelines
- 12 squads per lobby across 5 scored rounds.`,
    tournamentMeta: {
      tournamentName: 'DEMO Free Fire BR Finals',
      gameOrSport: 'Free Fire',
      registrationDeadline: '2027-02-19',
      prizePool: '$8,500 USD (Demo)',
      entryFeeNote: '$35 Squad Entry · Spectator tickets from $5',
      matchSchedule: 'Heats 15:00 · Clash Squad Showmatch 18:00 · Grand Final 19:30',
      tournamentRulesSummary: 'Official custom room lobbies; third-party plugins result in disqualification.',
    },
    tiers: [
      { name: 'General Admission', price: 5, quantity: 500, perks: 'Arena Fan Seating (Demo)' },
      { name: 'Team Registration', price: 35, quantity: 120, perks: '4-Player Squad Slot (Demo)' },
      { name: 'Premium', price: 25, quantity: 80, perks: 'Stage Floor Access (Demo)' },
    ],
  },
  {
    id: 'demo_esports_cod_2027',
    title: 'DEMO: Call of Duty Tactical & Warzone Cup',
    shortDescription: 'Sample 4v4 Hardpoint, Search & Destroy, and Warzone trio tournament showcase.',
    categoryGroup: 'GAMING',
    category: 'Call of Duty',
    eventFormat: 'tournament',
    country: 'US',
    city: 'Dallas',
    venue: 'Sample Esports Stage (Demo Venue)',
    eventDate: '2027-03-06',
    eventTime: '17:00',
    doorsOpenTime: '15:30',
    minimumAge: 18,
    basePrice: 15,
    totalQuantity: 800,
    teams: ['Demo Lone Star Ops', 'Demo Vanguard Four', 'Demo Recon Five', 'Demo Strike Roster'],
    highlights: ['Best-of-5 CDL-Style Series', 'Search & Destroy Decider', 'Pro Controller & PC Booths'],
    description: `## Tournament Structure
Sample DEMO Call of Duty championship covering 4v4 competitive Hardpoint, Control, and Search & Destroy.

## Competitor Requirements
- 18+ age requirement strictly verified at player check-in.`,
    tournamentMeta: {
      tournamentName: 'DEMO Call of Duty Cup',
      gameOrSport: 'Call of Duty',
      registrationDeadline: '2027-02-26',
      prizePool: '$18,000 USD (Demo)',
      entryFeeNote: '$80 4v4 Team Entry · Spectator GA from $15',
      matchSchedule: 'Bracket Rounds 17:00 · Losers Final 19:30 · Grand Final 21:00',
      tournamentRulesSummary: 'Best-of-5 double elimination; standardized CDL weapon restrictions.',
    },
    tiers: [
      { name: 'General Admission', price: 15, quantity: 600, perks: 'Main Hall Spectator Pass (Demo)' },
      { name: 'Team Registration', price: 80, quantity: 100, perks: '4v4 Team Qualifier Slot (Demo)' },
      { name: 'VIP', price: 65, quantity: 100, perks: 'Player Lounge & Priority Seating (Demo)' },
    ],
  },
  {
    id: 'demo_esports_fortnite_2027',
    title: 'DEMO: Fortnite Duos & Zero Build Showdown',
    shortDescription: 'Sample Fortnite Duos LAN tournament with custom lobby scoring and creator meet zone.',
    categoryGroup: 'GAMING',
    category: 'Fortnite',
    eventFormat: 'tournament',
    country: 'GB',
    city: 'London',
    venue: 'Sample Gaming Docklands (Demo Venue)',
    eventDate: '2027-03-12',
    eventTime: '14:00',
    doorsOpenTime: '12:30',
    minimumAge: 14,
    basePrice: 12,
    totalQuantity: 900,
    teams: ['Demo Duo North', 'Demo Storm Builders', 'Demo Thames Pair', 'Demo Zero Squad'],
    highlights: ['6-Game Duos Custom Lobby', 'Zero Build Exhibition Cup', 'Fan Gaming Booths'],
    description: `## Showdown Format
Sample DEMO Fortnite Duos tournament showcasing point-based Victory Royale scoring and duo entry tickets.

## Scoring
- Victory Royale awards 25 points plus 2 points per elimination.`,
    tournamentMeta: {
      tournamentName: 'DEMO Fortnite Duos Showdown',
      gameOrSport: 'Fortnite',
      registrationDeadline: '2027-03-04',
      prizePool: '$12,000 USD (Demo)',
      entryFeeNote: '$40 Duo Team Registration · Spectator GA $12',
      matchSchedule: 'Games 1-3 at 14:00 · Games 4-6 at 17:30 · Trophy 20:00',
      tournamentRulesSummary: '2-player duo roster lock; peripherals check before LAN station setup.',
    },
    tiers: [
      { name: 'General Admission', price: 12, quantity: 700, perks: 'Spectator Seating (Demo)' },
      { name: 'Team Registration', price: 40, quantity: 120, perks: 'Duo Team Slot (Demo)' },
      { name: 'VIP', price: 50, quantity: 80, perks: 'Front Floor VIP (Demo)' },
    ],
  },
  {
    id: 'demo_esports_valorant_2027',
    title: 'DEMO: Valorant Challengers 5v5 Masters',
    shortDescription: 'Sample tactical shooter 5v5 tournament featuring Ascent, Haven, and Split map vetoes.',
    categoryGroup: 'GAMING',
    category: 'Valorant',
    eventFormat: 'tournament',
    country: 'DE',
    city: 'Berlin',
    venue: 'Sample Esports Stage (Demo Venue)',
    eventDate: '2027-03-19',
    eventTime: '16:00',
    doorsOpenTime: '14:30',
    minimumAge: 16,
    trending: true,
    basePrice: 18,
    totalQuantity: 1000,
    teams: ['Demo Radiant Five', 'Demo Sentinel Club', 'Demo Berlin Sparks', 'Demo Spike Force'],
    highlights: ['128Hz Tournament LAN PCs', 'Live Map Veto on Main Stage', '5v5 Team Registration'],
    description: `## Tournament Overview
Sample DEMO Valorant 5v5 LAN tournament demonstrating competitive map vetoes, overtime rules, and team tickets.

## Match Format
- Best-of-3 bracket matches; Best-of-5 Grand Final.`,
    tournamentMeta: {
      tournamentName: 'DEMO Valorant Challengers Masters',
      gameOrSport: 'Valorant',
      registrationDeadline: '2027-03-10',
      prizePool: '$22,000 USD (Demo)',
      entryFeeNote: '$100 5v5 Roster Entry · Spectator passes from $18',
      matchSchedule: 'Semi-Finals 16:00 · Grand Final Bo5 at 19:30',
      tournamentRulesSummary: 'Tournament mode enabled; win by 2 rounds in overtime.',
    },
    tiers: [
      { name: 'General Admission', price: 18, quantity: 780, perks: 'Main Arena Seat (Demo)' },
      { name: 'Team Registration', price: 100, quantity: 120, perks: '5-Player Team Entry (Demo)' },
      { name: 'VIP', price: 70, quantity: 100, perks: 'Booth Signing & VIP Lounge (Demo)' },
    ],
  },
  {
    id: 'demo_esports_dota2_2027',
    title: 'DEMO: Dota 2 Ancient Clash Invitational',
    shortDescription: 'Sample 5v5 Captains Mode MOBA championship with draft stage and main hall viewing.',
    categoryGroup: 'GAMING',
    category: 'Dota 2',
    eventFormat: 'tournament',
    country: 'CA',
    city: 'Toronto',
    venue: 'Sample Convention Arena (Demo Venue)',
    eventDate: '2027-03-27',
    eventTime: '13:00',
    doorsOpenTime: '11:30',
    minimumAge: 16,
    basePrice: 20,
    totalQuantity: 1100,
    teams: ['Demo Dire Wolves', 'Demo Radiant Alliance', 'Demo Northern Ancients', 'Demo Lakefront Five'],
    highlights: ['Captains Mode Live Draft Screen', 'Analyst Desk Breakdown', 'Secret Shop Demo Merch Zone'],
    description: `## Event Summary
Sample DEMO Dota 2 tournament illustrating MOBA Captains Mode drafts, double-elimination brackets, and arena seating.

## Format
- Standard 5v5 Captains Mode on latest tournament patch.`,
    tournamentMeta: {
      tournamentName: 'DEMO Dota 2 Ancient Clash',
      gameOrSport: 'Dota 2',
      registrationDeadline: '2027-03-17',
      prizePool: '$30,000 USD (Demo)',
      entryFeeNote: '$110 5-Player Roster · Spectator GA $20',
      matchSchedule: 'Upper Final 13:00 · Lower Final 16:30 · Grand Final 20:00',
      tournamentRulesSummary: 'Captains Mode; 10-minute tactical pause limit per team.',
    },
    tiers: [
      { name: 'General Admission', price: 20, quantity: 900, perks: 'Main Hall Viewing (Demo)' },
      { name: 'Team Registration', price: 110, quantity: 100, perks: '5-Player Captains Mode Slot (Demo)' },
      { name: 'VIP', price: 85, quantity: 100, perks: 'Floor Seating & Lounge (Demo)' },
    ],
  },
  {
    id: 'demo_esports_cs2_2027',
    title: 'DEMO: CS2 Counter-Strike 2 Cathedral Major',
    shortDescription: 'Sample CS2 MR12 tactical LAN tournament with crowd arena seating and open qualifier entries.',
    categoryGroup: 'GAMING',
    category: 'Counter-Strike 2',
    eventFormat: 'tournament',
    country: 'DE',
    city: 'Cologne',
    venue: 'Sample Tactical Arena (Demo Venue)',
    eventDate: '2027-04-03',
    eventTime: '16:00',
    doorsOpenTime: '14:00',
    minimumAge: 16,
    featured: true,
    basePrice: 22,
    totalQuantity: 1300,
    teams: ['Demo Five Aces', 'Demo Mirage Roster', 'Demo Inferno Unit', 'Demo Rhine Tacticians'],
    highlights: ['MR12 Competitive Ruleset', '360 Stage Sound Booths', 'CS2 Map Veto Ceremony'],
    description: `## CS2 Championship Overview
Sample DEMO Counter-Strike 2 (CS2) event demonstrating 5v5 MR12 regulation rounds and LAN arena admission.

## Competitive Rules
- MR12 (First to 13 rounds; MR6 overtime at 12-12).
- Valve-approved tournament server config.`,
    tournamentMeta: {
      tournamentName: 'DEMO CS2 Cathedral Major',
      gameOrSport: 'Counter-Strike 2 (CS2)',
      registrationDeadline: '2027-03-24',
      prizePool: '$35,000 USD (Demo)',
      entryFeeNote: '$125 Team Entry · Spectator tickets from $22',
      matchSchedule: 'Semi-Final 16:00 · Grand Final Bo3 at 19:30',
      tournamentRulesSummary: 'Active Duty 7-map pool; MR12 rules with coach timeout restrictions.',
    },
    tiers: [
      { name: 'General Admission', price: 22, quantity: 1000, perks: 'Upper Tier Arena Seat (Demo)' },
      { name: 'Team Registration', price: 125, quantity: 150, perks: '5-Player CS2 Roster Slot (Demo)' },
      { name: 'VIP', price: 95, quantity: 150, perks: 'Premium Floor Seat & Lounge (Demo)' },
    ],
  },
  {
    id: 'demo_esports_mlbb_2027',
    title: 'DEMO: Mobile Legends Bang Bang Sea Cup',
    shortDescription: 'Sample 5v5 mobile MOBA tournament featuring draft-pick stages and squad brackets.',
    categoryGroup: 'GAMING',
    category: 'Mobile Legends',
    eventFormat: 'tournament',
    country: 'JP',
    city: 'Osaka',
    venue: 'Sample Mobile Stage Hall (Demo Venue)',
    eventDate: '2027-04-11',
    eventTime: '15:00',
    doorsOpenTime: '13:30',
    minimumAge: 14,
    basePrice: 10,
    totalQuantity: 800,
    teams: ['Demo Dawn Mythics', 'Demo Osaka Legends', 'Demo Crescent Five', 'Demo Sky Titans'],
    highlights: ['10-Ban Tournament Draft Pick', 'Zero-Lag Stage Wi-Fi Booths', 'Squad Check-In Desk'],
    description: `## Tournament Overview
Sample DEMO Mobile Legends (MLBB) 5v5 championship designed for mobile MOBA squads and live fans.

## Format & Rules
- Best-of-3 group playoffs; Best-of-5 championship series.`,
    tournamentMeta: {
      tournamentName: 'DEMO Mobile Legends Sea Cup',
      gameOrSport: 'Mobile Legends',
      registrationDeadline: '2027-04-02',
      prizePool: '$10,000 USD (Demo)',
      entryFeeNote: '$45 5-Player Squad · Spectator GA $10',
      matchSchedule: 'Draft Opening 15:00 · Grand Final 18:30',
      tournamentRulesSummary: 'Custom Draft Pick tournament lobby; 5 starters + 1 optional substitute.',
    },
    tiers: [
      { name: 'General Admission', price: 10, quantity: 620, perks: 'Main Viewing Seat (Demo)' },
      { name: 'Team Registration', price: 45, quantity: 100, perks: '5v5 Squad Registration (Demo)' },
      { name: 'Premium', price: 35, quantity: 80, perks: 'Stage Floor Access (Demo)' },
    ],
  },
  {
    id: 'demo_esports_efootball_2027',
    title: 'DEMO: eFootball 1v1 & Co-Op World Series',
    shortDescription: 'Sample console eFootball knockout tournament with 1v1 brackets and spectator lounge.',
    categoryGroup: 'GAMING',
    category: 'eFootball',
    eventFormat: 'tournament',
    country: 'ES',
    city: 'Madrid',
    venue: 'Sample Digital Stadium (Demo Venue)',
    eventDate: '2027-04-17',
    eventTime: '16:00',
    doorsOpenTime: '14:30',
    minimumAge: 12,
    basePrice: 8,
    totalQuantity: 650,
    teams: ['1v1 Solo Open Bracket', '3v3 Co-Op Exhibition Cup'],
    highlights: ['64-Player Single Elimination', 'Console Lounge Freeplay Stations', 'Low-Entry Player Pass'],
    description: `## Event Overview
Sample DEMO eFootball tournament showcasing 1v1 solo player entries, 10-minute match halves, and spectator access.

## Rules
- Authentic clubs mode, 10-minute match length, penalties enabled in knockout stage.`,
    tournamentMeta: {
      tournamentName: 'DEMO eFootball World Series',
      gameOrSport: 'eFootball',
      registrationDeadline: '2027-04-08',
      prizePool: '$6,000 USD (Demo)',
      entryFeeNote: '$15 1v1 Player Entry · Spectator GA $8',
      matchSchedule: 'Round of 64 at 16:00 · Quarterfinals 18:00 · Final 20:00',
      tournamentRulesSummary: '10-minute matches, standard camera angle, bring-your-own or house controller.',
    },
    tiers: [
      { name: 'General Admission', price: 8, quantity: 450, perks: 'Lounge Spectator Pass (Demo)' },
      { name: 'Player Entry', price: 15, quantity: 128, perks: '1v1 Bracket Slot (Demo)' },
      { name: 'VIP', price: 40, quantity: 72, perks: 'Main Stage Booth Access (Demo)' },
    ],
  },

  // 8 FESTIVAL LISTINGS (Music Festivals, Qawwali, Naat, Cultural, Religious, Food, Entertainment, Family)
  {
    id: 'demo_fest_music_2027',
    title: 'DEMO: Horizon Live Music & Acoustic Festival',
    shortDescription: 'Sample multi-stage music festival featuring live bands, acoustic ensembles, and VIP lawn passes.',
    categoryGroup: 'MUSIC_FESTIVALS',
    category: 'Music Festivals',
    eventFormat: 'festival',
    country: 'GB',
    city: 'London',
    venue: 'Sample Heritage Gardens (Demo Venue)',
    eventDate: '2027-05-01',
    eventTime: '17:30',
    doorsOpenTime: '16:00',
    trending: true,
    basePrice: 25,
    totalQuantity: 2000,
    teams: ['Sample Ensemble Collective', 'Sample Acoustic Trio', 'Sample Sunset Live Band', 'Sample Symphony DJ'],
    highlights: ['Two Outdoor Acoustic & Main Stages', 'Artisan Tea & Lounge Pavilion', 'VIP Front-Stage Viewing Deck'],
    description: `## Festival Overview
Sample DEMO music festival combining contemporary live bands, acoustic vocalists, and open-air evening performances.

## Guest Passes & Seating
- General Admission covers all outdoor lawn and acoustic stages.
- VIP includes covered front-stage deck seating and fast-track gate entry.`,
    festivalMeta: {
      festivalName: 'DEMO Horizon Music Festival',
      festivalType: 'Live Music & Band Festival',
      performers: ['Sample Ensemble Collective', 'Sample Acoustic Trio', 'Sample Sunset Live Band'],
      scheduleSummary: '16:00 Gates Open · 17:30 Acoustic Trio · 19:00 Live Band · 20:45 Headliner Set',
    },
    tiers: [
      { name: 'General Admission', price: 25, quantity: 1500, perks: 'Full Festival Lawn Access (Demo)' },
      { name: 'VIP', price: 85, quantity: 400, perks: 'VIP Front Viewing Deck & Lounge (Demo)' },
      { name: 'Backstage', price: 160, quantity: 100, perks: 'Backstage Hospitality Access (Demo)' },
    ],
  },
  {
    id: 'demo_fest_qawwali_2027',
    title: 'DEMO: Mehfil-e-Sama & Sufi Qawwali Night',
    shortDescription: 'Sample evening Qawwali festival showcasing traditional harmonium, tabla, and ensemble vocals.',
    categoryGroup: 'MUSIC_FESTIVALS',
    category: 'Qawwali',
    eventFormat: 'festival',
    country: 'PK',
    city: 'Islamabad',
    venue: 'Sample Courtyard Amphitheatre (Demo Venue)',
    eventDate: '2027-05-04',
    eventTime: '19:30',
    doorsOpenTime: '18:00',
    trending: true,
    basePrice: 15,
    totalQuantity: 1200,
    teams: ['Sample Classical Qawwali Party', 'Sample Heritage Sufi Ensemble', 'Sample Acoustic Instrumentalists'],
    highlights: ['Traditional Acoustic Floor & Seated Tiers', 'Artisan Kahwa & Tea Courtyard', 'Family Seating Sections'],
    description: `## Qawwali Festival Overview
Sample DEMO Qawwali gathering arranged with traditional courtyard seating, dedicated family rows, and acoustic amplification.

## Event Etiquette & Seating
- Doors open 90 minutes prior to the opening Sama session.
- Reserved front carpets and balcony tiers available.`,
    festivalMeta: {
      festivalName: 'DEMO Sufi Qawwali Night',
      festivalType: 'Qawwali & Sufi Music Festival',
      performers: ['Sample Classical Qawwali Party', 'Sample Heritage Sufi Ensemble'],
      scheduleSummary: '18:00 Courtyard Doors · 19:30 Opening Instrumental · 20:15 Main Qawwali Session',
    },
    tiers: [
      { name: 'General Admission', price: 15, quantity: 900, perks: 'Courtyard General Seating (Demo)' },
      { name: 'VIP', price: 50, quantity: 300, perks: 'Front Carpet & Balcony Lounge (Demo)' },
    ],
  },
  {
    id: 'demo_fest_naat_2027',
    title: 'DEMO: International Mehfil-e-Naat & Spiritual Evening',
    shortDescription: 'Sample serene Naat recitation gathering with community seating and complimentary QR registration.',
    categoryGroup: 'MUSIC_FESTIVALS',
    category: 'Naat',
    eventFormat: 'festival',
    country: 'PK',
    city: 'Faisalabad',
    venue: 'Sample Grand Convention Hall (Demo Venue)',
    eventDate: '2027-05-06',
    eventTime: '19:00',
    doorsOpenTime: '17:30',
    basePrice: 0,
    totalQuantity: 1500,
    teams: ['Sample Senior Naat Reciters', 'Sample Youth Mehfil Choir', 'Sample Calligraphy Display'],
    highlights: ['Complimentary Community QR Entry', 'Separate Family Seating Wing', 'Islamic Art & Book Exhibition'],
    description: `## Spiritual Gathering Overview
Sample DEMO Naat gathering organized with complimentary capacity-managed QR passes and dedicated family seating wings.

## Visitor Guidelines
- Free advance registration required for auditorium capacity management.
- Quiet and respectful hall atmosphere observed throughout.`,
    festivalMeta: {
      festivalName: 'DEMO International Mehfil-e-Naat',
      festivalType: 'Naat & Spiritual Gathering',
      performers: ['Sample Senior Naat Reciters', 'Sample Youth Mehfil Choir'],
      scheduleSummary: '17:30 Hall Opens · 19:00 Opening Tilawat · 19:30 Naat Recitations · 21:30 Closing Dua',
    },
    tiers: [
      { name: 'Free Entry', price: 0, quantity: 1300, perks: 'Complimentary Community Pass (Demo)' },
      { name: 'VIP', price: 15, quantity: 200, perks: 'Reserved Family Enclosure (Demo)' },
    ],
  },
  {
    id: 'demo_fest_cultural_2027',
    title: 'DEMO: Spring Basant & Heritage Cultural Festival',
    shortDescription: 'Sample cultural and heritage festival celebrating folk arts, crafts bazaar, and evening stage.',
    categoryGroup: 'CULTURAL_RELIGIOUS',
    category: 'Cultural Festivals',
    eventFormat: 'festival',
    country: 'PK',
    city: 'Lahore',
    venue: 'Sample Heritage Courtyard (Demo Venue)',
    eventDate: '2027-05-08',
    eventTime: '15:00',
    doorsOpenTime: '13:30',
    basePrice: 0,
    totalQuantity: 1800,
    teams: ['Sample Folk Orchestra', 'Sample Artisan Craft Guild', 'Sample Storytelling Theatre'],
    highlights: ['Traditional Folk Music & Craft Bazaar', 'Family Kite & Lantern Courtyard', 'Free Community Day Entry'],
    description: `## Cultural Celebration Overview
Sample DEMO cultural heritage festival showcasing artisan craft stalls, regional folk performances, and family entertainment.

## Festival Schedule
- Afternoon artisan bazaar followed by illuminated lantern evening performances.`,
    festivalMeta: {
      festivalName: 'DEMO Spring Heritage Cultural Festival',
      festivalType: 'Cultural & Heritage Festival',
      performers: ['Sample Folk Orchestra', 'Sample Heritage Dhol Collective', 'Sample Classical Instrumentalists'],
      scheduleSummary: '13:30 Craft Bazaar · 16:30 Folk Stage · 19:30 Illuminated Courtyard Finale',
    },
    tiers: [
      { name: 'Free Entry', price: 0, quantity: 800, perks: 'Daytime Bazaar & Courtyard Entry (Demo)' },
      { name: 'General Admission', price: 10, quantity: 800, perks: 'Evening Main Stage Pass (Demo)' },
      { name: 'VIP', price: 40, quantity: 200, perks: 'Reserved Heritage Balcony (Demo)' },
    ],
  },
  {
    id: 'demo_fest_religious_2027',
    title: 'DEMO: Eid Community & Religious Fellowship Gathering',
    shortDescription: 'Sample religious community and Eid celebration with calligraphy fair, lectures, and family seating.',
    categoryGroup: 'CULTURAL_RELIGIOUS',
    category: 'Religious Gatherings',
    eventFormat: 'festival',
    country: 'SA',
    city: 'Riyadh',
    venue: 'Sample Community Pavilion (Demo Venue)',
    eventDate: '2027-05-21',
    eventTime: '18:30',
    doorsOpenTime: '17:00',
    basePrice: 0,
    totalQuantity: 2200,
    teams: ['Sample Community Scholars Panel', 'Sample Calligraphy Exhibition', 'Sample Family Welcome Hall'],
    highlights: ['Family-Separated & Open Seating Options', 'Calligraphy & Heritage Book Fair', 'Complimentary Community Entry'],
    description: `## Gathering Overview
Sample DEMO religious and Eid community festival offering spiritual recitations, calligraphy exhibits, and family hospitality.

## Entry & Etiquette
- Free community registration required for QR gate capacity tracking.
- Modest and family-friendly courtyard setting.`,
    festivalMeta: {
      festivalName: 'DEMO Community Religious & Eid Gathering',
      festivalType: 'Religious & Community Festival',
      performers: ['Sample Community Scholars Panel', 'Sample Classical Calligraphers', 'Sample Youth Choir'],
      scheduleSummary: '17:00 Exhibition Opens · 18:30 Opening Recitation · 20:00 Keynote Address · 21:30 Dinner',
    },
    tiers: [
      { name: 'Free Entry', price: 0, quantity: 1800, perks: 'Complimentary Family & Community QR Pass (Demo)' },
      { name: 'VIP', price: 25, quantity: 400, perks: 'Reserved Front Pavilion & Hospitality (Demo)' },
    ],
  },
  {
    id: 'demo_fest_food_2027',
    title: 'DEMO: Global Street Food & BBQ Night Festival',
    shortDescription: 'Sample culinary festival featuring live wood-fire BBQ competitions, chef demos, and tasting passes.',
    categoryGroup: 'FOOD_LIFESTYLE',
    category: 'Food Festivals',
    eventFormat: 'festival',
    country: 'AE',
    city: 'Abu Dhabi',
    venue: 'Sample Waterfront Food Park (Demo Venue)',
    eventDate: '2027-05-14',
    eventTime: '18:00',
    doorsOpenTime: '17:00',
    featured: true,
    basePrice: 15,
    totalQuantity: 1500,
    teams: ['Sample Grill Masters', 'Sample Spice Market Kitchen', 'Sample Artisan Pastry Guild'],
    highlights: ['25+ Street Food & Grill Pavilions', 'Live Smoke-Pit BBQ Cook-Off', 'Acoustic Evening Stage'],
    description: `## Culinary Festival Highlights
Sample DEMO food and lifestyle festival combining international street-food pavilions with a live BBQ cook-off stage.

## Ticket Options
- General Admission includes festival park access and live stage shows.
- VIP Tasting Pass adds reserved dining tables and chef tasting tokens.`,
    festivalMeta: {
      festivalName: 'DEMO Global Street Food & BBQ Festival',
      festivalType: 'Food & BBQ Festival',
      performers: ['Sample Chef Live Demo Stage', 'Sample Acoustic Duo', 'Sample Fire-Grill Cook-Off'],
      scheduleSummary: '17:00 Stalls Open · 18:30 Live Chef Cook-Off · 20:30 BBQ Awards & Acoustic Music',
    },
    tiers: [
      { name: 'General Admission', price: 15, quantity: 1200, perks: 'Park & Live Stage Entry (Demo)' },
      { name: 'VIP', price: 55, quantity: 300, perks: 'VIP Tasting Lounge & Priority Queues (Demo)' },
    ],
  },
  {
    id: 'demo_fest_entertainment_2027',
    title: 'DEMO: Grand Comedy, Magic & Theatre Gala',
    shortDescription: 'Sample entertainment festival blending stand-up comedy, stage magic illusions, and family theatre.',
    categoryGroup: 'ENTERTAINMENT',
    category: 'Comedy Shows',
    eventFormat: 'festival',
    country: 'CA',
    city: 'Montreal',
    venue: 'Sample Playhouse Theatre (Demo Venue)',
    eventDate: '2027-05-28',
    eventTime: '19:30',
    doorsOpenTime: '18:30',
    basePrice: 20,
    totalQuantity: 900,
    teams: ['Sample Stand-Up Collective', 'Sample Stage Illusionists', 'Sample Improv Ensemble'],
    highlights: ['Two-Hour Triple-Bill Variety Show', 'Interactive Audience Magic Finale', 'VIP Orchestra Box Seats'],
    description: `## Entertainment Festival Overview
Sample DEMO live entertainment festival uniting stand-up comedians, theatrical illusionists, and improv performers under one roof.

## Seating & Accessibility
- Step-free auditorium seating available across Orchestra and Balcony levels.`,
    festivalMeta: {
      festivalName: 'DEMO Comedy, Magic & Theatre Gala',
      festivalType: 'Entertainment Festival',
      performers: ['Sample Stand-Up Collective', 'Sample Stage Illusionists', 'Sample Improv Ensemble'],
      scheduleSummary: '18:30 Doors · 19:30 Improv Opener · 20:15 Illusion Act · 21:00 Comedy Headliner',
    },
    tiers: [
      { name: 'General Admission', price: 20, quantity: 700, perks: 'Balcony & Mezzanine Seat (Demo)' },
      { name: 'VIP', price: 65, quantity: 200, perks: 'Front Orchestra & Meet-and-Greet Lounge (Demo)' },
    ],
  },
  {
    id: 'demo_fest_family_2027',
    title: 'DEMO: Weekend Park & Kids Discovery Family Festival',
    shortDescription: 'Sample family festival with daytime puppetry, science workshops, picnic lawns, and live shows.',
    categoryGroup: 'ENTERTAINMENT',
    category: 'Family Festivals',
    eventFormat: 'festival',
    country: 'AU',
    city: 'Sydney',
    venue: 'Sample Botanical Festival Lawn (Demo Venue)',
    eventDate: '2027-06-05',
    eventTime: '10:30',
    doorsOpenTime: '09:30',
    basePrice: 0,
    totalQuantity: 1600,
    teams: ['Sample Puppet Theatre', 'Sample Junior Science Lab', 'Sample Acoustic Family Band'],
    highlights: ['All-Ages Daytime Interactive Zones', 'Stroller-Friendly Grounds & Picnic Lawns', 'Free Child Under-12 Admission'],
    description: `## Family Festival Overview
Sample DEMO family festival designed for parents and children, combining outdoor theatre, hands-on craft tents, and shaded picnic seating.

## Family Comfort & Safety
- Dedicated parent care tents, shaded seating, and step-free paths across all zones.`,
    festivalMeta: {
      festivalName: 'DEMO Weekend Family Discovery Festival',
      festivalType: 'Family Festival',
      performers: ['Sample Puppet Theatre', 'Sample Junior Science Lab', 'Sample Acoustic Family Band'],
      scheduleSummary: '09:30 Gates Open · 11:00 Puppet Show · 13:30 Science Lab · 15:30 Family Concert',
    },
    tiers: [
      { name: 'Free Entry', price: 0, quantity: 700, perks: 'Junior Pass Under-12 (Demo)' },
      { name: 'General Admission', price: 12, quantity: 750, perks: 'Adult Full-Day Park Pass (Demo)' },
      { name: 'VIP', price: 35, quantity: 150, perks: 'Shaded Family Pavilion & Refreshments (Demo)' },
    ],
  },
];

export const DEMO_EVENTS: EventItem[] = DEMO_SPECS.map((spec) => ({
  id: spec.id,
  organizerId: 'demo_showcase',
  organizerName: 'DEMO Sample Organizer',
  title: spec.title,
  shortDescription: spec.shortDescription,
  categoryGroup: spec.categoryGroup,
  category: spec.category,
  eventFormat: spec.eventFormat,
  ...(spec.tournamentMeta ? { tournamentMeta: spec.tournamentMeta } : {}),
  ...(spec.festivalMeta ? { festivalMeta: spec.festivalMeta } : {}),
  description: spec.description,
  posterUrl: getDefaultPosterForCategory(spec.categoryGroup, spec.category),
  galleryUrls: [getDefaultPosterForCategory(spec.categoryGroup, spec.category)],
  participatingTeams: spec.teams,
  highlights: spec.highlights,
  country: spec.country,
  city: spec.city,
  venue: spec.venue,
  eventDate: spec.eventDate,
  eventTime: spec.eventTime,
  doorsOpenTime: spec.doorsOpenTime,
  saleStartDate: '2026-12-01',
  saleEndDate: spec.eventDate,
  baseCurrency: 'USD',
  basePrice: spec.basePrice,
  totalQuantity: spec.totalQuantity,
  soldQuantity: 0,
  status: 'draft',
  isDemo: true,
  featured: Boolean(spec.featured),
  trending: Boolean(spec.trending),
  refundPolicy: 'flexible',
  minimumAge: spec.minimumAge ?? 0,
  ageRestrictionNote:
    spec.minimumAge && spec.minimumAge > 0
      ? `Sample age policy: ${spec.minimumAge}+ years (DEMO listing).`
      : 'All ages welcome (DEMO listing).',
  contactEmail: 'demo-preview@globalticketpro.example',
  taxRatePct: 0,
  licenseCode: 'DEMO-PREVIEW',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
}));

export const DEMO_TICKET_TYPES: TicketType[] = DEMO_SPECS.flatMap((spec) =>
  spec.tiers.map((tier, idx) => ({
    id: `tt_${spec.id}_${idx}`,
    eventId: spec.id,
    organizerId: 'demo_showcase',
    name: tier.name,
    price: tier.price,
    currency: 'USD',
    quantity: tier.quantity,
    sold: 0,
    perks: tier.perks,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  }))
);
