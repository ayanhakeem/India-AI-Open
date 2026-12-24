import type { PlayerDTO } from '@krikbuzz/shared';

export const DEMO_TEAM_A = 'Mumbai Mavericks';
export const DEMO_TEAM_B = 'Bengaluru Challengers';

export function buildDemoPlayers(matchId: string): PlayerDTO[] {
  return [
    { id: 'mm-1', matchId, team: DEMO_TEAM_A, name: 'Rohit Nair', shortName: 'R. Nair', role: 'batter', battingOrder: 1 },
    { id: 'mm-2', matchId, team: DEMO_TEAM_A, name: 'Ishan Verma', shortName: 'I. Verma', role: 'keeper', battingOrder: 2 },
    { id: 'mm-3', matchId, team: DEMO_TEAM_A, name: 'Surya Iyer', shortName: 'S. Iyer', role: 'batter', battingOrder: 3 },
    { id: 'mm-4', matchId, team: DEMO_TEAM_A, name: 'Tilak Rao', shortName: 'T. Rao', role: 'batter', battingOrder: 4 },
    { id: 'mm-5', matchId, team: DEMO_TEAM_A, name: 'Hardik Deshmukh', shortName: 'H. Deshmukh', role: 'allrounder', battingOrder: 5 },
    { id: 'mm-6', matchId, team: DEMO_TEAM_A, name: 'Naman Joshi', shortName: 'N. Joshi', role: 'allrounder', battingOrder: 6 },
    { id: 'mm-7', matchId, team: DEMO_TEAM_A, name: 'Krunal Patil', shortName: 'K. Patil', role: 'allrounder', battingOrder: 7 },
    { id: 'mm-8', matchId, team: DEMO_TEAM_A, name: 'Piyush Kulkarni', shortName: 'P. Kulkarni', role: 'bowler', battingOrder: 8 },
    { id: 'mm-9', matchId, team: DEMO_TEAM_A, name: 'Jasprit Mehta', shortName: 'J. Mehta', role: 'bowler', battingOrder: 9 },
    { id: 'mm-10', matchId, team: DEMO_TEAM_A, name: 'Akash Bhat', shortName: 'A. Bhat', role: 'bowler', battingOrder: 10 },
    { id: 'mm-11', matchId, team: DEMO_TEAM_A, name: 'Trent Hayes', shortName: 'T. Hayes', role: 'bowler', battingOrder: 11 },

    { id: 'bc-1', matchId, team: DEMO_TEAM_B, name: 'Virat Kapoor', shortName: 'V. Kapoor', role: 'batter', battingOrder: 1 },
    { id: 'bc-2', matchId, team: DEMO_TEAM_B, name: 'Devdutt Menon', shortName: 'D. Menon', role: 'batter', battingOrder: 2 },
    { id: 'bc-3', matchId, team: DEMO_TEAM_B, name: 'Rajat Saxena', shortName: 'R. Saxena', role: 'batter', battingOrder: 3 },
    { id: 'bc-4', matchId, team: DEMO_TEAM_B, name: 'Glenn Harper', shortName: 'G. Harper', role: 'allrounder', battingOrder: 4 },
    { id: 'bc-5', matchId, team: DEMO_TEAM_B, name: 'Dinesh Reddy', shortName: 'D. Reddy', role: 'keeper', battingOrder: 5 },
    { id: 'bc-6', matchId, team: DEMO_TEAM_B, name: 'Shivam Gill', shortName: 'S. Gill', role: 'allrounder', battingOrder: 6 },
    { id: 'bc-7', matchId, team: DEMO_TEAM_B, name: 'Washington Das', shortName: 'W. Das', role: 'allrounder', battingOrder: 7 },
    { id: 'bc-8', matchId, team: DEMO_TEAM_B, name: 'Mohammed Khan', shortName: 'M. Khan', role: 'bowler', battingOrder: 8 },
    { id: 'bc-9', matchId, team: DEMO_TEAM_B, name: 'Yash Choudhary', shortName: 'Y. Choudhary', role: 'bowler', battingOrder: 9 },
    { id: 'bc-10', matchId, team: DEMO_TEAM_B, name: 'Harshal Tiwari', shortName: 'H. Tiwari', role: 'bowler', battingOrder: 10 },
    { id: 'bc-11', matchId, team: DEMO_TEAM_B, name: 'Josh Turner', shortName: 'J. Turner', role: 'bowler', battingOrder: 11 },
  ];
}
