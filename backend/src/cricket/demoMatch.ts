import type { PlayerRole, TeamSide } from '@prisma/client';

export const DEMO_MATCH_ID = 'demo';

export interface SeedMatchDefinition {
  id: string;
  title: string;
  teamA: string;
  teamB: string;
  teamAShort: string;
  teamBShort: string;
  venue: string;
  format: string;
  oversPerInnings: number;
  isDemo: boolean;
}

export interface SeedPlayerDefinition {
  name: string;
  shortName: string;
  teamSide: TeamSide;
  role: PlayerRole;
  battingOrder: number;
}

export const DEMO_MATCH: SeedMatchDefinition = {
  id: DEMO_MATCH_ID,
  title: 'India vs Australia — Live T20',
  teamA: 'India',
  teamB: 'Australia',
  teamAShort: 'IND',
  teamBShort: 'AUS',
  venue: 'Wankhede Stadium, Mumbai',
  format: 'T20',
  oversPerInnings: 20,
  isDemo: true,
};

// Illustrative T20 squads for demo simulation.
export const DEMO_PLAYERS: SeedPlayerDefinition[] = [
  { name: 'Aarav Mehta', shortName: 'A. Mehta', teamSide: 'HOME', role: 'BATTER', battingOrder: 1 },
  {
    name: 'Rohan Kulkarni',
    shortName: 'R. Kulkarni',
    teamSide: 'HOME',
    role: 'BATTER',
    battingOrder: 2,
  },
  { name: 'Vikram Iyer', shortName: 'V. Iyer', teamSide: 'HOME', role: 'BATTER', battingOrder: 3 },
  { name: 'Devansh Nair', shortName: 'D. Nair', teamSide: 'HOME', role: 'BATTER', battingOrder: 4 },
  {
    name: 'Kabir Verma',
    shortName: 'K. Verma',
    teamSide: 'HOME',
    role: 'WICKETKEEPER',
    battingOrder: 5,
  },
  {
    name: 'Siddharth Rao',
    shortName: 'S. Rao',
    teamSide: 'HOME',
    role: 'ALL_ROUNDER',
    battingOrder: 6,
  },
  {
    name: 'Arjun Jadeja',
    shortName: 'A. Jadeja',
    teamSide: 'HOME',
    role: 'ALL_ROUNDER',
    battingOrder: 7,
  },
  {
    name: 'Nikhil Deshmukh',
    shortName: 'N. Deshmukh',
    teamSide: 'HOME',
    role: 'BOWLER',
    battingOrder: 8,
  },
  {
    name: 'Pranav Joshi',
    shortName: 'P. Joshi',
    teamSide: 'HOME',
    role: 'BOWLER',
    battingOrder: 9,
  },
  { name: 'Karan Bedi', shortName: 'K. Bedi', teamSide: 'HOME', role: 'BOWLER', battingOrder: 10 },
  {
    name: 'Ishaan Chatterjee',
    shortName: 'I. Chatterjee',
    teamSide: 'HOME',
    role: 'BOWLER',
    battingOrder: 11,
  },

  {
    name: 'Liam Carter',
    shortName: 'L. Carter',
    teamSide: 'AWAY',
    role: 'BATTER',
    battingOrder: 1,
  },
  {
    name: 'Jack Donovan',
    shortName: 'J. Donovan',
    teamSide: 'AWAY',
    role: 'BATTER',
    battingOrder: 2,
  },
  {
    name: 'Noah Bennett',
    shortName: 'N. Bennett',
    teamSide: 'AWAY',
    role: 'BATTER',
    battingOrder: 3,
  },
  {
    name: 'Ethan Hughes',
    shortName: 'E. Hughes',
    teamSide: 'AWAY',
    role: 'ALL_ROUNDER',
    battingOrder: 4,
  },
  {
    name: 'Samir Patel',
    shortName: 'S. Patel',
    teamSide: 'AWAY',
    role: 'WICKETKEEPER',
    battingOrder: 5,
  },
  {
    name: 'Lucas Hayes',
    shortName: 'L. Hayes',
    teamSide: 'AWAY',
    role: 'ALL_ROUNDER',
    battingOrder: 6,
  },
  {
    name: 'Oliver Brooks',
    shortName: 'O. Brooks',
    teamSide: 'AWAY',
    role: 'ALL_ROUNDER',
    battingOrder: 7,
  },
  { name: 'Mason Reid', shortName: 'M. Reid', teamSide: 'AWAY', role: 'BOWLER', battingOrder: 8 },
  {
    name: 'Cooper Flynn',
    shortName: 'C. Flynn',
    teamSide: 'AWAY',
    role: 'BOWLER',
    battingOrder: 9,
  },
  {
    name: 'Dylan Marsh',
    shortName: 'D. Marsh',
    teamSide: 'AWAY',
    role: 'BOWLER',
    battingOrder: 10,
  },
  { name: 'Ryan Kelly', shortName: 'R. Kelly', teamSide: 'AWAY', role: 'BOWLER', battingOrder: 11 },
];
